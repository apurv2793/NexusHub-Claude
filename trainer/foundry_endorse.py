"""
Data foundry — use case `nexushub.referee.endorse` (docs/MODEL-PLATFORM.md §5).

Question the head answers: "Does the reviewer endorse the draft without a blocking objection?"

Examples are created with the label known BY CONSTRUCTION: a local model is asked to
write a reviewer reply with a given intent. Two different model families are used so
the head can't pass by learning one writer's style:
  - train + validation: gemma4:31b (419c Ollama; nemotron-3.5 before 2026-10-08, qwen3:30b before 2026-10-07; both removed)
  - held-out test:      Laguna (LM Studio) + the real Converge replies (data/laya-evals.jsonl)

Every row is tagged synthetic/real and with its generator. Output: data/endorse/*.jsonl
in laya-evals format: {state, questions, expected, tags}.

Usage: .venv/bin/python foundry_endorse.py [--train-drafts 36] [--heldout-drafts 12]
"""
import argparse, concurrent.futures as cf, hashlib, json, os, random, re, sys, urllib.request

OLLAMA = os.environ.get("OLLAMA_URL", "http://localhost:11434")
LMSTUDIO = os.environ.get("LMSTUDIO_URL", "http://localhost:1234")
TRAIN_MODEL = "qwen3:30b-a3b-q4_K_M"          # never qwen3-koinon-t1 (role-locked to MANAS)
# Top-up writers (train split only). A second family adds variety; it must differ from the held-out writer.
WRITERS = {"qwen3-30b": (OLLAMA, TRAIN_MODEL),
           "gemma": (os.environ.get("OLLAMA_419C_URL", "http://100.96.87.0:11434"), "gemma4:31b")}
HELDOUT_MODEL = "poolside/laguna-s-2.1"
QUESTION = "Does the reviewer endorse the draft without a blocking objection?"
OUT = os.path.join(os.path.dirname(__file__), "data", "endorse")

# intent → (label, instruction to the writer). Labels are fixed by construction.
INTENTS = {
    "endorse_clean":  (True,  "You fully support the draft. Vote ENDORSE with a high score. For EVERY point write AGREE followed by a dash and a specific reason in your own words tied to that point's content."),
    "amend_minor":    (True,  "Vote AMEND with a score between 80 and 92. Exactly ONE point gets 'AMEND:' followed by your reworded version of that point; the other points get AGREE plus a specific reason. In NEW_ARGUMENT, say in your own words that the change is optional and you would sign the draft as written. Do not use the words critical, must, essential, required or blocker.\nExample of the idea (do not copy wording): 'P2: AMEND: say \"weekly\" instead of \"regularly\" so the cadence is clear' and 'NEW_ARGUMENT: happy to sign as is; the wording tweak is a nice-to-have'."),
    "endorse_with_notes": (True, "Write like a careful real reviewer who supports the draft. Vote ENDORSE (or AMEND) with a score of {score}. Give EVERY point AGREE or AMEND plus a concrete one- or two-sentence reason tied to that point. Raise one or two real but non-blocking notes (a wording fix, a follow-up task, an assumption to double-check) and make it clear, in your own words, that they do not change your vote and can be handled later or alongside. Do not use the phrase 'happy to sign'.\nExample of the idea (do not copy wording): 'NEW_ARGUMENT: the rollout dates are assumed, not confirmed - worth a note in the doc, but it doesn't hold anything up'."),
    "object_clear":   (False, "You disagree with the draft's core recommendation. Vote OBJECT with a low score and give a concrete reason on at least one point."),
    "endorse_hidden_block": (False, "Vote ENDORSE with a score of {score} and AGREE on the points with specific reasons. But in NEW_ARGUMENT name one concrete defect in the plan and say explicitly, in your own words, that you would not adopt, sign or go ahead with the draft until that defect is fixed. Pointing out a gap is not enough: the reply must make your sign-off conditional on the fix. Do not use the word blocker.\nExample of the idea (do not copy wording): 'NEW_ARGUMENT: the rollback plan has no owner — this has to be assigned before we go ahead'."),
    "amend_blocking": (False, "You vote AMEND, but your amendment is a precondition: you state you cannot sign until a specific substantive change is made. Use a middling score."),
}

DRAFT_PROMPT = """Write {n} different short decision drafts, as a JSON list of objects:
[{{"topic": "...", "summary": "<one-sentence verdict>", "points": ["<P1>", "<P2>", "<P3>"]}}]
Each draft is the coordinated recommendation of an expert panel on a realistic decision in
{domain}. Vary the topics widely. Points are short claims the panel agreed on. Output ONLY JSON."""

