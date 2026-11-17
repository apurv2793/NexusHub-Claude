#!/usr/bin/env python3
"""NexusHub render agent (E6 / security layer L5) — runs on 419c as the locked-down user `nxrender`.

NexusHub (on the Mac, over the tailnet, with a bearer token) asks it to open a content window, render API graphs in
ComfyUI one at a time, and close the window. NexusHub itself unloads/reloads the Ollama models; this agent never talks
to Ollama (and the nftables rule would stop it). Stdlib only, so nothing new is installed for it.

Each window: no Manifold marker present → no other job holds /var/tmp/nexushub-gpu-window → L2 quick inventory check
(size + mtime vs the owner-approved baseline; any added/changed/removed file refuses) → start ComfyUI with the L1
offline env + flags, its writable dirs under /var/lib/nexushub-render → 8 GB MemAvailable guard while open → on close,
stop ComfyUI, drop the marker, and write the L4 network report (blocked attempts from the root-written drop log + inventory diff).

Endpoints (JSON; every one needs `Authorization: Bearer <token>`):
  GET  /health                       window, MemAvailable, markers
  POST /window/open  {windowId, install: k6|h3}
  PUT  /input/<name>                 raw bytes → ComfyUI input dir (reference images)
  POST /render       {graph, timeoutSeconds?}  → 202 {renderId}
  GET  /render/<id>                  status, files, renderSeconds, minMemAvailableMB
  GET  /files/<renderId>/<name>      the output file
  POST /window/close                 → network report
  POST /inventory/full               full sha256 re-check (weekly) → GET /inventory/full for the result
Owner, as root:  python3 agent.py --write-baseline /etc/nexushub   (approves the current files as the baseline)
"""
import hashlib
import hmac
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

E = os.environ.get
LISTEN, PORT = E('NXR_LISTEN', '127.0.0.1'), int(E('NXR_PORT', '8190'))
TOKEN_FILE = Path(E('NXR_TOKEN_FILE', '/etc/nexushub/render-agent.token'))
ETC = Path(E('NXR_ETC', '/etc/nexushub'))
STATE = Path(E('NXR_STATE', '/var/lib/nexushub-render'))
MARKER = Path(E('NXR_MARKER', '/var/tmp/nexushub-gpu-window'))
DROPS_LOG = Path(E('NXR_DROPS_LOG', '/var/log/nexushub-render/drops.log'))  # root-written: only the fence's lines
# Owner 17 Nov: windows are allowed while Manifold leads on 419c (the leading flag no longer blocks); only a Manifold GPU job
# does. Memory floor raised from 8 GB to 24 GB to keep Manifold's leader safe during a window (5-condition rule).
MANIFOLD_MARKERS = [Path(p) for p in E('NXR_MANIFOLD_MARKERS', '/var/tmp/manifold-gpu-job').split(':')]
MEM_FLOOR_MB = int(E('NXR_MEM_FLOOR_MB', '24000'))
ROOTS = {'k6': E('NXR_ROOT_K6', '/home/admin/ai-video-k6/ComfyUI'), 'h3': E('NXR_ROOT_H3', '/home/admin/ai-video/ComfyUI')}
PORTS = {'k6': 8189, 'h3': 8188}
# ComfyUI 0.33 (H3 install) has no --offline / --disable-partner-nodes; --disable-api-nodes is its equivalent.
FLAGS = {'k6': ['--offline', '--disable-partner-nodes'], 'h3': ['--disable-api-nodes']}
OFFLINE_ENV = {'HF_HUB_OFFLINE': '1', 'HF_HUB_DISABLE_TELEMETRY': '1', 'DO_NOT_TRACK': '1', 'HF_HUB_DISABLE_IMPLICIT_TOKEN': '1'}
DENY_NODES = {'GemmaAPITextEncode'}  # L6: posts prompts to api.ltx.video and unpickles the reply
SKIP_ANYWHERE = {'__pycache__', '.git'}
SKIP_AT_ROOT = {'output', 'input', 'temp', 'user'}  # ComfyUI's runtime dirs (ours live under STATE instead)
SAFE_NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$')
UPLOAD_MAX = 60 * 1024 * 1024

# ------------------------------------------------------------------ pure helpers (tested in test_agent.py)

def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def mem_available_mb(meminfo_text):
    m = re.search(r'^MemAvailable:\s+(\d+) kB', meminfo_text, re.M)
    return int(m.group(1)) // 1024 if m else None


