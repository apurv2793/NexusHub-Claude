"""
Laya use-case heads — one shared encoder, one small trained "decision part" per use case
(docs/MODEL-PLATFORM.md, Pilot A).

  base  = official Laya checkpoint, pinned to the revision the NexusHub referee serves
  head  = DecisionModel.{head, type_emb, scorer} (~26.5M params, ~6% of the model),
          trained with the encoder FROZEN; saved alone (fp16, ~50 MB).
          --unfreeze-top N also trains (and saves) the encoder's top N layers.

Training loss follows the method in manifold_laya/training/train_rlcd.py (soft CE +
Brier + log score), but starts from the pretrained checkpoint instead of a fresh
encoder, and writes only under trainer/runs/ — never to a live model folder.

  .venv/bin/python laya_heads.py train --use-case nexushub.referee.endorse --data data/endorse
  .venv/bin/python laya_heads.py eval  --head runs/nexushub.referee.endorse/<version> --data data/endorse/heldout.jsonl
"""
import argparse, datetime, hashlib, json, os, sys, time

import torch
import laya
from laya.common import QTYPES, build_sequence
from safetensors.torch import load_file, save_file

BASE_REPO = "convaiinnovations/laya"
BASE_REVISION = "7b928d828b7b0e022f929d9bd2e44165aa270148"  # = laya-serve "english" on :8010
HEAD_PREFIXES = ("head.", "type_emb.", "scorer.")
HERE = os.path.dirname(os.path.abspath(__file__))


# ---------------------------------------------------------------- base + head plumbing

def load_base():
    agent = laya.load(BASE_REPO, revision=BASE_REVISION)
    agent.model.eval()
    return agent


def unfrozen_prefixes(model, n):
    """The encoder's top `n` layers (+ its final norm) — trained and saved with the head when n > 0."""
    if not n:
        return ()
    total = len(model.encoder.layers)
    return tuple(f"encoder.layers.{i}." for i in range(total - n, total)) + ("encoder.final_norm.",)


def head_state(model, extra=()):
    return {k: v for k, v in model.state_dict().items() if k.startswith(HEAD_PREFIXES + tuple(extra))}


def head_logits(model, h, attention_mask, marker_pos, marker_mask, qtype):
    """DecisionModel.forward after the encoder (laya/common.py:317-333), logits only."""
    h = h + model.type_emb(qtype)[:, None, :]
    if model.head is not None:
        pad = ~attention_mask.bool()
        for layer in model.head.layers:
            h = layer(h, src_key_padding_mask=pad)
    idx = marker_pos.clamp(min=0)[:, :, None].expand(-1, -1, h.size(-1))
    m = torch.gather(h, 1, idx)
    return model.scorer(m).squeeze(-1).float().masked_fill(~marker_mask, -1e4)


def noul_true_index(agent):
    """Which option marker means 'true' for a noul question — read from Laya itself, not assumed."""
    state, q = "The sky is blue.", {"q": {"type": "noul", "instructions": "Is the sky described as blue?"}}
    # Compare like with like: Laya autocasts to bf16 on CUDA (fp16 on MPS for batches of 5+),
    # while this trainer works in fp32 — the precision single-row serving uses on the Mac.
    amp, agent.amp_enabled = agent.amp_enabled, False
    try:
        p_agent = agent.predict(state, q)["answers"]["q"]["noul"]
    finally:
        agent.amp_enabled = amp
    batch = encode(agent, [{"state": state, "questions": q, "expected": {"q": True}}])
    with torch.no_grad():
        h = agent.model.encoder(input_ids=batch["ids"], attention_mask=batch["att"]).last_hidden_state
        logits = head_logits(agent.model, h, batch["att"], batch["mpos"], batch["mmask"], batch["qtype"])
    t = noul_temperature(agent)
    p = torch.softmax(logits[0, :2] / t, -1).tolist()
    idx = min((0, 1), key=lambda i: abs(p[i] - p_agent))
    assert abs(p[idx] - p_agent) < 2e-3, f"head path does not reproduce Laya ({p} vs {p_agent})"
    return idx


def noul_temperature(agent):
    return float(agent.temperature_by_options.get("noul:2", agent.model.temperature[QTYPES["noul"]]))


