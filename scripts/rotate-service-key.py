#!/usr/bin/env python3
"""
Rotate a service caller key without downtime (owner 2026-10-12, after the strategy key leaked on 2026-10-09).

  python3 scripts/rotate-service-key.py manifold.strategy_generation manifold

1. Issues a new key for <service>/<caller> on the running NexusHub (localhost:3200).
2. Writes it to data/service-keys/<service>.key (owner-only, atomic swap). Callers that re-read the file per
   call (Manifold does) switch over with no restart.
3. Proves the new key is accepted (an empty call: a valid key gets "prompt required", a bad one 401).
4. Only then revokes the older keys of that service and caller.
The key is never printed.
"""
import json, os, sys, urllib.error, urllib.request

BASE = os.environ.get("NEXUSHUB_URL", "http://localhost:3200")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY_DIR = os.environ.get("NEXUSHUB_KEY_DIR", os.path.join(ROOT, "data", "service-keys"))


def call(method, path, body=None, key=None):
    admin = os.environ.get("NEXUSHUB_ADMIN_TOKEN")  # unset on this Mac: the server trusts loopback admin calls
    headers = {"Content-Type": "application/json", **({"x-api-key": key} if key else {"Authorization": f"Bearer {admin}"} if admin else {})}
    req = urllib.request.Request(BASE + path, method=method, headers=headers, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, None


def main(service, caller):
    status, listing = call("GET", "/api/v1/services/keys")
    if status != 200 or not listing:  # NH-8: a refused call used to crash here with a TypeError
        sys.exit(f"could not list keys (HTTP {status}): run on the NexusHub Mac or set NEXUSHUB_ADMIN_TOKEN; nothing changed")
    old = [k["id"] for k in listing["keys"] if k["service"] == service and k["caller"] == caller]
    status, made = call("POST", f"/api/v1/services/{service}/keys", {"caller": caller})
    if status != 201:
        sys.exit(f"could not issue a key (HTTP {status}); nothing changed")
    path = os.path.join(KEY_DIR, f"{service}.key")
    fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.write(fd, (made["apiKey"] + "\n").encode())
    os.close(fd)
    os.replace(path + ".new", path)
    with open(path) as f:
        status, _ = call("POST", f"/v1/services/{service}", {"input": {}}, key=f.read().strip())
    if status != 400:
        sys.exit(f"new key {made['key']['id']} written but not accepted (HTTP {status}); old keys kept: {old}")
    for kid in old:
        call("DELETE", f"/api/v1/services/keys/{kid}")
    print(f"rotated: new key {made['key']['id']} is in {path} and works; revoked {len(old)} old key(s): {', '.join(old) or 'none'}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