def parse_drops(kernel_log):
    """Kernel log lines from the nftables drop rule → total and per-destination counts."""
    dests = Counter()
    for line in kernel_log.splitlines():
        if 'nexushub-render-drop' not in line:
            continue
        dst = re.search(r'\bDST=(\S+)', line)
        port = re.search(r'\bDPT=(\d+)', line)
        proto = re.search(r'\bPROTO=(\S+)', line)
        dests[(dst.group(1) if dst else '?', int(port.group(1)) if port else None, proto.group(1) if proto else '?')] += 1
    return {'blockedAttempts': sum(dests.values()),
            'destinations': [{'dst': d, 'port': p, 'proto': pr, 'count': c} for (d, p, pr), c in dests.most_common()]}


def drops_since(log_text, since_iso):
    """Lines of the root-written drop log (journalctl -o short-iso) stamped at or after the window opened."""
    since = datetime.fromisoformat(since_iso)
    keep = []
    for line in log_text.splitlines():
        try:
            if datetime.fromisoformat(line.split(' ', 1)[0]) >= since:
                keep.append(line)
        except ValueError:
            continue
    return '\n'.join(keep)


def scan(roots):
    """Every file the render stack could load: path → (size, mtime_ns). Runtime dirs and bytecode caches skipped."""
    out = {}
    for root in roots:
        root = os.path.abspath(root)
        for d, dirs, files in os.walk(root):
            dirs[:] = [x for x in dirs if x not in SKIP_ANYWHERE and not (d == root and x in SKIP_AT_ROOT)]
            for f in files:
                p = os.path.join(d, f)
                try:
                    st = os.lstat(p)
                except OSError:
                    continue
                out[p] = (st.st_size, st.st_mtime_ns)
    return out


def diff(base, now):
    added = sorted(set(now) - set(base))
    removed = sorted(set(base) - set(now))
    changed = sorted(p for p in set(base) & set(now) if tuple(base[p]) != tuple(now[p]))
    return {'added': added, 'changed': changed, 'removed': removed, 'clean': not (added or changed or removed)}


