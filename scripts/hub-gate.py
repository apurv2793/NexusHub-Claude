#!/usr/bin/env python3
"""Gate for 419c's Manifold to reach this Mac's NexusHub (owner 17 Nov: tunnel, no admin access from 419c).

NexusHub trusts loopback admin calls, and a reverse SSH tunnel delivers 419c's requests as loopback. So the tunnel
points here (127.0.0.1:3201), not at NexusHub: only the service calls below pass, everything else gets 403.
  python3 scripts/hub-gate.py          # serve
  python3 scripts/hub-gate.py check    # self-check of the allow rule
Tunnel (Mac side): ssh -N -R 127.0.0.1:3200:127.0.0.1:3201 419c
"""
import re
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HUB = 'http://127.0.0.1:3200'
SERVICES = {'manifold.strategy_generation', 'manifold.learning'}
PASS_HEADERS = ('content-type', 'x-api-key', 'accept')


def allowed(method, path):
    path = path.split('?')[0]
    if method == 'GET' and path == '/api/v1/system/health':
        return True
    m = re.fullmatch(r'/v1/services/([a-z0-9_.-]+)', path)
    return method == 'POST' and bool(m) and m.group(1) in SERVICES


class Gate(BaseHTTPRequestHandler):
    def _go(self):
        if not allowed(self.command, self.path):
            self._reply(403, b'{"error":"not allowed through the 419c gate"}', 'application/json')
            return
        n = int(self.headers.get('content-length') or 0)
        body = self.rfile.read(n) if n else None
        hdrs = {k: v for k, v in self.headers.items() if k.lower() in PASS_HEADERS}
        req = urllib.request.Request(HUB + self.path, data=body, method=self.command, headers=hdrs)
        try:
            with urllib.request.urlopen(req, timeout=900) as r:
                self._reply(r.status, r.read(), r.headers.get('content-type', 'application/json'))
        except urllib.error.HTTPError as e:
            self._reply(e.code, e.read(), e.headers.get('content-type', 'application/json'))
        except OSError:
            self._reply(502, b'{"error":"NexusHub not reachable on the Mac"}', 'application/json')

    def _reply(self, code, data, ctype):
        self.send_response(code)
        self.send_header('content-type', ctype)
        self.send_header('content-length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _go

    def log_message(self, fmt, *args):  # one line per call, no headers (keys stay out of logs)
        sys.stderr.write(f'{self.log_date_time_string()} {self.command} {self.path.split("?")[0]} {args[1] if len(args) > 1 else ""}\n')


if __name__ == '__main__':
    if sys.argv[1:] == ['check']:
        assert allowed('POST', '/v1/services/manifold.learning')
        assert allowed('POST', '/v1/services/manifold.strategy_generation?x=1')
        assert allowed('GET', '/api/v1/system/health')
        for m, p in [('GET', '/api/v1/services/keys'), ('POST', '/api/v1/services/manifold.learning/keys'),
                     ('DELETE', '/api/v1/services/keys/1'), ('POST', '/v1/services/greyspace.check'),
                     ('POST', '/v1/chat/completions'), ('GET', '/v1/services/manifold.learning'),
                     ('POST', '/v1/services/manifold.learning/../x')]:
            assert not allowed(m, p), (m, p)
        print('gate rule OK')
    else:
        ThreadingHTTPServer(('127.0.0.1', 3201), Gate).serve_forever()
