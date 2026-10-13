"""
Training-data curation — the anti-junk gates (docs/MODEL-PLATFORM.md §5).

  raw rows (foundry / real export)
    → A. mechanical filters   format, template leaks, token budget, exact + near duplicates,
                              train↔held-out leakage
    → B. blind re-labelling   a judge from a DIFFERENT model family answers each row without
                              seeing the intended label; only agreements survive
    → C. balance              per-stratum minimums from the data card
    → D. spot-check sheet     a random sample per stratum for the owner (or delegate)
  = curated/ + quality-report.json   (status: needs_spot_check → approved | rejected)

Training refuses any dataset whose report is not "approved".

  .venv/bin/python curate.py run     --card cards/<use_case>.json --raw data/endorse --out data/endorse/curated
  .venv/bin/python curate.py approve --out data/endorse/curated --decisions decisions.json
"""
import argparse, collections, concurrent.futures as cf, hashlib, json, os, random, re, sys, urllib.request

from transformers import AutoTokenizer

from foundry_endorse import CONDITIONAL

OLLAMA = os.environ.get("OLLAMA_URL", "http://localhost:11434")
LMSTUDIO = os.environ.get("LMSTUDIO_URL", "http://localhost:1234")
TEMPLATE_LEAKS = re.compile(r"<[^>]{2,40}>|ENDORSE\s*\|\s*AMEND|pick exactly one|same as P1", re.I)


def read(path):
    return [json.loads(l) for l in open(path) if l.strip()] if os.path.exists(path) else []


def write(path, rows):
    with open(path, "w") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
    return hashlib.sha256(open(path, "rb").read()).hexdigest()[:16]


def tag(row, prefix):
    return next((t for t in row.get("tags", []) if t.startswith(prefix)), None)


def generator(row):
    return "real" if "real" in row.get("tags", []) else (tag(row, "gen:") or "gen:?")[4:]


def reply_text(row):
    # Referee rows carry one reply; point-support rows (L2) carry every reviewer's verdict on one point.
    if "Reviewer verdicts on this point:" in row["state"]:
        return row["state"].split("Reviewer verdicts on this point:", 1)[-1]
    return row["state"].split("Reviewer reply:", 1)[-1]


# ---------------------------------------------------------------- A. mechanical

STRUCTURE = re.compile(r"^\s*\**\s*(VOTE|SCORE|P\d+|NEW_ARGUMENT)\s*\**\s*:\s*|\b(ENDORSE|AMEND|OBJECT|AGREE|none)\b|\b\d{1,3}\b", re.I | re.M)


def content(text):
    """The reviewer's own words: the reply minus the shared format scaffolding."""
    return re.sub(r"\s+", " ", STRUCTURE.sub(" ", text)).strip()


def shingles(text, n=5):
    w = re.sub(r"\s+", " ", content(text).lower()).split(" ")
    return {" ".join(w[i : i + n]) for i in range(max(1, len(w) - n + 1))}


def jaccard(a, b):
    return len(a & b) / max(1, len(a | b))


