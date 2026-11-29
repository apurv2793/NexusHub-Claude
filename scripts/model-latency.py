#!/usr/bin/env python3
"""
Model time benchmark (owner 2026-10-11: "observe the average time taken by Ornith to make its own benchmark").

Reads the timing log (data/service-timings.jsonl: every model-service call, ok or not) and writes
docs/benchmarks/strategy-latency.md: per service and model, the number of calls, outcomes, and time
taken (average, typical = median, slow = 90th percentile, slowest). A model gets its own benchmark once
it has at least MIN_OK answered calls; the report then suggests a deadline (95th percentile + 25%).
Calls before the log existed (2026-10-11) are added from the kept call records, answered calls only,
and marked as such.

  python3 scripts/model-latency.py [--service manifold.strategy_generation] [--days 30]
Runs daily at 07:30 UAE (launchd com.nexushub.latency-report), after Manifold's nightly factory run.
"""
import argparse, datetime as dt, json, math, os, sqlite3, statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "docs", "benchmarks", "strategy-latency.md")
MIN_OK = 10


def pct(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    k = (len(xs) - 1) * p
    f, c = math.floor(k), math.ceil(k)
    return xs[f] if f == c else xs[f] + (xs[c] - xs[f]) * (k - f)


def fmt(ms):
    return "—" if ms is None else (f"{ms / 1000:.1f} s" if ms < 90_000 else f"{ms / 60000:.1f} min")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--service", default="manifold.strategy_generation")
    ap.add_argument("--days", type=int, default=30)
    a = ap.parse_args()
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=a.days)).isoformat()
    rows, seen_log_start = [], None
    # the live log plus its rotated parts (service-timings-<date>.jsonl, from 50 MB)
    parts = sorted(f for f in os.listdir(DATA) if f.startswith("service-timings") and f.endswith(".jsonl"))
    for part in parts:
        for line in open(os.path.join(DATA, part)):
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get("outcome") == "queued":
                continue  # a ticket was taken; its answer has its own line (counting both would show a false failure)
            if ":test:" in (e.get("callerRef") or ""):
                continue  # callers' live checks (e.g. manifold-claude:test:think-option-check) aren't real work
            if e.get("service") == a.service and e.get("at", "") >= since:
                # Thinking on/off comparison (owner 2026-10-15): the caller's choice is part of the row's label.
                if e.get("think") is not None:
                    e = {**e, "model": f"{e.get('model')} · thinking {'on' if e['think'] else 'off'}"}
                rows.append({**e, "src": "log"})
                seen_log_start = min(seen_log_start or e["at"], e["at"])
    # Before the timing log: answered calls from the kept records (timeouts were not recorded then).
    db = sqlite3.connect(os.path.join(DATA, "nexushub.db"))
    for (d,) in db.execute("select data from service_calls"):
        c = json.loads(d)
        if c.get("service") != a.service or c.get("at", "") < since or (seen_log_start and c["at"] >= seen_log_start):
            continue
        if isinstance(c.get("latencyMs"), (int, float)) and not (c.get("callerRef") or "").startswith("nexushub:"):
            rows.append({"at": c["at"], "model": c.get("model"), "outcome": "ok", "latencyMs": c["latencyMs"], "callerRef": c.get("callerRef"), "src": "records"})

    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    lines = [f"# Model time benchmark: `{a.service}`", "",
             f"Generated {now} by `scripts/model-latency.py` (last {a.days} days). Every number comes from the timing log; "
             f"\"—\" = not enough data. A model gets its own benchmark after {MIN_OK} answered calls.", "",
             "| Model | Calls | Answered | Timed out | Other failures | Average | Typical (median) | Slow (90%) | Slowest | Benchmark |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    models = sorted({r.get("model") or "unknown" for r in rows})
    for m in models:
        rs = [r for r in rows if (r.get("model") or "unknown") == m]
        ok = [r["latencyMs"] for r in rs if r.get("outcome") == "ok"]
        to = sum(1 for r in rs if r.get("outcome") == "timeout")
        bad = sum(1 for r in rs if r.get("outcome") not in ("ok", "timeout"))
        avg = statistics.mean(ok) if ok else None
        if len(ok) >= MIN_OK:
            p95 = pct(ok, 0.95)
            bench = f"typical {fmt(pct(ok, 0.5))}, plan for {fmt(pct(ok, 0.9))}; suggested deadline {math.ceil(p95 * 1.25 / 30000) * 30} s"
        else:
            bench = f"needs {MIN_OK - len(ok)} more answered calls"
        lines.append(f"| `{m}` | {len(rs)} | {len(ok)} | {to} | {bad} | {fmt(avg)} | {fmt(pct(ok, 0.5))} | {fmt(pct(ok, 0.9))} | {fmt(max(ok) if ok else None)} | {bench} |")
    if not models:
        lines.append("| — | 0 | 0 | 0 | 0 | — | — | — | — | no calls yet |")
    lines += ["", "## Nights", "", "| Night (UTC) | Model | Answered | Timed out | Average |", "|---|---|---|---|---|"]
    nights = {}
    for r in rows:
        nights.setdefault((r["at"][:10], r.get("model") or "unknown"), []).append(r)
    for (day, m), rs in sorted(nights.items()):
        ok = [r["latencyMs"] for r in rs if r.get("outcome") == "ok"]
        lines.append(f"| {day} | `{m}` | {len(ok)} | {sum(1 for r in rs if r.get('outcome') == 'timeout')} | {fmt(statistics.mean(ok) if ok else None)} |")
    lines += ["", "Notes: the service deadline is in `config/model-registry.json` (services → `deadlineSeconds`). "
              "Rows before the timing log started come from kept call records and include answered calls only."]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w").write("\n".join(lines) + "\n")
    print(OUT)


if __name__ == "__main__":
    main()
