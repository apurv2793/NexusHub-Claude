"""
Laya head server — ONE shared encoder in memory, any number of per-use-case heads.

  GET  /health                    → base revision, loaded heads (+ size, version, eval), shadow candidates
  POST /v1/heads/<use_case>       → {"state": "..."}  →  {"p": P(true), "confidence": …, "use_case", "version",
                                       "shadow": [{"name", "version", "p", "threshold", "endorses"} | {"name", "error"}]}

Shadow candidates (shadow.json) answer beside the head on every request; recorded, never decisive.

Runs beside the stock referee (laya-serve :8010), never instead of it. Each head is the
~26.5M-param decision part trained by laya_heads.py; the ~395M-param encoder is shared.

ponytail: heads are swapped into one model under a lock (~ms per swap), so requests are
served one at a time. Fine for referee traffic; give each head its own module sharing the
encoder if concurrent throughput ever matters.

  .venv/bin/python head_server.py [--port 8011] [--runs runs]
"""
import argparse, glob, json, os, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from safetensors.torch import load_file

import laya_heads as L

HERE = os.path.dirname(os.path.abspath(__file__))


def latest_heads(runs_dir):
    """Newest frozen-encoder version per use case that passed its evaluation gate (heads that
    retrained encoder layers need their own encoder copy — they are served as shadow candidates)."""
    heads = {}
    for meta_path in sorted(glob.glob(os.path.join(runs_dir, "*", "*", "meta.json"))):
        meta = json.load(open(meta_path))
        if (meta.get("gate") or {}).get("passed") and not meta.get("training", {}).get("unfreeze_top"):
            heads[meta["use_case"]] = (os.path.dirname(meta_path), meta)  # sorted → newest wins
    return heads


def ettin_scorer(path, question):
    """Full Ettin classifier, scored exactly like ettin_head.p_true (same input text, P(true)=softmax[:,1])."""
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    import ettin_head as E
    dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    tok = AutoTokenizer.from_pretrained(path)
    model = AutoModelForSequenceClassification.from_pretrained(path).to(dev).eval()

    def score(state):
        row = {"state": state, "questions": {"q": {"type": "noul", "instructions": question}}, "expected": {"q": False}}
        enc = tok(E.text(row)[0], truncation=True, max_length=1024, return_tensors="pt").to(dev)
        with torch.no_grad():
            return torch.softmax(model(**enc).logits.float(), -1)[0, 1].item()
    return score


def laya_scorer(path, question, meta, true_idx):
    """Laya head with retrained top encoder layers: its own encoder copy, trained weights applied."""
    agent = L.load_base()
    agent.model.load_state_dict({k: v.float().to(agent.device) for k, v in load_file(os.path.join(path, "head.safetensors")).items()}, strict=False)

    def score(state):
        row = {"state": state, "questions": {"q": {"type": "noul", "instructions": question}}, "expected": {"q": False}}
        return L.predict_p(agent, L.encode_frozen(agent, [row]), true_idx, meta["temperature_noul"])[0]
    return score