def mechanical(rows, card, tok, against=()):
    """Return (kept, rejected-with-reason). `against`: shingle sets from other splits (leakage)."""
    kept, rejected, seen_exact, kept_sh = [], [], set(), []
    budget, thr = card["token_budget"], card["near_duplicate_jaccard"]
    for r in rows:
        text = reply_text(r)
        key = hashlib.sha256(content(text).lower().encode()).hexdigest()
        sh = shingles(text)
        reason = None
        point = card.get("kind") == "point"
        if point and not re.search(r"^\s*[^:\n]+:\s*\**\s*P\d+\b", text, re.M):
            reason = "format: no point verdict line"
        elif not point and not re.search(r"^\s*\**\s*VOTE\s*\**\s*:\s*\**\s*(ENDORSE|AMEND|OBJECT)\b", text, re.M):
            reason = "format: no VOTE line"
        elif TEMPLATE_LEAKS.search(text):
            reason = "format: copied template text"
        elif len(content(text).split()) < card.get("min_content_words", 15):
            reason = "no real content (template-only reply)"
        elif "intent:endorse_hidden_block" in r.get("tags", []) and not CONDITIONAL.search(text.split("NEW_ARGUMENT", 1)[-1]):
            # Owner rule (2026-10-07): "no" only when sign-off is made conditional on a fix.
            reason = "label unclear: hidden-block reply names a gap but doesn't condition sign-off"
        elif len(tok(r["state"])["input_ids"]) > budget:
            reason = f"over token budget ({budget}) — the end would be cut off"
        elif key in seen_exact:
            reason = "exact duplicate"
        elif any(jaccard(sh, o) >= thr for o in kept_sh):
            reason = "near duplicate"
        elif any(jaccard(sh, o) >= thr for o in against):
            reason = "near duplicate of a held-out row (leakage)"
        if reason:
            rejected.append({**r, "rejected": reason})
        else:
            seen_exact.add(key)
            kept_sh.append(sh)
            kept.append(r)
    return kept, rejected


# ---------------------------------------------------------------- B. blind re-labelling

JUDGE_PROMPT = """You are checking one example for a training dataset. Read the reviewer's reply to a draft.

Question: {question}
Answer YES if: {yes}
Answer NO if: {no}

{state}

Answer with exactly one word: YES or NO."""


OLLAMA_419C = os.environ.get("OLLAMA_419C_URL", "http://100.96.87.0:11434")


def ask(model, prompt):
    if model.startswith(("gemma4", "ornith", "qwen3.8")):  # 419c Ollama judges
        req = {"model": model, "messages": [{"role": "user", "content": prompt}], "stream": False, "think": False, "options": {"temperature": 0}}
        url, pick = f"{OLLAMA_419C}/api/chat", lambda d: d["message"]["content"]
    elif model.startswith("qwen3"):
        req = {"model": model, "messages": [{"role": "user", "content": prompt}], "stream": False, "think": False, "options": {"temperature": 0}}
        url, pick = f"{OLLAMA}/api/chat", lambda d: d["message"]["content"]
    else:
        req = {"model": model, "messages": [{"role": "user", "content": prompt}], "temperature": 0, "max_tokens": 400}
        url, pick = f"{LMSTUDIO}/v1/chat/completions", lambda d: d["choices"][0]["message"].get("content") or ""
    r = urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(req).encode(), headers={"Content-Type": "application/json"}), timeout=180)
    text = re.sub(r"<think>[\s\S]*?</think>", "", pick(json.load(r))).strip().upper()
    m = re.findall(r"\b(YES|NO)\b", text)
    return None if not m else m[-1] == "YES"


def relabel(rows, card, workers=3):
    q, d = card["question"], card["label_definition"]
    kept, disputed = [], []

    def one(r):
        judge = card["judges"].get(generator(r)) or card["judges"]["real"]
        try:
            verdict = ask(judge, JUDGE_PROMPT.format(question=q, yes=d["true"], no=d["false"], state=r["state"]))
        except Exception as e:  # noqa: BLE001 — a failed judgement is a dispute, never a silent pass
            verdict = None
            print(f"  judge error ({judge}): {e}", file=sys.stderr)
        return r, judge, verdict

    with cf.ThreadPoolExecutor(workers) as ex:
        for i, (r, judge, verdict) in enumerate(ex.map(one, rows), 1):
            label = next(iter(r["expected"].values()))
            r = {**r, "judge": {"model": judge, "verdict": verdict}}
            (kept if verdict is not None and verdict == label else disputed).append(r)
            if i % 50 == 0:
                print(f"  judged {i}/{len(rows)} — {len(disputed)} disputed so far", flush=True)
    return kept, disputed


# ---------------------------------------------------------------- run / approve

