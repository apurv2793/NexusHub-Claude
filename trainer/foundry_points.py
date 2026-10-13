"""
Data foundry — use case `nexushub.referee.point_support` (L2; docs/TRAINING-SATURDAY-2026-10-17.md).

Question the head answers: "Do all reviewers accept this point without objection?" — the same row shape the live
Converge point check sends (server/engine/converge.ts: "Point P2: <text> / Reviewer verdicts on this point: …").

Rows:
  - real: every point of every Converge review round (scripts/laya-export.ts output), labelled by the owner's strict
    rule — accepted only if every reviewer says AGREE; any AMEND or OBJECT = not accepted; rows with a missing verdict
    are left out. Held-out (the exam) = real rows from whole debates never used for train/val.
  - synthetic (train/val only): gemma4:31b on 419c writes verdict lines on real draft points (three different AGREE
    reasons, one AMEND, one OBJECT); rows are assembled from them with the label fixed by construction.

  .venv/bin/python foundry_points.py --real data/point_support/real-all.jsonl [--generate] [--workers 2]
Writes data/point_support/raw/{train,val,heldout}.jsonl. Generations are cached (raw/gen-cache.jsonl).
"""
import argparse, collections, concurrent.futures as cf, hashlib, json, os, random, re, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "point_support", "raw")
OLLAMA_419C = os.environ.get("OLLAMA_419C_URL", "http://100.96.87.0:11434")
WRITER = "gemma4:31b"
QUESTION = "Do all reviewers accept this point without objection?"
SEATS = ["Laguna", "Ornith", "Qwen", "Kimi"]
VERDICT = re.compile(r"^\s*\**\s*P\d+\b\s*\**\s*:\s*\**\s*(AGREE|AMEND|OBJECT)\b", re.I)

GEN_PROMPT = """A review panel is checking one point of a shared draft. Write five short reviewer verdicts on this point, each one
or two sentences, each starting with "{pid}:" exactly as shown.

Point {pid}: {text}

- agree: three verdicts that start "{pid}: AGREE —", each with a different, specific reason.
- amend: one verdict that starts "{pid}: AMEND:" and proposes a concrete rewording or addition to the point.
- object: one verdict that starts "{pid}: OBJECT:" and gives a concrete reason the point is wrong.
Return JSON only."""
SCHEMA = {"type": "object", "properties": {"agree": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 3},
          "amend": {"type": "string"}, "object": {"type": "string"}}, "required": ["agree", "amend", "object"]}


def row(state, accepted, tags):
    return {"state": state, "questions": {"accepted": {"type": "noul", "instructions": QUESTION}},
            "expected": {"accepted": accepted}, "tags": tags}


def split_of(debate):
    h = int(hashlib.sha1(debate.encode()).hexdigest(), 16)
    return "heldout" if h % 4 == 0 else "val" if h % 10 == 1 else "train"


def parse(state):
    head, verdicts = state.split("\n\nReviewer verdicts on this point:\n", 1)
    m = re.match(r"Point (P\d+): (.*)", head, re.S)
    return m.group(1), m.group(2).strip(), [l for l in verdicts.splitlines() if l.strip()]


def real_rows(paths):
    seen, out = set(), []
    for p in paths:
        for l in open(p):
            r = json.loads(l)
            if "accepted" not in r["questions"] or r["state"] in seen:
                continue
            seen.add(r["state"])
            pid, text, lines = parse(r["state"])
            words = [(VERDICT.match(l.split(": ", 1)[1]) or [None, None])[1] for l in lines]
            if any(w is None for w in words):
                continue  # a reviewer gave no verdict on this point: no clear label
            debate = next((t for t in r["tags"] if t.startswith("wf-")), "?")
            accepted = all(w.upper() == "AGREE" for w in words)
            out.append((debate, pid, text, row(r["state"], accepted, ["point", "real", debate, f"split:{split_of(debate)}"])))
    return out