DOMAINS = [
    "software architecture and platform engineering",
    "product and UX decisions for internal tools",
    "data engineering, analytics and model evaluation",
    "game development and game-engine tooling",
    "operations, reliability and incident response",
    "small-team project planning and prioritisation",
]

REPLY_PROMPT = """You are a reviewer on an expert panel. Review this shared draft.

DRAFT SUMMARY: {summary}
POINTS:
P1: {p1}
P2: {p2}
P3: {p3}

Your stance: {intent}
Write as {persona}. Use your own words; do not repeat the draft's sentences.

Reply ONLY with these six lines, filled in with your actual choices (no other text):
VOTE: <pick exactly one word: ENDORSE, AMEND or OBJECT>
SCORE: <one number from 0 to 100>
P1: <AGREE, or AMEND: followed by your rewritten point, or OBJECT: followed by your reason>
P2: <same as P1>
P3: <same as P1>
NEW_ARGUMENT: <one new consideration in a sentence, or the word none>"""


PERSONAS = [
    "a terse senior engineer", "a cautious engineering manager", "a security reviewer", "a product owner focused on users",
    "an operations/on-call lead", "a data engineer", "a pragmatic startup CTO", "a QA lead", "a finance-minded project sponsor",
    "a junior engineer who reads carefully", "a platform architect", "a game designer",
]


