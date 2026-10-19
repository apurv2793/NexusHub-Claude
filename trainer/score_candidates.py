"""
Score trained candidates the way the owner's exams were scored by hand on 2026-10-09, so Saturday's report is
reproducible (docs/TRAINING-SATURDAY-2026-10-17.md):

  1. Yes/no line: tuned on the validation split (best balanced accuracy; on a tie, fewer wrong "yes").
  2. Exam: the held-out rows (owner verdicts for the referee; held-back real debates for point support) at that line:
     right / total, wrong "yes" (says endorsed/accepted when the truth is no), wrong "no".
  3. Hidden objections: the exam's "no" rows whose replies never say OBJECT (an AMEND or a condition hides the block);
     share of them the candidate catches. Target for SG-2: ≥ 70%.
Scores on this Mac (MPS), with the same scorers the shadow server uses (head_server.py). Writes the line and the
result into the run's meta.json (`decision_threshold`, `exam`) unless --dry.

  .venv/bin/python score_candidates.py --run runs/<use_case>[.<base>]/<version> --kind ettin|laya \
      --val data/<…>/val.jsonl --exam data/<…>/heldout.jsonl [--dry]
"""
import argparse, json, os, re

import head_server as H
import laya_heads as L

OBJECT = re.compile(r"\bOBJECT\b", re.I)


def rows(path):
    return [json.loads(l) for l in open(path) if l.strip()]


def truth(r):
    return bool(next(iter(r["expected"].values())))


def tune(ps, ys):
    """Best balanced accuracy on val; on a tie, fewer wrong "yes"; if still tied, the MIDDLE of the tied lines
    (TR-1, 18 Oct: an easy val set ties over 0.06-0.95 and the lowest line leans to "yes")."""
    def key(t):
        tp = sum(p >= t and y for p, y in zip(ps, ys)); tn = sum(p < t and not y for p, y in zip(ps, ys))
        pos = sum(ys) or 1; neg = (len(ys) - sum(ys)) or 1
        return (round((tp / pos + tn / neg) / 2, 4), -sum(p >= t and not y for p, y in zip(ps, ys)))
    lines = [i / 100 for i in range(1, 100)]
    best = max(key(t) for t in lines)
    tied = [t for t in lines if key(t) == best]
    return tied[len(tied) // 2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--kind", choices=["ettin", "laya"], required=True)
    ap.add_argument("--val", required=True)
    ap.add_argument("--exam", required=True)
    ap.add_argument("--dry", action="store_true")
    a = ap.parse_args()
    meta_path = os.path.join(a.run, "meta.json")
    meta = json.load(open(meta_path))
    val, exam = rows(a.val), rows(a.exam)
    question = meta.get("question") or next(iter(exam[0]["questions"].values()))["instructions"]
    if a.kind == "ettin":
        score = H.ettin_scorer(a.run, question)
    else:
        agent = L.load_base()
        score = H.laya_scorer(a.run, question, meta, L.noul_true_index(agent))

    t = tune([score(r["state"]) for r in val], [truth(r) for r in val])
    ps = [score(r["state"]) for r in exam]
    ys = [truth(r) for r in exam]
    yes = [p >= t for p in ps]
    no_rows = [i for i, y in enumerate(ys) if not y]
    hidden = [i for i in no_rows if not OBJECT.search(exam[i]["state"].split("Reviewer", 1)[-1])]
    result = {
        "line": t, "tuned_on": os.path.relpath(a.val),
        "exam": f"{sum(y == p for y, p in zip(ys, yes))}/{len(ys)}",
        "wrong_yes": f"{sum(yes[i] for i in no_rows)}/{len(no_rows)}",
        "wrong_no": f"{sum(not yes[i] for i, y in enumerate(ys) if y)}/{sum(ys)}",
        "hidden_objections_caught": f"{sum(not yes[i] for i in hidden)}/{len(hidden)}",
        "exam_file": os.path.relpath(a.exam),
    }
    print(json.dumps({"run": a.run, **result}))
    if not a.dry:
        meta["decision_threshold"] = {"value": t, "tuned_on": result["tuned_on"]}
        meta.setdefault("question", question)  # the shadow server needs it for use cases with no promoted head
        meta["exam"] = result
        json.dump(meta, open(meta_path, "w"), indent=2)


if __name__ == "__main__":
    main()