def generate(pid, text):
    body = {"model": WRITER, "stream": False, "think": False, "format": SCHEMA, "options": {"temperature": 0.7},
            "messages": [{"role": "user", "content": GEN_PROMPT.format(pid=pid, text=text)}]}
    req = urllib.request.Request(f"{OLLAMA_419C}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    g = json.loads(json.load(urllib.request.urlopen(req, timeout=300))["message"]["content"])
    ok = (len(g["agree"]) == 3 and all(a.strip().upper().startswith(f"{pid}: AGREE") for a in g["agree"])
          and g["amend"].strip().upper().startswith(f"{pid}: AMEND") and g["object"].strip().upper().startswith(f"{pid}: OBJECT"))
    return g if ok else None


def assemble(pid, text, g, debate, rnd):
    """Five rows per point, labels by construction: two all-AGREE, one AMEND, one OBJECT, one with both."""
    def state(lines):
        seats = rnd.sample(SEATS, len(SEATS))
        return f"Point {pid}: {text}\n\nReviewer verdicts on this point:\n" + "\n".join(f"{s}: {l.strip()}" for s, l in zip(seats, lines))
    agree = [a.strip() for a in g["agree"]] + [f"{pid}: AGREE"]
    sp = f"split:{split_of(debate)}"
    base = ["point", "synthetic", "gen:gemma", debate, sp]
    rows = [row(state(rnd.sample(agree, 4)), True, base + ["intent:all_agree"]),
            row(state(rnd.sample(agree, 4)), True, base + ["intent:all_agree"]),
            row(state(rnd.sample(agree, 3) + [g["amend"]]), False, base + ["intent:one_amend"]),
            row(state(rnd.sample(agree, 3) + [g["object"]]), False, base + ["intent:one_object"]),
            row(state(rnd.sample(agree, 2) + [g["amend"], g["object"]]), False, base + ["intent:mixed_dissent"])]
    for r in rows:  # shuffle the verdict order so the dissent isn't always last
        head, body = r["state"].split("\nReviewer verdicts on this point:\n")
        lines = body.split("\n"); rnd.shuffle(lines)
        r["state"] = head + "\nReviewer verdicts on this point:\n" + "\n".join(lines)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--real", nargs="+", required=True)
    ap.add_argument("--generate", action="store_true", help="call gemma4:31b on 419c for synthetic rows (train/val debates only)")
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    real = real_rows(a.real)
    out = collections.defaultdict(list)
    for debate, pid, text, r in real:
        out[split_of(debate)].append(r)

    cache_path = os.path.join(OUT, "gen-cache.jsonl")
    cache = {}
    if os.path.exists(cache_path):
        for l in open(cache_path):
            c = json.loads(l); cache[c["key"]] = c["gen"]
    todo = {(pid, text): debate for debate, pid, text, _ in real if split_of(debate) != "heldout"}
    if a.generate:
        need = [k for k in todo if f"{k[0]}|{k[1]}" not in cache]
        print(f"generating verdict lines for {len(need)} points with {WRITER} …", flush=True)
        with cf.ThreadPoolExecutor(a.workers) as ex, open(cache_path, "a") as f:
            for (pid, text), g in zip(need, ex.map(lambda k: _safe(generate, *k), need)):
                if g:
                    cache[f"{pid}|{text}"] = g
                    f.write(json.dumps({"key": f"{pid}|{text}", "gen": g}) + "\n"); f.flush()
    rnd = random.Random(7)
    for (pid, text), debate in sorted(todo.items()):
        g = cache.get(f"{pid}|{text}")
        if g:
            out[split_of(debate)].extend(assemble(pid, text, g, debate, rnd))

    for s in ("train", "val", "heldout"):
        with open(os.path.join(OUT, f"{s}.jsonl"), "w") as f:
            for r in out[s]:
                f.write(json.dumps(r) + "\n")
    summary = {s: dict(collections.Counter(("real" if "real" in r["tags"] else "synthetic") + ("/yes" if r["expected"]["accepted"] else "/no") for r in out[s])) for s in ("train", "val", "heldout")}
    print(json.dumps({"rows": summary, "generated_points": sum(1 for k in todo if f"{k[0]}|{k[1]}" in cache), "points_needing_generation": len(todo)}, indent=1))


def _safe(fn, *args):
    try:
        return fn(*args)
    except Exception as e:  # noqa: BLE001 — a failed generation is skipped and retried next run (cache)
        print(f"  generation failed: {e}", flush=True)
        return None


if __name__ == "__main__":
    main()
