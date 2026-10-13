"""
Merge owner-approved new rows into an approved dataset, keeping only rows the teacher agrees with
(owner rule, 2026-10-09: train on rows where Kolibri's strict reading and the label agree).

  .venv/bin/python consensus.py --base data/endorse/curated-v4 --new data/endorse/new-v5 \
      --teacher data/endorse/new-v5/teacher-kolibri-1.think.def.jsonl --out data/endorse/curated-v5

The base keeps its train/val/heldout as approved. From the new set (approved by the owner's spot-check) only train and
val rows that the teacher answered AND agreed with are added; disagreements and unanswered rows are listed in
`dropped.jsonl` for the report. The exam (base heldout) never changes.
"""
import argparse, json, os, shutil


def read(p):
    return [json.loads(l) for l in open(p) if l.strip()] if os.path.exists(p) else []


def write(p, rows):
    with open(p, "w") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--new", required=True)
    ap.add_argument("--teacher", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    for d, what in ((a.base, "base"), (a.new, "new")):
        st = json.load(open(os.path.join(d, "quality-report.json"))).get("status")
        if st != "approved":
            raise SystemExit(f"{what} dataset {d} is '{st}', not approved — nothing merged")
    verdict = {t["state"]: t for t in read(a.teacher)}
    os.makedirs(a.out, exist_ok=True)
    seen = {r["state"] for s in ("train", "val", "heldout") for r in read(os.path.join(a.base, f"{s}.jsonl"))}
    added, dropped = {}, []
    for s in ("train", "val"):
        rows = read(os.path.join(a.base, f"{s}.jsonl"))
        n = 0
        for r in read(os.path.join(a.new, f"{s}.jsonl")):
            t = verdict.get(r["state"])
            if r["state"] in seen:
                continue
            if t and t.get("teacher") is not None and t.get("agrees"):
                rows.append({**r, "tags": r.get("tags", []) + ["label:consensus"]}); n += 1
            else:
                dropped.append({**r, "dropped": "teacher disagreed" if t and t.get("teacher") is not None else "teacher gave no answer"})
        write(os.path.join(a.out, f"{s}.jsonl"), rows)
        added[s] = n
    shutil.copy(os.path.join(a.base, "heldout.jsonl"), os.path.join(a.out, "heldout.jsonl"))
    write(os.path.join(a.out, "dropped.jsonl"), dropped)
    base_rep = json.load(open(os.path.join(a.base, "quality-report.json")))
    new_rep = json.load(open(os.path.join(a.new, "quality-report.json")))
    report = {
        "use_case": base_rep.get("use_case"), "status": "approved",
        "approved": f"base: {base_rep.get('approved', base_rep.get('status'))} | new rows: {new_rep.get('approved', 'owner spot-check')} | "
                    "kept only where Kolibri's strict reading agrees (owner rule 2026-10-09)",
        "base": os.path.relpath(a.base), "new": os.path.relpath(a.new), "teacher": os.path.relpath(a.teacher),
        "added": added, "dropped": len(dropped),
        "counts": {s: len(read(os.path.join(a.out, f"{s}.jsonl"))) for s in ("train", "val", "heldout")},
    }
    json.dump(report, open(os.path.join(a.out, "quality-report.json"), "w"), indent=2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