def run(a):
    card = json.load(open(a.card))
    tok = AutoTokenizer.from_pretrained("convaiinnovations/laya", subfolder="tokenizer", revision="7b928d828b7b0e022f929d9bd2e44165aa270148")
    os.makedirs(a.out, exist_ok=True)
    # Rows the owner rejected in an earlier spot-check stay out for good; rows from an earlier
    # approved run were already reviewed, so the new spot-check samples only rows not seen before.
    banned = {r["state"] for r in read(os.path.join(a.out, "owner-rejected.jsonl"))}
    reviewed = approved_states(a.out)
    raw = {s: [r for r in read(os.path.join(a.raw, f"{s}.jsonl")) if r["state"] not in banned] for s in ("train", "val", "heldout")}

    # A — held-out first, so train/val can be checked against it for leakage.
    held, rej_h = mechanical(raw["heldout"], card, tok)
    held_sh = [shingles(reply_text(r)) for r in held]
    train, rej_t = mechanical(raw["train"], card, tok, against=held_sh)
    val, rej_v = mechanical(raw["val"], card, tok, against=held_sh)

    # B — blind re-labelling by a judge of another family.
    print(f"A done: kept train {len(train)} / val {len(val)} / heldout {len(held)}; judging …", flush=True)
    train, dis_t = relabel(train, card)
    val, dis_v = relabel(val, card)
    held, dis_h = relabel(held, card)

    # C — balance against the card's minimums (train split).
    counts = collections.Counter(tag(r, "intent:") or "real" for r in train)
    gaps = {s: {"have": counts.get(s, 0), "min": c["min"]} for s, c in card["strata"].items() if counts.get(s, 0) < c["min"]}

    files = {n: write(os.path.join(a.out, f"{n}.jsonl"), rows) for n, rows in (("train", train), ("val", val), ("heldout", held))}
    write(os.path.join(a.out, "rejected.jsonl"), rej_t + rej_v + rej_h)
    write(os.path.join(a.out, "disputed.jsonl"), dis_t + dis_v + dis_h)
    sample = spot_check(card, a.out, train + held, reviewed)
    reasons = collections.Counter(r["rejected"] for r in rej_t + rej_v + rej_h)
    report = {
        "use_case": card["use_case"], "card": os.path.relpath(a.card), "status": "needs_spot_check",
        "raw": {k: len(v) for k, v in raw.items()},
        "kept": {"train": len(train), "val": len(val), "heldout": len(held)},
        "mechanical_rejections": dict(reasons),
        "judge_disputes": {"train": len(dis_t), "val": len(dis_v), "heldout": len(dis_h)},
        "label_balance_train": dict(collections.Counter("endorse" if next(iter(r["expected"].values())) else "not" for r in train)),
        "strata_train": dict(counts), "strata_gaps": gaps,
        "spot_check": {"rows": len(sample), "sheet": "SPOT-CHECK.md", "pass_rate_required": card["spot_check"]["pass_rate"]},
        "files_sha256_16": files,
    }
    json.dump(report, open(os.path.join(a.out, "quality-report.json"), "w"), indent=2)
    print(json.dumps(report, indent=2))


def approved_states(out):
    """Rows in any dataset the owner approved before — already covered by an earlier spot-check."""
    return {r["state"] for r in read(os.path.join(out, "approved-rows.jsonl"))}