def read_quick(path):
    base = {}
    for line in Path(path).read_text().splitlines():
        size, mtime, p = line.split('\t', 2)
        base[p] = (int(size), int(mtime))
    return base


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(8 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def hash_all(paths):
    with ThreadPoolExecutor(6) as ex:
        return dict(zip(paths, ex.map(sha256_file, paths)))


def output_files(history_entry):
    """Files ComfyUI saved for one prompt (any node output list whose items have filename + type 'output')."""
    files = []
    for node_out in (history_entry.get('outputs') or {}).values():
        for items in node_out.values():
            if isinstance(items, list):
                for it in items:
                    if isinstance(it, dict) and it.get('filename') and it.get('type') == 'output':
                        files.append({'name': it['filename'], 'subfolder': it.get('subfolder', '')})
    return files


def denied_nodes(graph):
    return sorted({n.get('class_type') for n in graph.values() if isinstance(n, dict) and n.get('class_type') in DENY_NODES})

# ------------------------------------------------------------------ window state

LOCK = threading.Lock()
WIN = None        # the open window (dict) or None
RENDERS = {}      # renderId → record
FULL_CHECK = {'state': 'idle'}


def meminfo_mb():
    try:
        return mem_available_mb(Path('/proc/meminfo').read_text())
    except OSError:
        return None


def comfy(install, path, body=None, timeout=10):
    req = urllib.request.Request(f'http://127.0.0.1:{PORTS[install]}{path}', data=None if body is None else json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'}, method='GET' if body is None else 'POST')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    return json.loads(raw) if raw else {}


def dirs_for(install):
    d = {k: STATE / k / install for k in ('output', 'input', 'temp', 'user')}
    for p in d.values():
        p.mkdir(parents=True, exist_ok=True)
    return d


def launch(install):
    root, d = ROOTS[install], dirs_for(install)
    cmd = [f'{root}/.venv/bin/python', 'main.py', '--listen', '127.0.0.1', '--port', str(PORTS[install]), '--disable-auto-launch',
           *FLAGS[install], '--output-directory', str(d['output']), '--input-directory', str(d['input']),
           '--temp-directory', str(d['temp']), '--user-directory', str(d['user']),
           '--database-url', f'sqlite:///{STATE}/comfyui-{install}.db']
    env = {'PATH': f'{root}/.venv/bin:/usr/bin:/bin', 'HOME': str(STATE), 'HF_HOME': str(STATE / 'hf'), 'LANG': 'C.UTF-8', **OFFLINE_ENV}
    log = open(STATE / f'comfyui-{install}.log', 'ab')
    return subprocess.Popen(cmd, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)


def proc_evidence(pid):
    """T5: what the running ComfyUI really got (read from /proc, not from what we meant to pass)."""
    try:
        cmdline = Path(f'/proc/{pid}/cmdline').read_bytes().split(b'\0')
        env = dict(x.split('=', 1) for x in Path(f'/proc/{pid}/environ').read_bytes().decode().split('\0') if '=' in x)
    except OSError:
        return None
    return {'cmdline': [c.decode() for c in cmdline if c], 'offlineEnv': {k: env.get(k) for k in OFFLINE_ENV}}


def stop_proc(proc):
    if proc and proc.poll() is None:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(30)
        except (ProcessLookupError, subprocess.TimeoutExpired):
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass


def network_report(since_iso):
    # ponytail: reads the live file only; a weekly logrotate during a window loses earlier lines — fine at window length
    try:
        text = DROPS_LOG.read_text()
    except OSError as e:
        return {'blockedAttempts': None, 'destinations': [], 'error': f'drop log unreadable: {e}'}
    return parse_drops(drops_since(text, since_iso))


def quick_check():
    q = ETC / 'inventory-quick.tsv'
    if not q.exists():
        return {'clean': False, 'added': [], 'changed': [], 'removed': [], 'error': 'no approved baseline (owner runs --write-baseline)'}
    return diff(read_quick(q), scan(ROOTS.values()))


def monitor():
    """While a window is open: track min MemAvailable; below 8 GB → interrupt the running render (it fails honestly)."""
    while True:
        time.sleep(2)
        with LOCK:
            w = WIN
            if w is None:
                return
            mem = meminfo_mb()
            if mem is not None:
                w['minMemAvailableMB'] = min(w['minMemAvailableMB'] or mem, mem)
                for r in RENDERS.values():
                    if r['status'] == 'running':
                        r['minMemAvailableMB'] = min(r['minMemAvailableMB'] or mem, mem)
            if w['proc'].poll() is not None:
                fail_running(f'ComfyUI exited (code {w["proc"].returncode})')
            elif mem is not None and mem < MEM_FLOOR_MB and not w['guardTripped']:
                w['guardTripped'] = True
                try:
                    comfy(w['install'], '/interrupt', {})
                except OSError:
                    pass
                fail_running(f'memory guard: MemAvailable {mem} MB < {MEM_FLOOR_MB} MB')


def fail_running(msg):
    for r in RENDERS.values():
        if r['status'] in ('queued', 'running'):
            r.update(status='failed', error=msg, finishedAt=now_iso())


def run_render(rid, timeout):
    r = RENDERS[rid]
    w = WIN
    try:
        pid = comfy(w['install'], '/prompt', {'prompt': r['graph'], 'client_id': 'nexushub'})['prompt_id']
    except Exception as e:  # noqa: BLE001 — ComfyUI's validation errors come back as HTTP 400
        r.update(status='failed', error=f'ComfyUI refused the graph: {e}', finishedAt=now_iso())
        return
    start = time.monotonic()
    r.update(status='running', startedAt=now_iso(), promptId=pid)
    while r['status'] == 'running':
        if time.monotonic() - start > timeout:
            try:
                comfy(w['install'], '/interrupt', {})
            except OSError:
                pass
            r.update(status='failed', error=f'timed out after {timeout} s', finishedAt=now_iso())
            return
        try:
            h = comfy(w['install'], f'/history/{pid}').get(pid)
        except OSError:
            h = None
        if h and (h.get('status') or {}).get('completed') is not None:
            st = h['status']
            if st.get('status_str') != 'success':
                r.update(status='failed', error='ComfyUI reported an error', comfyMessages=st.get('messages', [])[-3:], finishedAt=now_iso())
                return
            out_dir = STATE / 'output' / w['install']
            files = []
            for f in output_files(h):
                p = out_dir / f['subfolder'] / f['name']
                if p.is_file():
                    files.append({**f, 'bytes': p.stat().st_size, 'sha256': sha256_file(p), 'path': str(p)})
            r.update(status='done', files=files, renderSeconds=round(time.monotonic() - start, 1), finishedAt=now_iso())
            return
        time.sleep(2)


def open_window(body):
    global WIN
    with LOCK:
        if WIN:
            return 409, {'error': f'window {WIN["windowId"]} is already open'}
        held = [str(m) for m in MANIFOLD_MARKERS if m.exists()]
        if held:
            return 409, {'error': 'Manifold holds the GPU', 'markers': held}
        install = body.get('install')
        if install not in ROOTS:
            return 400, {'error': f'install must be one of {sorted(ROOTS)}'}
        inv = quick_check()
        if not inv['clean']:
            return 409, {'error': 'inventory differs from the approved baseline — the owner must review and re-approve', 'inventory': {k: v[:50] if isinstance(v, list) else v for k, v in inv.items()}}
        try:
            fd = os.open(MARKER, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o644)
        except FileExistsError:
            return 409, {'error': f'{MARKER} is held by another job'}
        window_id = str(body.get('windowId') or uuid.uuid4())
        proc = launch(install)
        os.write(fd, json.dumps({'owner': 'nexushub-render-agent', 'windowId': window_id, 'comfyPid': proc.pid}).encode())
        os.close(fd)
        WIN = {'windowId': window_id, 'install': install, 'proc': proc, 'openedAt': now_iso(), 'minMemAvailableMB': meminfo_mb(), 'guardTripped': False}
    t0 = time.monotonic()
    while time.monotonic() - t0 < 300:
        if proc.poll() is not None:
            report = close_window()
            return 500, {'error': f'ComfyUI exited while starting (code {proc.returncode}); see {STATE}/comfyui-{install}.log', 'report': report}
        try:
            comfy(install, '/system_stats', timeout=3)
            break
        except OSError:
            time.sleep(2)
    else:
        close_window()
        return 500, {'error': 'ComfyUI did not come up within 300 s'}
    threading.Thread(target=monitor, daemon=True).start()
    return 200, {'windowId': window_id, 'install': install, 'openedAt': WIN['openedAt'], 'modelLoadNote': 'models load on first render',
                 'startupSeconds': round(time.monotonic() - t0, 1), 'launch': proc_evidence(proc.pid)}


def close_window():
    global WIN
    with LOCK:
        w, WIN = WIN, None
    if not w:
        return {'error': 'no window open'}
    fail_running('window closed')
    stop_proc(w['proc'])
    try:
        if json.loads(MARKER.read_text()).get('owner') == 'nexushub-render-agent':
            MARKER.unlink()
    except (OSError, ValueError):
        pass
    report = {'windowId': w['windowId'], 'install': w['install'], 'openedAt': w['openedAt'], 'closedAt': now_iso(),
              'minMemAvailableMB': w['minMemAvailableMB'], 'memoryGuardTripped': w['guardTripped'],
              'network': {**network_report(w['openedAt']), 'inventory': quick_check()}}
    (STATE / 'windows').mkdir(exist_ok=True)
    (STATE / 'windows' / f'{w["windowId"]}.json').write_text(json.dumps(report, indent=1))
    return report


def recover():
    """Agent restarted with our marker still up (crash, kill): stop the orphaned ComfyUI and release the GPU (T11)."""
    try:
        m = json.loads(MARKER.read_text())
    except (OSError, ValueError):
        return
    if m.get('owner') != 'nexushub-render-agent':
        return
    pid = m.get('comfyPid')
    if pid and Path(f'/proc/{pid}').exists() and Path(f'/proc/{pid}').stat().st_uid == os.getuid():
        try:
            os.killpg(pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    MARKER.unlink(missing_ok=True)
    (STATE / 'windows').mkdir(parents=True, exist_ok=True)
    (STATE / 'windows' / f'{m.get("windowId", "unknown")}.json').write_text(json.dumps({**m, 'recoveredAt': now_iso(), 'note': 'agent restarted mid-window; ComfyUI stopped, marker removed'}))


def full_check():
    FULL_CHECK.update(state='running', startedAt=now_iso())
    base = {}
    for line in (ETC / 'inventory-baseline.sha256').read_text().splitlines():
        sha, p = line.split('  ', 1)
        base[p] = sha
    now = scan(ROOTS.values())
    hashes = hash_all(sorted(now))
    FULL_CHECK.update(state='done', finishedAt=now_iso(), added=sorted(set(now) - set(base))[:50], removed=sorted(set(base) - set(now))[:50],
                      changed=sorted(p for p in set(base) & set(now) if base[p] != hashes[p])[:50])
    FULL_CHECK['clean'] = not (FULL_CHECK['added'] or FULL_CHECK['removed'] or FULL_CHECK['changed'])

# ------------------------------------------------------------------ HTTP


class Handler(BaseHTTPRequestHandler):
    server_version = 'nexushub-render-agent'

    def _send(self, code, body, ctype='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _authed(self):
        got = (self.headers.get('Authorization') or '').removeprefix('Bearer ').encode()
        ok = hmac.compare_digest(hashlib.sha256(got).digest(), hashlib.sha256(self.server.token).digest())
        if not ok:
            self._send(401, {'error': 'unauthorised'})
        return ok

    def _body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > UPLOAD_MAX:
            raise ValueError('body too large')
        return self.rfile.read(n)

    def do_GET(self):
        if not self._authed():
            return
        p = self.path.split('?')[0].strip('/').split('/')
        if p == ['health']:
            w = WIN
            return self._send(200, {'ok': True, 'memAvailableMB': meminfo_mb(), 'window': w and {k: w[k] for k in ('windowId', 'install', 'openedAt', 'minMemAvailableMB', 'guardTripped')},
                                    'markers': {str(m): m.exists() for m in [*MANIFOLD_MARKERS, MARKER]}})
        if len(p) == 2 and p[0] == 'render' and p[1] in RENDERS:
            return self._send(200, {k: v for k, v in RENDERS[p[1]].items() if k != 'graph'})
        if len(p) == 3 and p[0] == 'files' and p[1] in RENDERS:
            f = next((f for f in RENDERS[p[1]].get('files', []) if f['name'] == p[2]), None)
            if f:
                return self._send(200, Path(f['path']).read_bytes(), 'application/octet-stream')
        if p == ['inventory', 'full']:
            return self._send(200, FULL_CHECK)
        self._send(404, {'error': 'not found'})

    def do_PUT(self):
        if not self._authed():
            return
        p = self.path.strip('/').split('/')
        if len(p) != 2 or p[0] != 'input' or not SAFE_NAME.match(p[1]):
            return self._send(400, {'error': 'PUT /input/<simple file name>'})
        w = WIN
        if not w:
            return self._send(409, {'error': 'no window open'})
        (STATE / 'input' / w['install'] / p[1]).write_bytes(self._body())
        self._send(200, {'name': p[1]})

    def do_POST(self):
        if not self._authed():
            return
        try:
            body = json.loads(self._body() or b'{}')
        except ValueError as e:
            return self._send(400, {'error': str(e)})
        path = self.path.split('?')[0].rstrip('/')
        if path == '/window/open':
            return self._send(*open_window(body))
        if path == '/window/close':
            return self._send(200, close_window())
        if path == '/render':
            graph = body.get('graph')
            if not WIN:
                return self._send(409, {'error': 'no window open'})
            if not isinstance(graph, dict) or not graph:
                return self._send(400, {'error': 'graph (ComfyUI API format) required'})
            if denied_nodes(graph):
                return self._send(400, {'error': f'graph uses blocked nodes: {denied_nodes(graph)}'})
            if any(r['status'] in ('queued', 'running') for r in RENDERS.values()):
                return self._send(409, {'error': 'one render at a time'})
            rid = uuid.uuid4().hex
            RENDERS[rid] = {'renderId': rid, 'windowId': WIN['windowId'], 'status': 'queued', 'graph': graph, 'createdAt': now_iso(), 'minMemAvailableMB': None}
            threading.Thread(target=run_render, args=(rid, int(body.get('timeoutSeconds') or 3600)), daemon=True).start()
            return self._send(202, {'renderId': rid})
        if path == '/inventory/full':
            if FULL_CHECK.get('state') != 'running':
                threading.Thread(target=full_check, daemon=True).start()
            return self._send(202, {'state': 'running'})
        self._send(404, {'error': 'not found'})

    def log_message(self, fmt, *args):  # path + status only; never headers (token)
        sys.stderr.write(f'{now_iso()} {self.command} {self.path.split("?")[0]} {args[1] if len(args) > 1 else ""}\n')


def write_baseline(out_dir):
    """Owner (root): approve the files as they are now — quick manifest (size, mtime) + full sha256."""
    files = scan(ROOTS.values())
    paths = sorted(files)
    out = Path(out_dir)
    (out / 'inventory-quick.tsv').write_text(''.join(f'{files[p][0]}\t{files[p][1]}\t{p}\n' for p in paths))
    hashes = hash_all(paths)
    (out / 'inventory-baseline.sha256').write_text(''.join(f'{hashes[p]}  {p}\n' for p in paths))
    (out / 'inventory-approved-at').write_text(now_iso() + '\n')
    print(f'baseline approved: {len(paths)} files → {out}')


def main():
    if sys.argv[1:2] == ['--write-baseline']:
        return write_baseline(sys.argv[2])
    STATE.mkdir(parents=True, exist_ok=True)
    recover()
    srv = ThreadingHTTPServer((LISTEN, PORT), Handler)
    srv.token = TOKEN_FILE.read_text().strip().encode()
    print(f'{now_iso()} render agent on {LISTEN}:{PORT}', file=sys.stderr)
    srv.serve_forever()


if __name__ == '__main__':
    main()
