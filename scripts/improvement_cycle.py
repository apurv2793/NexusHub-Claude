#!/usr/bin/env python3
"""
Monthly improvement cycle (owner, 2026-10-09): as the models work through the backlogs, NexusHub turns
the verified work into better versions. Runs the first Saturday of each month at 14:00 UAE (after the
morning exam rotation), writes one report for the owner, and refreshes the model repos. It PROPOSES
trainings; nothing is trained or promoted without the owner's yes (docs/MODEL-LIFECYCLE.md §3).
  python3 scripts/improvement_cycle.py [--monthly]   (--monthly: only acts on the first Saturday)
Report: docs/improvement/<YYYY-MM>.md
"""
import argparse, datetime, json, os, re, sqlite3, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKEN = next((l.split("=", 1)[1].strip() for l in open(os.path.join(ROOT, ".env")) if l.startswith("NEXUSHUB_ADMIN_TOKEN=")), "")

# Training tracks: the service whose verified calls feed it, and how much new material makes a training worth it.
TRACKS = [
    ("L1 Laya referee (Think Tank)", "nexushub.decide", 200, "real review replies, Kolibri-labelled under the owner's rule, owner spot-check ≥ 95%"),
    ("L3 validator head (Manifold)", "manifold.supervisor_check", 200, "checker verdicts on Manifold proposals with outcomes"),
    ("L4 tool-call pre-check (Laya)", "manifold.supervisor_check", 300, "maker/checker pairs (2+ weeks of traffic)"),
    ("Greyspace coding adapter (Laguna)", "greyspace.unity_code", 100, "rounds that compiled and passed Play-mode checks"),
    ("Strategy preference (Ornith)", "manifold.strategy_generation", 300, "strategies Manifold marked BACKTESTED (out-of-sample only)"),
]


def api(path):
    req = urllib.request.Request(f"http://127.0.0.1:3200{path}", headers={"Authorization": f"Bearer {TOKEN}"})
    return json.load(urllib.request.urlopen(req, timeout=30))


def not_for_training(c):
    """Owner, 29-30 Nov: Claude's and Kimi's answers never train a model (same rule as notForTraining in server/services/retention.ts)."""
    by = c.get("writtenBy") or []
    return any(re.search("claude|anthropic|kimi|moonshot", x, re.I) for x in [c.get("model") or "", *by]) or ((c.get("model") or "").startswith("recipe:") and not by)


def calls_by_service():
    db = sqlite3.connect(os.path.join(ROOT, "data", "nexushub.db"))
    out = {}
    for (d,) in db.execute("select data from service_calls"):
        c = json.loads(d)
        s = out.setdefault(c["service"], {"kept": 0, "verified": 0, "trainable": 0})
        s["kept"] += 1
        s["trainable"] += not not_for_training(c)
        if (c.get("feedback") or {}).get("level") in ("VERIFIED", "BACKTESTED"):
            s["verified"] += 1
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--monthly", action="store_true")
    a = ap.parse_args()
    today = datetime.date.today()
    if a.monthly and not (today.weekday() == 5 and today.day <= 7):
        print(f"{today}: not the first Saturday — no cycle")
        return 0
    calls = calls_by_service()
    board = api("/api/v1/exams")["exams"]
    lines = [f"# Improvement cycle — {today:%Y-%m}", "", f"Generated {datetime.datetime.now():%Y-%m-%d %H:%M} by `scripts/improvement_cycle.py`. Proposals only: each training needs the owner's yes.", "",
             "## 1. Work the models did (services, kept call text)", "", "| Service | Calls kept | Caller-verified |", "|---|---|---|"]
    lines += [f"| `{s}` | {v['kept']} | {v['verified']} |" for s, v in sorted(calls.items())] or ["| — | 0 | 0 |"]
    lines += ["", "## 2. Exam board (latest per use case)", "", "| Use case | Best now | Score |", "|---|---|---|"]
    for e in board:
        done = [r for r in e["results"] if r.get("status") == "done" and r["headline"]["value"] is not None]
        if done:
            best = max(done, key=lambda r: r["headline"]["value"])
            lines.append(f"| `{e['useCase']}` | {best['label'][:40]} | {best['headline']['value']} ({best['headline']['name']}) |")
    lines += ["", "## 3. Training tracks — ready?", "", "| Track | Material so far | Needed | Ready | Data rule |", "|---|---|---|---|---|"]
    proposals = []
    for name, svc, need, rule in TRACKS:
        have = calls.get(svc, {}).get("trainable", 0)
        if svc == "nexushub.decide":  # L1's material is real debate replies exported for labelling, not service calls
            f = os.path.join(ROOT, "trainer", "data", "endorse", "real-batch", "train.jsonl")
            have = sum(1 for _ in open(f)) if os.path.exists(f) else 0
        ready = have >= need
        lines.append(f"| {name} | {have} | {need} | {'**yes**' if ready else 'not yet'} | {rule} |")
        if ready:
            proposals.append(f"- **Train {name}** on 419c (booked window), exam it, then a shadow week. Material: {have} examples.")
    gaps = [l for l in open(os.path.join(ROOT, "docs", "GAP-REGISTER.md")) if l.startswith("| ") and "| open" in l]
    lines += ["", "## 4. Open gaps", ""] + [f"- {g.split('|')[1].strip()}: {g.split('|')[2].strip()}" for g in gaps] or ["- none"]
    lines += ["", "## 5. Proposals for the owner", ""] + (proposals or ["- No track has enough new material yet; keep collecting."])
    out = os.path.join(ROOT, "docs", "improvement", f"{today:%Y-%m}.md")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, "w").write("\n".join(lines) + "\n")
    print("report:", out)
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "model_repos.py"), "--push"], check=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
