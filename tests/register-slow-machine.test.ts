import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';

// 6 Dec: 419c on a slow link missed the register's wait, so its models vanished from every picker. When a machine
// does not answer, the register keeps its last report.
const srv = testServer(3936);
let up = true;
const box = http.createServer((req, res) => {
  if (!up) { req.socket.destroy(); return; }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(req.url === '/api/tags' ? { models: [{ name: 'gemma4:31b', size: 2e10 }] } : { models: [] }));
});
before(async () => {
  await new Promise<void>((r) => box.listen(0, '127.0.0.1', r));
  await srv.start();
  await call(srv.base, 'PUT', '/api/v1/providers/ollama-419c', { baseUrl: `http://127.0.0.1:${(box.address() as { port: number }).port}` });
  await call(srv.base, 'POST', '/api/v1/providers/ollama-419c/test');
});
after(async () => { await srv.stop(); box.close(); });

const where = async () => (await call(srv.base, 'GET', '/api/v1/model-register')).body.models.find((m: { id: string }) => m.id === 'gemma4:31b')?.where ?? [];

test('a machine that stops answering keeps its last reported models', async () => {
  assert.ok((await where()).some((w: { provider: string }) => w.provider === 'ollama-419c'), 'seen while it answers');
  up = false;
  await call(srv.base, 'POST', '/api/v1/providers/ollama-419c/test'); // the watchdog now sees it offline
  assert.ok((await where()).some((w: { provider: string }) => w.provider === 'ollama-419c'), 'still there when it does not');
});