def encode(agent, rows):
    tok, cfg = agent.tok, agent.cfg
    seqs = []
    for r in rows:
        (qid, q), = r["questions"].items()
        ids, markers = build_sequence(tok, r["state"], {"t": q["type"], "ins": q["instructions"], "crit": q.get("criteria", {})},
                                      cfg.get("max_len", 512), cfg.get("head_max_len", 192))
        seqs.append((ids, markers, bool(r["expected"][qid])))
    n, L, K = len(seqs), max(len(s[0]) for s in seqs), max(len(s[1]) for s in seqs)
    pad = tok.pad_token_id or 0
    out = {k: torch.zeros(n, d, dtype=t) for k, d, t in (("ids", L, torch.long), ("att", L, torch.long), ("mpos", K, torch.long), ("mmask", K, torch.bool))}
    out["ids"].fill_(pad)
    for i, (ids, markers, _) in enumerate(seqs):
        out["ids"][i, : len(ids)] = torch.tensor(ids)
        out["att"][i, : len(ids)] = 1
        out["mpos"][i, : len(markers)] = torch.tensor(markers)
        out["mmask"][i, : len(markers)] = True
    out["qtype"] = torch.full((n,), QTYPES["noul"], dtype=torch.long)
    out["label"] = torch.tensor([s[2] for s in seqs])
    return {k: v.to(agent.device) for k, v in out.items()}


def read(path):
    return [json.loads(l) for l in open(path) if l.strip()]


def label(r):
    """The row's yes/no answer, whatever the use case calls its one question (endorses, accepted, …)."""
    return bool(next(iter(r["expected"].values())))


def question(r):
    return next(iter(r["questions"].values()))["instructions"]


def balanced(rows):
    """Repeat the rarer label until both labels count the same (owner's strict rule leaves few endorsements)."""
    lab = label
    pos, neg = [r for r in rows if lab(r)], [r for r in rows if not lab(r)]
    small, big = (pos, neg) if len(pos) < len(neg) else (neg, pos)
    if not small:
        return rows
    return big + [small[i % len(small)] for i in range(len(big))]


def encode_frozen(agent, rows, batch_size=16):
    """Run the frozen encoder once per example; training then only touches the head."""
    cache = []
    for i in range(0, len(rows), batch_size):
        b = encode(agent, rows[i : i + batch_size])
        with torch.no_grad():
            b["h"] = agent.model.encoder(input_ids=b["ids"], attention_mask=b["att"]).last_hidden_state
        cache.append(b)
    return cache


# ---------------------------------------------------------------- metrics

def metrics(p_true, labels, n_bins=10):
    p, y = torch.tensor(p_true), torch.tensor(labels, dtype=torch.float)
    pred = (p >= 0.5).float()
    conf = torch.where(pred == 1, p, 1 - p)
    ece = 0.0
    for b in range(n_bins):
        lo, hi = b / n_bins, (b + 1) / n_bins
        m = (conf > lo) & (conf <= hi) if b else (conf >= lo) & (conf <= hi)
        if m.any():
            ece += m.float().mean().item() * abs((pred[m] == y[m]).float().mean().item() - conf[m].mean().item())
    return {
        "n": len(labels),
        "accuracy": round((pred == y).float().mean().item(), 4),
        "brier": round(((p - y) ** 2).mean().item(), 4),
        "ece": round(ece, 4),
        "false_endorse_rate": round(((pred == 1) & (y == 0)).float().sum().item() / max(1, (y == 0).sum().item()), 4),
    }


def predict_p(agent, cache, true_idx, t, model=None):
    model = model or agent.model
    out = []
    with torch.no_grad():
        for b in cache:
            logits = head_logits(model, b["h"], b["att"], b["mpos"], b["mmask"], b["qtype"])
            out += torch.softmax(logits[:, :2] / t, -1)[:, true_idx].tolist()
    return out


# ---------------------------------------------------------------- train

def compound_loss(logits, true_idx, labels, t):
    """Soft CE + Brier + log score (weights as manifold_laya train_rlcd.py)."""
    logp = torch.log_softmax(logits[:, :2] / t, -1)
    target = torch.zeros_like(logp)
    target[torch.arange(len(labels)), torch.where(labels, true_idx, 1 - true_idx)] = 1.0
    soft = target * 0.95 + 0.025  # light label smoothing
    l_ce = -(soft * logp).sum(-1).mean()
    l_brier = ((logp.exp() - target) ** 2).sum(-1).mean() / 2
    l_log = -(target * logp).sum(-1).mean()
    return 0.5 * l_ce + 0.3 * l_brier + 0.2 * l_log


