#!/usr/bin/env python3
"""Offline check of the render agent: pure helpers + a full open → render → close round trip against a stand-in
ComfyUI (a tiny HTTP server playing main.py), plus auth, the inventory refusal and the Manifold-marker refusal.
Run: python3 scripts/419c/render/test_agent.py"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import textwrap
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import agent  # noqa: E402

# ---------------------------------------------------------------- pure helpers
if 'NXR_MANIFOLD_MARKERS' not in os.environ and 'NXR_MEM_FLOOR_MB' not in os.environ:  # owner 17 Nov defaults
    assert [str(m) for m in agent.MANIFOLD_MARKERS] == ['/var/tmp/manifold-gpu-job'], 'leading flag must not block windows'
    assert agent.MEM_FLOOR_MB == 24000, 'memory guard floor is 24 GB'
assert agent.mem_available_mb('MemTotal: 1 kB\nMemAvailable:   9437184 kB\n') == 9216
assert agent.mem_available_mb('nothing') is None
log = ('nexushub-render-drop: IN= OUT=enP7s7 SRC=192.168.1.176 DST=18.239.50.1 LEN=60 PROTO=TCP SPT=40000 DPT=443\n'
       'nexushub-render-drop: IN= OUT=enP7s7 SRC=192.168.1.176 DST=18.239.50.1 LEN=60 PROTO=TCP SPT=40002 DPT=443\n'
       'nexushub-render-drop: IN= OUT=enP7s7 SRC=192.168.1.176 DST=192.168.1.1 LEN=60 PROTO=UDP SPT=5353 DPT=53\n'
       'unrelated kernel line DST=1.1.1.1\n')
r = agent.parse_drops(log)
assert r['blockedAttempts'] == 3 and r['destinations'][0] == {'dst': '18.239.50.1', 'port': 443, 'proto': 'TCP', 'count': 2}, r
assert agent.parse_drops('')['blockedAttempts'] == 0
old_new = ('2026-10-26T09:59:59+0400 edgexpert-419c kernel: nexushub-render-drop: DST=1.1.1.1 PROTO=UDP DPT=53\n'
           '2026-10-26T10:00:05+0400 edgexpert-419c kernel: nexushub-render-drop: DST=9.9.9.9 PROTO=TCP DPT=443\n'
           'garbage line\n')
assert agent.parse_drops(agent.drops_since(old_new, '2026-10-26T06:00:00+00:00'))['blockedAttempts'] == 1, 'only lines since the window opened'
assert agent.diff({'a': (1, 1), 'b': (2, 2)}, {'a': (1, 1), 'b': (2, 3), 'c': (1, 1)}) == {'added': ['c'], 'changed': ['b'], 'removed': [], 'clean': False}
assert agent.diff({'a': (1, 1)}, {'a': (1, 1)})['clean']
h = {'outputs': {'9': {'images': [{'filename': 'k_00001_.mp4', 'subfolder': '', 'type': 'output'}, {'filename': 'p.png', 'type': 'temp'}]}, '3': {'text': ['x']}}}
assert agent.output_files(h) == [{'name': 'k_00001_.mp4', 'subfolder': ''}]
assert agent.denied_nodes({'1': {'class_type': 'GemmaAPITextEncode'}, '2': {'class_type': 'VAEDecode'}}) == ['GemmaAPITextEncode']
assert agent.SAFE_NAME.match('ref_01.png') and not agent.SAFE_NAME.match('../etc/passwd') and not agent.SAFE_NAME.match('.hidden')

# ---------------------------------------------------------------- round trip with a stand-in ComfyUI
FAKE_MAIN = textwrap.dedent('''
    import json, sys, os, threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    a = sys.argv; port = int(a[a.index('--port') + 1]); out = a[a.index('--output-directory') + 1]
    assert '--listen' in a and a[a.index('--listen') + 1] == '127.0.0.1'
    assert os.environ.get('HF_HUB_OFFLINE') == '1', 'offline env missing'
    hist = {}
    class H(BaseHTTPRequestHandler):
        def log_message(self, *x): pass
        def j(self, code, b):
            d = json.dumps(b).encode(); self.send_response(code); self.send_header('Content-Length', str(len(d))); self.end_headers(); self.wfile.write(d)
        def do_GET(self):
            if self.path == '/system_stats': return self.j(200, {'ok': True})
            pid = self.path.rsplit('/', 1)[-1]
            return self.j(200, {pid: hist[pid]} if pid in hist else {})
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
            if self.path == '/interrupt': return self.j(200, {})
            pid = 'p1'
            fail = any(n.get('class_type') == 'Boom' for n in body['prompt'].values())
            open(os.path.join(out, 'clip_00001_.mp4'), 'wb').write(b'FAKE')
            hist[pid] = {'status': {'completed': not fail, 'status_str': 'error' if fail else 'success', 'messages': []},
                         'outputs': {} if fail else {'9': {'images': [{'filename': 'clip_00001_.mp4', 'subfolder': '', 'type': 'output'}]}}}
            return self.j(200, {'prompt_id': pid})
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
''')


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


with tempfile.TemporaryDirectory() as tmp:
    t = Path(tmp)
    root = t / 'ComfyUI'
    (root / '.venv' / 'bin').mkdir(parents=True)
    os.symlink(sys.executable, root / '.venv' / 'bin' / 'python')
    (root / 'main.py').write_text(FAKE_MAIN)
    (root / 'models').mkdir()
    (root / 'models' / 'm.safetensors').write_bytes(b'weights')
    (root / 'output').mkdir()
    (root / 'output' / 'ignored.mp4').write_bytes(b'x')  # runtime dir: not part of the inventory
    etc, state = t / 'etc', t / 'state'
    etc.mkdir()
    (etc / 'token').write_text('s3cret-token\n')
    gpu_job = t / 'manifold-gpu-job'
    port, comfy_port = free_port(), free_port()
    drops = t / 'drops.log'
    drops.write_text('2020-01-01T00:00:00+0000 h kernel: nexushub-render-drop: DST=8.8.8.8 PROTO=UDP DPT=53\n')  # before the window: not counted
    env = {**os.environ, 'NXR_DROPS_LOG': str(drops), 'NXR_PORT': str(port), 'NXR_TOKEN_FILE': str(etc / 'token'), 'NXR_ETC': str(etc), 'NXR_STATE': str(state),
           'NXR_MARKER': str(t / 'gpu-window'), 'NXR_MANIFOLD_MARKERS': str(gpu_job),
           'NXR_ROOT_K6': str(root), 'NXR_ROOT_H3': str(root)}
    subprocess.run([sys.executable, str(HERE / 'agent.py'), '--write-baseline', str(etc)], env=env, check=True, capture_output=True)
    assert 'ignored.mp4' not in (etc / 'inventory-quick.tsv').read_text()
    # point the k6 install at the stand-in's port
    patch = f"import agent,sys; agent.PORTS['k6']={comfy_port}; sys.argv=['agent.py']; agent.main()"
    srv = subprocess.Popen([sys.executable, '-c', patch], env=env, cwd=str(HERE), stderr=subprocess.PIPE)
    base = f'http://127.0.0.1:{port}'

    def call(method, path, body=None, token='s3cret-token'):
        data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        req = urllib.request.Request(base + path, data=data, method=method, headers={'Authorization': f'Bearer {token}'} if token else {})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
                return resp.status, (json.loads(raw) if raw[:1] in (b'{', b'[') else raw)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b'{}')

    try:
        for _ in range(100):
            try:
                if call('GET', '/health')[0] == 200:
                    break
            except OSError:
                time.sleep(0.1)
        assert call('GET', '/health', token=None)[0] == 401, 'no token → 401'
        assert call('GET', '/health', token='wrong')[0] == 401, 'wrong token → 401'
        # Manifold GPU-job marker → refused
        gpu_job.write_text('x')
        code, b = call('POST', '/window/open', {'install': 'k6'})
        assert code == 409 and 'Manifold' in b['error'], b
        gpu_job.unlink()
        # a file added after approval → refused, file named (T6)
        (root / 'models' / 'dummy.bin').write_bytes(b'?')
        code, b = call('POST', '/window/open', {'install': 'k6'})
        assert code == 409 and any('dummy.bin' in p for p in b['inventory']['added']), b
        (root / 'models' / 'dummy.bin').unlink()
        # open → render → file → close
        code, b = call('POST', '/window/open', {'install': 'k6', 'windowId': 'w1'})
        assert code == 200 and b['windowId'] == 'w1', b
        assert (t / 'gpu-window').exists(), 'marker up while open'
        assert call('POST', '/window/open', {'install': 'k6'})[0] == 409, 'one window at a time'
        assert call('POST', '/render', {'graph': {'1': {'class_type': 'GemmaAPITextEncode'}}})[0] == 400, 'L6 blocked node'
        assert call('PUT', '/input/ref.png', b'PNG')[0] == 200 and (state / 'input' / 'k6' / 'ref.png').read_bytes() == b'PNG'
        code, b = call('POST', '/render', {'graph': {'1': {'class_type': 'SaveVideo'}}})
        assert code == 202, b
        rid = b['renderId']
        for _ in range(50):
            code, r = call('GET', f'/render/{rid}')
            if r['status'] in ('done', 'failed'):
                break
            time.sleep(0.2)
        assert r['status'] == 'done' and r['files'][0]['name'] == 'clip_00001_.mp4' and r['renderSeconds'] is not None, r
        assert call('GET', f'/files/{rid}/clip_00001_.mp4')[1] == b'FAKE'
        assert call('GET', f'/files/{rid}/..%2Fsecret')[0] == 404
        from datetime import datetime, timezone  # a blocked attempt during the window must be counted (T9)
        with drops.open('a') as f:
            f.write(datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S+0000') + ' h kernel: nexushub-render-drop: DST=18.239.50.1 PROTO=TCP DPT=443\n')
        code, rep = call('POST', '/window/close')
        assert code == 200 and rep['windowId'] == 'w1' and rep['network']['blockedAttempts'] == 1 and rep['network']['destinations'][0]['dst'] == '18.239.50.1' and rep['network']['inventory']['clean'], rep
        assert not (t / 'gpu-window').exists(), 'marker removed on close'
        assert (state / 'windows' / 'w1.json').exists(), 'report kept'
        assert call('POST', '/render', {'graph': {'1': {}}})[0] == 409, 'no render without a window'
    finally:
        srv.terminate()
        srv.wait(10)
print('render agent: all checks passed')