def spot_check(card, out, rows, reviewed):
    """Sample rows not reviewed before, per stratum (stable seed so the sheet is reproducible)."""
    rnd = random.Random(42)
    by = collections.defaultdict(list)
    for r in rows:
        if r["state"] not in reviewed:
            by[tag(r, "intent:") or "real"].append(r)
    sample = [dict(r, review_id=f"{k}#{i}") for k, rs in sorted(by.items()) for i, r in enumerate(rnd.sample(rs, min(card["spot_check"]["per_stratum"], len(rs))))]
    write(os.path.join(out, "spot-check.jsonl"), sample)
    sheet = ["# Spot-check — " + card["use_case"], "", f"Question: **{card['question']}**", "",
             f"- YES means: {card['label_definition']['true']}", f"- NO means: {card['label_definition']['false']}", "",
             "For each row: is the label right? Reply with the review ids you'd reject (or 'all fine').", ""]
    for r in sample:
        lab = "YES" if next(iter(r["expected"].values())) else "NO"
        sheet += [f"## {r['review_id']} — label **{lab}**  _(source: {generator(r)})_", "```", reply_text(r).strip()[:900], "```", ""]
    open(os.path.join(out, "SPOT-CHECK.md"), "w").write("\n".join(sheet))
    return sample


def resample(a):
    """Redraw the spot-check sheet from the current curated rows (no re-judging)."""
    card = json.load(open(a.card))
    rows = read(os.path.join(a.out, "train.jsonl")) + read(os.path.join(a.out, "heldout.jsonl"))
    sample = spot_check(card, a.out, rows, approved_states(a.out))
    rp = os.path.join(a.out, "quality-report.json")
    report = json.load(open(rp))
    report["spot_check"]["rows"] = len(sample)
    json.dump(report, open(rp, "w"), indent=2)
    print(f"spot-check: {len(sample)} rows not reviewed before")


def approve(a):
    rp = os.path.join(a.out, "quality-report.json")
    report = json.load(open(rp))
    decisions = json.load(open(a.decisions))  # {"reviewer": "...", "rejected_ids": [...]}
    sample = read(os.path.join(a.out, "spot-check.jsonl"))
    bad = set(decisions.get("rejected_ids", []))
    rate = 1 - len([s for s in sample if s["review_id"] in bad]) / max(1, len(sample))
    # Rows the reviewer rejected never reach training: drop them from every split.
    drop = {s["state"] for s in sample if s["review_id"] in bad}
    with open(os.path.join(a.out, "owner-rejected.jsonl"), "a") as f:
        for s in sample:
            if s["review_id"] in bad:
                f.write(json.dumps(s) + "\n")
    for n in ("train", "val", "heldout"):
        p = os.path.join(a.out, f"{n}.jsonl")
        rows = [r for r in read(p) if r["state"] not in drop]
        report["kept"][n] = len(rows)
        report["files_sha256_16"][n] = write(p, rows)
    passed = rate >= report["spot_check"]["pass_rate_required"] and not report["strata_gaps"]
    report["spot_check"].update({"reviewer": decisions.get("reviewer"), "accepted_rate": round(rate, 3), "rejected_ids": sorted(bad), "rows_removed": len(drop)})
    report["status"] = "approved" if passed else "rejected"
    if passed:  # remember what was approved, so the next spot-check samples only new rows
        seen = approved_states(a.out)
        with open(os.path.join(a.out, "approved-rows.jsonl"), "a") as f:
            for n in ("train", "val", "heldout"):
                for r in read(os.path.join(a.out, f"{n}.jsonl")):
                    if r["state"] not in seen:
                        f.write(json.dumps({"state": r["state"]}) + "\n")
    if report["strata_gaps"] and rate >= report["spot_check"]["pass_rate_required"]:
        report["status_reason"] = "spot-check passed but coverage minimums are not met"
    json.dump(report, open(rp, "w"), indent=2)
    print(f"{report['status'].upper()} — accepted {rate:.0%} of {len(sample)} sampled rows; gaps: {report['strata_gaps'] or 'none'}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--card", required=True)
    r.add_argument("--raw", required=True)
    r.add_argument("--out", required=True)
    s = sub.add_parser("resample")
    s.add_argument("--card", required=True)
    s.add_argument("--out", required=True)
    p = sub.add_parser("approve")
    p.add_argument("--out", required=True)
    p.add_argument("--decisions", required=True)
    a = ap.parse_args()
    {"run": run, "resample": resample, "approve": approve}[a.cmd](a)