def train(args):
    agent = load_base()
    model, t = agent.model, noul_temperature(agent)
    true_idx = noul_true_index(agent)
    # Data gate: only curated, owner-approved datasets may be trained on (curate.py).
    report_path = os.path.join(args.data, "quality-report.json")
    report = json.load(open(report_path)) if os.path.exists(report_path) else {}
    if report.get("status") != "approved" and not args.allow_unapproved:
        sys.exit(f"refusing to train: {report_path} status is {report.get('status', 'missing')!r}, not 'approved' (run curate.py)")
    train_rows, val_rows = read(os.path.join(args.data, "train.jsonl")), read(os.path.join(args.data, "val.jsonl"))
    if args.balance:
        train_rows = balanced(train_rows)
    print(f"base {BASE_REPO}@{BASE_REVISION[:8]} on {agent.device} | train {len(train_rows)} | val {len(val_rows)} | T={t:.3f} | true-index {true_idx}")

    for p in model.encoder.parameters():
        p.requires_grad_(False)
    extra = unfrozen_prefixes(model, args.unfreeze_top)
    params = [p for n, p in model.named_parameters() if n.startswith(HEAD_PREFIXES)]
    enc_params = [p for n, p in model.named_parameters() if extra and n.startswith(extra)]
    for p in params + enc_params:
        p.requires_grad_(True)
    print(f"trainable: {sum(p.numel() for p in params + enc_params)/1e6:.1f}M params "
          f"({'encoder frozen' if not extra else f'top {args.unfreeze_top} encoder layers unfrozen'})")

    t0 = time.time()
    if extra:  # the encoder changes while training: keep token batches, run it every step
        tr_cache = [encode(agent, train_rows[i : i + 16]) for i in range(0, len(train_rows), 16)]
        va_cache = [encode(agent, val_rows[i : i + 16]) for i in range(0, len(val_rows), 16)]
    else:
        tr_cache, va_cache = encode_frozen(agent, train_rows), encode_frozen(agent, val_rows)
    print(f"encoded once in {time.time()-t0:.1f}s")

    def hidden(b):
        if not extra:
            return b["h"]
        return model.encoder(input_ids=b["ids"], attention_mask=b["att"]).last_hidden_state

    def val_p():
        if not extra:
            return predict_p(agent, va_cache, true_idx, t)
        with torch.no_grad():
            return predict_p(agent, [{**b, "h": hidden(b)} for b in va_cache], true_idx, t)
    base_val = metrics(val_p(), [label(r) for r in val_rows])
    print("val before:", base_val)

    groups = [{"params": params, "lr": args.lr}] + ([{"params": enc_params, "lr": args.encoder_lr}] if enc_params else [])
    opt = torch.optim.AdamW(groups, weight_decay=0.01)
    best, best_state, history = float("inf"), None, []
    for epoch in range(1, args.epochs + 1):
        model.train()
        g = torch.Generator().manual_seed(epoch)
        total = 0.0
        for i in torch.randperm(len(tr_cache), generator=g).tolist():
            b = tr_cache[i]
            loss = compound_loss(head_logits(model, hidden(b), b["att"], b["mpos"], b["mmask"], b["qtype"]), true_idx, b["label"], t)
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params + enc_params, 1.0)
            opt.step()
            total += loss.item() * len(b["label"])
        model.eval()
        with torch.no_grad():
            vl = sum(compound_loss(head_logits(model, hidden(b), b["att"], b["mpos"], b["mmask"], b["qtype"]), true_idx, b["label"], t).item() * len(b["label"]) for b in va_cache) / len(val_rows)
        vm = metrics(val_p(), [label(r) for r in val_rows])
        history.append({"epoch": epoch, "train_loss": round(total / len(train_rows), 4), "val_loss": round(vl, 4), **{f"val_{k}": v for k, v in vm.items() if k != "n"}})
        print(history[-1], flush=True)
        if vl < best:
            best, best_state = vl, {k: v.detach().cpu().clone() for k, v in head_state(model, extra).items()}

    version = datetime.datetime.now().strftime("v%Y%m%d-%H%M%S")
    out = os.path.join(HERE, "runs", args.use_case, version)
    os.makedirs(out, exist_ok=True)
    save_file({k: v.half() for k, v in best_state.items()}, os.path.join(out, "head.safetensors"))
    fp = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()[:16]
    meta = {
        "use_case": args.use_case,
        "question": question(train_rows[0]),
        "base": {"repo": BASE_REPO, "revision": BASE_REVISION, "params_total_M": round(sum(p.numel() for p in model.parameters()) / 1e6, 1)},
        "head": {"params_M": round(sum(v.numel() for v in best_state.values()) / 1e6, 1), "dtype": "fp16", "prefixes": HEAD_PREFIXES,
                 "bytes": os.path.getsize(os.path.join(out, "head.safetensors"))},
        "temperature_noul": t,
        "true_index": true_idx,
        "data": {n: {"rows": len(read(os.path.join(args.data, f"{n}.jsonl"))), "sha256_16": fp(os.path.join(args.data, f"{n}.jsonl"))} for n in ("train", "val")},
        "training": {"epochs": args.epochs, "lr": args.lr, "balance": bool(args.balance), "unfreeze_top": args.unfreeze_top, "encoder_lr": args.encoder_lr if extra else None, "device": str(agent.device), "best_val_loss": round(best, 4), "history": history,
                     "loss": "0.5*softCE + 0.3*Brier + 0.2*log (method from manifold_laya train_rlcd.py)"},
        "val_before": base_val,
        "created": datetime.datetime.now().isoformat(timespec="seconds"),
        "data_quality": report.get("status", "missing"),
        "status": "trained — not deployed",
    }
    json.dump(meta, open(os.path.join(out, "meta.json"), "w"), indent=2)
    print(f"saved head → {out} ({meta['head']['bytes']/1e6:.1f} MB)")