class Heads:
    def __init__(self, runs_dir, shadow_cfg=os.path.join(HERE, "shadow.json")):
        self.agent = L.load_base()
        self.true_idx = L.noul_true_index(self.agent)
        self.base_state = {k: v.clone() for k, v in L.head_state(self.agent.model).items()}
        self.heads, self.current, self.lock = {}, None, threading.Lock()
        for use_case, (path, meta) in latest_heads(runs_dir).items():
            sd = {k: v.float().to(self.agent.device) for k, v in load_file(os.path.join(path, "head.safetensors")).items()}
            self.heads[use_case] = {"state": sd, "meta": meta, "version": os.path.basename(path)}
        print(f"encoder shared; heads loaded: {sorted(self.heads) or 'none'}", flush=True)
        self.shadow = {}
        for use_case, cands in (json.load(open(shadow_cfg)) if os.path.exists(shadow_cfg) else {}).items():  # also use cases with no promoted head yet
            question = self.heads[use_case]["meta"]["question"] if use_case in self.heads else None
            for c in cands:
                path = os.path.join(HERE, c["path"])
                e = {"name": c["name"], "kind": c["kind"], "version": os.path.basename(path)}
                try:  # a broken candidate is reported, never fatal
                    meta = json.load(open(os.path.join(path, "meta.json")))
                    e["threshold"] = float((meta.get("decision_threshold") or {}).get("value", 0.5))
                    q = meta.get("question") or question
                    e["score"] = ettin_scorer(path, q) if c["kind"] == "ettin" else laya_scorer(path, q, meta, self.true_idx)
                except Exception as ex:  # noqa: BLE001
                    e["error"] = f"load failed: {ex}"
                self.shadow.setdefault(use_case, []).append(e)
                print(f"shadow {use_case} {c['name']}: {e.get('error', 'loaded')}", flush=True)

    def shadow_answers(self, use_case, state):
        out = []
        for e in self.shadow.get(use_case, []):
            r = {"name": e["name"], "version": e["version"]}
            try:
                if "error" in e:
                    raise RuntimeError(e["error"])
                p = e["score"](state)
                r.update(p=round(p, 4), threshold=e["threshold"], endorses=p >= e["threshold"])
            except Exception as ex:  # noqa: BLE001
                r["error"] = str(ex)
            out.append(r)
        return out

    def predict(self, use_case, state):
        if use_case not in self.heads:  # shadow-only (e.g. point support before any head is promoted)
            with self.lock:
                return {"use_case": use_case, "version": None, "p": None, "shadow": self.shadow_answers(use_case, state)}
        h = self.heads[use_case]
        q = {"type": "noul", "instructions": h["meta"]["question"]}
        row = {"state": state, "questions": {"q": q}, "expected": {"q": False}}
        with self.lock:
            if self.current != use_case:
                self.agent.model.load_state_dict(h["state"], strict=False)
                self.current = use_case
            b = L.encode_frozen(self.agent, [row])
            p = L.predict_p(self.agent, b, self.true_idx, h["meta"]["temperature_noul"])[0]
            shadow = self.shadow_answers(use_case, state)
        return {"use_case": use_case, "version": h["version"], "p": round(p, 4), "confidence": round(max(p, 1 - p), 4), "shadow": shadow}


def serve(port, runs_dir):
    heads = Heads(runs_dir)

    class H(BaseHTTPRequestHandler):
        def _send(self, code, body):
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path != "/health":
                return self._send(404, {"error": "not found"})
            self._send(200, {"status": "ok", "base": {"repo": L.BASE_REPO, "revision": L.BASE_REVISION},
                             "heads": {u: {"version": h["version"], "bytes": h["meta"]["head"]["bytes"], "gate": h["meta"].get("gate")}
                                       for u, h in heads.heads.items()},
                             "shadow": {u: [{k: e[k] for k in ("name", "kind", "version", "threshold", "error") if k in e} for e in es]
                                        for u, es in heads.shadow.items()}})

        def do_POST(self):
            parts = self.path.strip("/").split("/")
            if len(parts) != 3 or parts[:2] != ["v1", "heads"]:
                return self._send(404, {"error": "not found"})
            if parts[2] not in heads.heads and parts[2] not in heads.shadow:
                return self._send(404, {"error": f"no promoted head for use case '{parts[2]}'"})
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                state = body.get("state")
                if not isinstance(state, str) or not state:
                    return self._send(400, {"error": "state (string) is required"})
                self._send(200, heads.predict(parts[2], state[:20000]))
            except Exception as e:  # noqa: BLE001
                self._send(500, {"error": str(e)})

        def log_message(self, *_):
            pass

    print(f"head server on http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8011)
    ap.add_argument("--runs", default=os.path.join(HERE, "runs"))
    a = ap.parse_args()
    serve(a.port, a.runs)
