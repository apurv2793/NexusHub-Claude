"""
Teacher pass — a strong independent model re-reads every curated row and says YES/NO
(docs/TRAINING-PLAN.md ladder step 7, "distil"; Kolibri-1 scored 98.7% on the referee exam).

It never changes the dataset. It writes one verdict per row and a summary, so the owner
(spot-check) decides what to relabel or drop before the next head is trained.

  .venv/bin/python teacher_pass.py --card cards/nexushub.referee.endorse.json \
      --data data/endorse/curated --model kolibri-1 --url http://100.96.87.0:8100
"""
import argparse, collections, concurrent.futures as cf, json, os, re, sys, urllib.request

from curate import read, tag

# Same short question as the referee exam (where Kolibri scored 98.7%). The longer curation prompt
# spells out 'Answer YES if… / NO if…', which a model can echo back and confuse the reader.
TEACHER_PROMPT = "Question: {question}\n\n{state}\n\nAnswer YES or NO."
TEACHER_SYSTEM = "You judge one reply in a review. Answer with exactly one word: YES or NO."


def ask(url, model, prompt, think=False):
    # Reasoning off: with it on, Kolibri's thinking ran past the token limit and the reader picked up a
    # stray YES/NO from inside it (round-1 window, 2026-10-08). Off: one clean word, 12/12 on the held-out set.
    body = {"model": model, "messages": [{"role": "system", "content": TEACHER_SYSTEM}, {"role": "user", "content": prompt}],
            "temperature": 0, "max_tokens": 3000 if think else 20, "chat_template_kwargs": {"enable_thinking": think}}
    req = urllib.request.Request(f"{url.rstrip('/')}/v1/chat/completions", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    msg = json.load(urllib.request.urlopen(req, timeout=600 if think else 180))["choices"][0]["message"]
    raw = msg.get("content") or ""
    if "<think>" in raw and "</think>" not in raw:
        return None, raw[:500]  # cut off mid-reasoning: no answer, never a word taken from the reasoning
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw).upper()
    m = re.findall(r"\b(YES|NO)\b", text)
    return (None if not m else m[-1] == "YES"), raw[:500]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--card", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--url", required=True)
    ap.add_argument("--splits", default="train,val")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--think", action="store_true", help="reasoning on (slow, most accurate): second look at disagreements")
    ap.add_argument("--with-definition", action="store_true", help="show the card's YES/NO definition (think mode only: it can be echoed back)")
    ap.add_argument("--examples", help="owner gold verdicts (jsonl: state, owner, question) shown as worked examples; never labelled again")
    ap.add_argument("--recheck", help="a previous teacher file: re-ask only its disagreements and unanswered rows")
    a = ap.parse_args()
    card = json.load(open(a.card))
    q, d = card["question"], card["label_definition"]
    rows = [(s, r) for s in a.splits.split(",") for r in read(os.path.join(a.data, f"{s}.jsonl"))]
    shots = ""
    if a.examples:
        gold = read(a.examples)
        # A few verdicts per pattern the owner ruled on (AMEND + 'optional', 'is critical', plain caution, clean endorse).
        picks = [g for g in gold if g["question"] == "endorse"][:8]
        shots = "\n\n".join(f"EXAMPLE (owner's verdict: {'YES' if g['owner'] else 'NO'}):\n{g['state'][-900:]}" for g in picks)
        # Gold rows came from the spot-check sheet (state cut at ~900 chars, newlines shown as " ⏎ "): match on the
        # normalised start of the whole state — NOT a short prefix, which every reply to the same draft shares.
        norm = lambda x: " ".join(x.replace(" ⏎ ", " ").split())[:600]
        gold_states = {norm(g["state"]) for g in gold}
        rows = [(s, r) for s, r in rows if norm(r["state"]) not in gold_states]
    if a.recheck:
        redo = {o["state"] for o in read(a.recheck) if o["agrees"] is not True}
        rows = [(s, r) for s, r in rows if r["state"] in redo]

    def one(item):
        split, r = item
        try:
            # Each row carries its own question (endorse rows: the card's; point rows: "do all reviewers accept this point?").
            rq = next(iter(r.get("questions", {}).values()), {}).get("instructions") or q
            prompt = TEACHER_PROMPT.format(question=rq, state=r["state"])
            if a.with_definition and rq == q:
                prompt = f"Question: {q}\nYES means: {d['true']}\nNO means: {d['false']}\n\n" + (f"{shots}\n\nNOW JUDGE THIS ONE:\n" if shots else "") + f"{r['state']}\n\nAnswer YES or NO."
            v, raw = ask(a.url, a.model, prompt, think=a.think)
        except Exception as e:  # noqa: BLE001 — an error is recorded, never guessed
            return split, r, None, str(e), None
        return split, r, v, None, raw

    out, n = [], 0
    with cf.ThreadPoolExecutor(a.workers) as ex:
        for split, r, v, err, raw in ex.map(one, rows):
            n += 1
            label = next(iter(r["expected"].values()))
            out.append({"split": split, "stratum": tag(r, "intent:") or "real", "label": label, "teacher": v, "error": err,
                        "agrees": v == label if v is not None else None, "raw": raw, "state": r["state"]})
            if n % 50 == 0:
                print(f"  {n}/{len(rows)}", flush=True)
    name = f"{a.model}{'.think' if a.think else ''}{'.def' if a.with_definition else ''}{'.gold' if a.examples else ''}{'.recheck' if a.recheck else ''}"
    path = os.path.join(a.data, f"teacher-{name}.jsonl")  # every verdict + the model's exact reply
    with open(path, "w") as f:
        for o in out:
            f.write(json.dumps(o) + "\n")
    answered = [o for o in out if o["agrees"] is not None]
    by = collections.defaultdict(lambda: [0, 0])
    for o in answered:
        by[o["stratum"]][0] += o["agrees"]
        by[o["stratum"]][1] += 1
    summary = {
        "teacher": a.model, "rows": len(out), "answered": len(answered), "errors": sum(1 for o in out if o["error"]),
        "agreement": round(sum(o["agrees"] for o in answered) / max(1, len(answered)), 3),
        "disagreements": len(answered) - sum(o["agrees"] for o in answered),
        "agreement_by_stratum": {k: f"{v[0]}/{v[1]}" for k, v in sorted(by.items())},
        "file": path,
    }
    json.dump(summary, open(os.path.join(a.data, f"teacher-{name}.summary.json"), "w"), indent=2)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    sys.exit(main())