# ---------------------------------------------------------------- eval

def evaluate(args):
    agent = load_base()
    t, true_idx = noul_temperature(agent), noul_true_index(agent)
    rows = read(args.data)
    cache = encode_frozen(agent, rows)
    labels = [label(r) for r in rows]
    p_base = predict_p(agent, cache, true_idx, t)

    meta = json.load(open(os.path.join(args.head, "meta.json")))
    sd = {k: v.float() for k, v in load_file(os.path.join(args.head, "head.safetensors")).items()}
    agent.model.load_state_dict(sd, strict=False)
    if any(k.startswith("encoder.") for k in sd):  # top encoder layers were trained too: encode again
        cache = encode_frozen(agent, rows)
    p_head = predict_p(agent, cache, true_idx, meta["temperature_noul"])

    def by(tag_prefix):
        groups = {}
        for i, r in enumerate(rows):
            key = next((x for x in r.get("tags", []) if x.startswith(tag_prefix)), None) or ("real" if "real" in r.get("tags", []) else "?")
            groups.setdefault(key, []).append(i)
        return {k: {"base": metrics([p_base[i] for i in ix], [labels[i] for i in ix]), "head": metrics([p_head[i] for i in ix], [labels[i] for i in ix])} for k, ix in groups.items()}

    report = {"data": args.data, "head": args.head, "overall": {"base": metrics(p_base, labels), "head": metrics(p_head, labels)},
              "by_intent": by("intent:"), "by_source": by("gen:")}
    json.dump(report, open(os.path.join(args.head, "eval-heldout.json"), "w"), indent=2)
    o = report["overall"]

    # Evaluation gate: a head is only servable if it beats the base on held-out data
    # it never saw (different generator + real replies), without getting worse at the
    # costly mistake (calling an objection an endorsement) or at calibration.
    b, h = o["base"], o["head"]
    checks = {
        "accuracy_up_2pts": h["accuracy"] >= b["accuracy"] + 0.02,
        "false_endorse_not_worse": h["false_endorse_rate"] <= b["false_endorse_rate"],
        "ece_not_worse": h["ece"] <= b["ece"] + 0.02,
        "real_rows_not_worse": all(v["head"]["accuracy"] >= v["base"]["accuracy"] for k, v in report["by_source"].items() if k == "real"),
    }
    meta["gate"] = {"passed": all(checks.values()), "checks": checks, "heldout": args.data, "base": b, "head": h}
    meta["status"] = "passed evaluation gate — eligible for shadow serving" if meta["gate"]["passed"] else "failed evaluation gate — not servable"
    json.dump(meta, open(os.path.join(args.head, "meta.json"), "w"), indent=2)
    print(f"GATE: {'PASSED' if meta['gate']['passed'] else 'FAILED'} {checks}\n")
    print(f"{'':22}{'accuracy':>9}{'brier':>8}{'ece':>7}{'false-endorse':>15}")
    for name in ("base", "head"):
        m = o[name]
        print(f"{name + ' (n=' + str(m['n']) + ')':22}{m['accuracy']:>9.3f}{m['brier']:>8.3f}{m['ece']:>7.3f}{m['false_endorse_rate']:>15.3f}")
    print("\nby intent (accuracy base → head):")
    for k, v in sorted(report["by_intent"].items()):
        print(f"  {k:32} n={v['base']['n']:<4} {v['base']['accuracy']:.2f} → {v['head']['accuracy']:.2f}")
    print("by source:")
    for k, v in sorted(report["by_source"].items()):
        print(f"  {k:32} n={v['base']['n']:<4} {v['base']['accuracy']:.2f} → {v['head']['accuracy']:.2f}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    tr = sub.add_parser("train")
    tr.add_argument("--use-case", required=True)
    tr.add_argument("--data", required=True)
    tr.add_argument("--epochs", type=int, default=6)
    tr.add_argument("--lr", type=float, default=5e-5)
    tr.add_argument("--balance", action="store_true", help="repeat the rarer label so both count the same")
    tr.add_argument("--unfreeze-top", type=int, default=0, help="also train the encoder's top N layers (saved with the head)")
    tr.add_argument("--encoder-lr", type=float, default=1e-5)
    tr.add_argument("--allow-unapproved", action="store_true", help="dry experiments only; the head is marked unapproved-data")
    ev = sub.add_parser("eval")
    ev.add_argument("--head", required=True)
    ev.add_argument("--data", required=True)
    a = ap.parse_args()
    {"train": train, "eval": evaluate}[a.cmd](a)
