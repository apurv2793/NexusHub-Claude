import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { configureHttpClient, HTTP_CLIENT_CEILING_MS } from '../server/net.ts';
import { modelRegistry } from '../server/modelRegistry.ts';

// Node's fetch dropped any reply whose headers took longer than 5 minutes; Ollama (stream:false) sends headers only
// when the answer is done, so long answers failed at ~301 s under 600 s deadlines (14 Oct). The server now sets the
// HTTP client ceiling itself. This proves the setting governs the built-in fetch, using a short ceiling and a slow stub.
let server: http.Server;
let url = '';
before(async () => {
  server = http.createServer((_req, res) => setTimeout(() => res.end('{"ok":true}'), 1500)); // headers after 1.5 s
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  configureHttpClient(); // back to the server's real ceiling
  server.close();
});

test('http client: the configured ceiling governs fetch (short one cuts a slow reply, longer one lets it through)', async () => {
  configureHttpClient(500);
  await assert.rejects(fetch(url));
  configureHttpClient(5000);
  assert.equal((await (await fetch(url)).json()).ok, true);
});

test('http client: the ceiling is longer than every single-model deadline and debate-turn limit', () => {
  // Model services make one model call per request; workflow services (a whole debate) make many shorter ones.
  const single = Object.values(modelRegistry().services ?? {}).filter((s: any) => s.kind === 'model');
  const longest = Math.max(...single.map((s: any) => (s.deadlineSeconds ?? 0) * 1000), 420_000);
  assert.ok(HTTP_CLIENT_CEILING_MS > longest, `${HTTP_CLIENT_CEILING_MS} <= ${longest}`);
});
