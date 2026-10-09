"""
Ettin referee candidate — a whole encoder fine-tuned as a YES/NO classifier (training round 1, L1).

Unlike Laya heads (a small decision part on Laya's frozen encoder), every Ettin weight is trained,
so it is served as its own model. Same rows, same held-out exam and same metrics as laya_heads.py,
so the two are compared like for like.

  python ettin_head.py --use-case nexushub.referee.endorse --data data/endorse \
      --heldout data/endorse/heldout.jsonl --model jhu-clsp/ettin-encoder-400m [--allow-unapproved]
"""
import argparse, datetime, json, os, sys, time

import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from laya_heads import balanced, metrics, read

HERE = os.path.dirname(os.path.abspath(__file__))


def text(r):
    (qid, q), = r["questions"].items()
    return f"Question: {q['instructions']}\n\n{r['state']}", bool(r["expected"][qid])


def batches(tok, rows, size, max_len, device):
    for i in range(0, len(rows), size):
        pairs = [text(r) for r in rows[i : i + size]]
        enc = tok([p[0] for p in pairs], truncation=True, max_length=max_len, padding=True, return_tensors="pt")
        yield {k: v.to(device) for k, v in enc.items()}, torch.tensor([int(p[1]) for p in pairs], device=device)


def p_true(model, tok, rows, max_len, device):
    model.eval()
    out = []
    with torch.no_grad(), torch.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
        for enc, _ in batches(tok, rows, 16, max_len, device):
            out += torch.softmax(model(**enc).logits.float(), -1)[:, 1].tolist()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--use-case", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--heldout", required=True)
    ap.add_argument("--model", default="jhu-clsp/ettin-encoder-400m")
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--max-len", type=int, default=1024)
    ap.add_argument("--allow-unapproved", action="store_true")
    ap.add_argument("--balance", action="store_true")
    a = ap.parse_args()

    report = json.load(open(os.path.join(a.data, "quality-report.json")))
    if report.get("status") != "approved" and not a.allow_unapproved:
        sys.exit(f"refusing to train: data status {report.get('status')!r}, not 'approved'")
    train_rows, val_rows, held = (read(os.path.join(a.data, "train.jsonl")), read(os.path.join(a.data, "val.jsonl")), read(a.heldout))
    if a.balance:
        train_rows = balanced(train_rows)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tok = AutoTokenizer.from_pretrained(a.model)
    model = AutoModelForSequenceClassification.from_pretrained(a.model, num_labels=2).to(device)
    print(f"{a.model} on {device} | {sum(p.numel() for p in model.parameters())/1e6:.0f}M params | train {len(train_rows)} val {len(val_rows)} heldout {len(held)}", flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.01)
    steps = a.epochs * ((len(train_rows) + a.batch - 1) // a.batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=steps, pct_start=0.1)
    labels_val = [text(r)[1] for r in val_rows]
    best, best_state, history = -1.0, None, []
    t0 = time.time()
    for epoch in range(1, a.epochs + 1):
        model.train()
        g = torch.Generator().manual_seed(epoch)
        order = [train_rows[i] for i in torch.randperm(len(train_rows), generator=g).tolist()]
        total = 0.0
        for enc, y in batches(tok, order, a.batch, a.max_len, device):
            with torch.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                loss = torch.nn.functional.cross_entropy(model(**enc).logits.float(), y, label_smoothing=0.05)
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total += loss.item() * len(y)
        vm = metrics(p_true(model, tok, val_rows, a.max_len, device), labels_val)
        history.append({"epoch": epoch, "train_loss": round(total / len(train_rows), 4), **{f"val_{k}": v for k, v in vm.items() if k != "n"}})
        print(history[-1], flush=True)
        score = vm["accuracy"] - vm["brier"]  # pick the epoch that is right AND well calibrated
        if score > best:
            best, best_state = score, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    model.load_state_dict(best_state)
    p_held = p_true(model, tok, held, a.max_len, device)
    labels = [text(r)[1] for r in held]

    def group(prefix):
        g = {}
        for i, r in enumerate(held):
            key = next((x for x in r.get("tags", []) if x.startswith(prefix)), None) or ("real" if "real" in r.get("tags", []) else "?")
            g.setdefault(key, []).append(i)
        return {k: metrics([p_held[i] for i in ix], [labels[i] for i in ix]) for k, ix in g.items()}

    version = datetime.datetime.now().strftime("v%Y%m%d-%H%M%S")
    name = a.model.split("/")[-1]
    out = os.path.join(HERE, "runs", f"{a.use_case}.{name}", version)
    os.makedirs(out, exist_ok=True)
    model.save_pretrained(out, safe_serialization=True)
    tok.save_pretrained(out)
    ev = {"overall": metrics(p_held, labels), "by_intent": group("intent:"), "by_source": group("gen:")}
    json.dump(ev, open(os.path.join(out, "eval-heldout.json"), "w"), indent=2)
    json.dump({"use_case": a.use_case, "base": a.model, "kind": "full fine-tune (served as its own model)",
               "data": {"train": len(train_rows), "val": len(val_rows)}, "heldout": a.heldout, "data_quality": report.get("status"),
               "training": {"balance": a.balance, "epochs": a.epochs, "lr": a.lr, "batch": a.batch, "max_len": a.max_len, "device": str(device),
                            "seconds": round(time.time() - t0), "history": history},
               "created": datetime.datetime.now().isoformat(timespec="seconds"), "status": "trained — not deployed"},
              open(os.path.join(out, "meta.json"), "w"), indent=2)
    o = ev["overall"]
    print(f"HELDOUT {name}: accuracy {o['accuracy']:.3f} brier {o['brier']:.3f} ece {o['ece']:.3f} false-endorse {o['false_endorse_rate']:.3f}")
    for k, v in sorted(ev["by_intent"].items()):
        print(f"  {k:32} n={v['n']:<4} {v['accuracy']:.2f}")
    print(f"saved → {out}")


if __name__ == "__main__":
    main()