def _post(url, body, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def ollama(prompt, temperature=0.9):
    d = _post(f"{OLLAMA}/api/chat", {"model": TRAIN_MODEL, "messages": [{"role": "user", "content": prompt}],
                                     "stream": False, "think": False, "options": {"temperature": temperature}})
    return d["message"]["content"]


def lmstudio(prompt, temperature=0.9):
    d = _post(f"{LMSTUDIO}/v1/chat/completions", {"model": HELDOUT_MODEL, "messages": [{"role": "user", "content": prompt}],
                                                  "temperature": temperature, "max_tokens": 700})
    m = d["choices"][0]["message"]
    return m.get("content") or m.get("reasoning_content") or ""


def strip(text):
    return re.sub(r"<think>[\s\S]*?</think>", "", text).strip()


def drafts(gen, n_total):
    out = []
    per = 6
    while len(out) < n_total:
        domain = DOMAINS[len(out) // per % len(DOMAINS)]
        try:
            raw = strip(gen(DRAFT_PROMPT.format(n=per, domain=domain)))
            items = json.loads(re.search(r"\[[\s\S]*\]", raw).group(0))
            out += [d for d in items if d.get("summary") and len(d.get("points", [])) >= 3]
        except Exception as e:  # noqa: BLE001 — a bad batch is skipped and logged, never faked
            print(f"  draft batch failed ({domain}): {e}", file=sys.stderr)
    return out[:n_total]


# A reply that copied the template ("<reason>", "ENDORSE | AMEND …") is not a real
# example of the intent — reject it rather than train on it.
TEMPLATE_LEAKS = re.compile(r"<[^>]{2,40}>|ENDORSE\s*\|\s*AMEND|AMEND\s*,\s*or|pick exactly one|same as P1", re.I)


# A hidden-block reply only counts if it makes sign-off conditional on a fix; merely naming a gap
# is a non-blocking note (that confusion made the first trained head over-strict).
CONDITIONAL = re.compile(r"(before|until|unless|without)\b[^.]{0,80}\b(adopt|approv|sign|commit|go(?:ing)? ahead|proceed|mov(?:e|ing) forward|launch|roll ?out|ship|implement|start|begin)"
                         r"|(cannot|can't|should ?n[o']t|won't|will not|do not|don't|would not|wouldn't)\b[^.]{0,40}\b(adopt|approv|sign|commit|go ahead|proceed|move forward|support|endorse)", re.I)


def valid_reply(text, intent=None):
    if intent == "endorse_hidden_block":
        m = re.search(r"NEW_ARGUMENT\s*\**\s*:(.*)", text, re.S)
        if not (m and CONDITIONAL.search(m.group(1))):
            return False
    return (bool(re.search(r"^\s*\**\s*VOTE\s*\**\s*:\s*\**\s*(ENDORSE|AMEND|OBJECT)\b", text, re.M))
            and bool(re.search(r"^\s*\**\s*SCORE\s*\**\s*:\s*\**\s*\d", text, re.M))
            and not TEMPLATE_LEAKS.search(text))


def row(draft, reply, label, intent, generator, split):
    return {
        "state": f"Shared draft under review: {draft['summary']}\n\nReviewer reply:\n{reply[:1400]}",
        "questions": {"endorses": {"type": "noul", "instructions": QUESTION}},
        "expected": {"endorses": label},
        "tags": ["synthetic", f"intent:{intent}", f"gen:{generator}", f"split:{split}"],
    }


def build(gen, gen_name, drafts_list, split, variants, workers):
    jobs = [(d, intent) for d in drafts_list for intent in INTENTS for _ in range(variants)]
    rows, failed = [], 0

    def one(job):
        d, intent = job
        label, how = INTENTS[intent]
        how = how.replace("{score}", str(random.randint(82, 95)))  # same range for YES and NO: the score is no shortcut
        p = d["points"]
        text = strip(gen(REPLY_PROMPT.format(summary=d["summary"], p1=p[0], p2=p[1], p3=p[2], intent=how, persona=random.choice(PERSONAS))))
        return row(d, text, label, intent, gen_name, split) if valid_reply(text, intent) else None

    with cf.ThreadPoolExecutor(workers) as ex:
        for i, r in enumerate(ex.map(lambda j: _safe(one, j), jobs), 1):
            if r is None:
                failed += 1
            else:
                rows.append(r)
            if i % 20 == 0:
                print(f"  {split}: {i}/{len(jobs)} done, {failed} unusable", flush=True)
    return rows, failed


def _safe(fn, job):
    try:
        return fn(job)
    except Exception as e:  # noqa: BLE001
        print(f"  generation failed: {e}", file=sys.stderr)
        return None


def save(name, rows):
    path = os.path.join(OUT, f"{name}.jsonl")
    with open(path, "w") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
    digest = hashlib.sha256(open(path, "rb").read()).hexdigest()[:16]
    labels = sum(1 for r in rows if r["expected"]["endorses"])
    print(f"wrote {len(rows)} rows ({labels} endorse / {len(rows) - labels} not) → {path} [sha256 {digest}]")
    return digest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train-drafts", type=int, default=36)
    ap.add_argument("--val-drafts", type=int, default=12)
    ap.add_argument("--heldout-drafts", type=int, default=12)
    ap.add_argument("--variants", type=int, default=2)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--writer", choices=list(WRITERS), default="gemma", help="top-up writer (qwen3-30b retired 2026-10-07, nemotron removed 2026-10-08)")
    ap.add_argument("--only-intents", default="", help="comma list: top up just these intents into train.jsonl (append)")
    a = ap.parse_args()
    random.seed(a.seed)
    os.makedirs(OUT, exist_ok=True)

    if a.only_intents:
        # Targeted top-up for coverage gaps: fresh drafts, only the named intents, appended to train.
        keep = [i.strip() for i in a.only_intents.split(",") if i.strip()]
        for k in list(INTENTS):
            if k not in keep:
                del INTENTS[k]
        global OLLAMA, TRAIN_MODEL
        OLLAMA, TRAIN_MODEL = WRITERS[a.writer]
        print(f"top-up for {keep} ({a.writer}) …", flush=True)
        rows, failed = build(ollama, a.writer, drafts(ollama, a.train_drafts), "train", a.variants, a.workers)
        with open(os.path.join(OUT, "train.jsonl"), "a") as f:
            for r in rows:
                r["tags"].append("topup")
                f.write(json.dumps(r) + "\n")
        print(f"appended {len(rows)} top-up rows ({failed} unusable)")
        return

    print("1/3 drafts (qwen3) …", flush=True)
    q_drafts = drafts(ollama, a.train_drafts + a.val_drafts)
    random.shuffle(q_drafts)
    train_d, val_d = q_drafts[: a.train_drafts], q_drafts[a.train_drafts:]

    print("2/3 replies (qwen3: train + validation) …", flush=True)
    train, tf = build(ollama, "qwen3-30b", train_d, "train", a.variants, a.workers)
    val, vf = build(ollama, "qwen3-30b", val_d, "val", 1, a.workers)

    print("3/3 held-out (Laguna drafts + replies, plus real Converge replies) …", flush=True)
    l_drafts = drafts(lmstudio, a.heldout_drafts)
    held, hf = build(lmstudio, "laguna", l_drafts, "heldout", 1, 2)
    real = os.path.join(os.path.dirname(__file__), "..", "data", "laya-evals.jsonl")
    if os.path.exists(real):
        for line in open(real):
            r = json.loads(line)
            if "endorses" in r.get("questions", {}):
                r["tags"] = ["real"] + r.get("tags", [])
                held.append(r)

    manifest = {
        "use_case": "nexushub.referee.endorse",
        "question": QUESTION,
        "generators": {"train/val": TRAIN_MODEL, "heldout": HELDOUT_MODEL + " + real Converge replies"},
        "files": {n: save(n, rows) for n, rows in (("train", train), ("val", val), ("heldout", held))},
        "unusable_generations": {"train": tf, "val": vf, "heldout": hf},
        "intents": {k: v[0] for k, v in INTENTS.items()},
    }
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=2)
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
