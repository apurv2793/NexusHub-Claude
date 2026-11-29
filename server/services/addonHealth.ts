import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Toolbelt step 2 (design §8.3, owner 29 Nov): the health check. Start the connector once, ask the two standard MCP
// questions (initialize, then tools/list), count its actions, stop it. Hand-written JSON-RPC, no MCP library:
// ponytail: two requests are all a health check needs; take the SDK if step 3 needs more of the protocol.
// The add-on gets an almost empty environment (PATH, HOME and its own key), never NexusHub's, and an empty folder.
export type Result = { ok: true; actions: number } | { ok: false; why: string };
const LIMIT = () => Number(process.env.NEXUSHUB_ADDON_CHECK_MS) || 45_000;
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'nexushub-health-check', version: '1' } } };
const INITED = { jsonrpc: '2.0', method: 'notifications/initialized' };
const LIST = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} };
const secs = () => Math.round(LIMIT() / 1000);
type Msg = { id?: number; result?: { tools?: unknown[] }; error?: { message?: string } };

/** A command connector, over its stdin and stdout. */
export function checkStdio(command: string, args: string[], env: Record<string, string>): Promise<Result> {
  return new Promise((done) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-addon-'));
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: os.homedir(), ...env } });
    let buf = '', err = '', settled = false;
    const finish = (r: Result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      fs.rmSync(cwd, { recursive: true, force: true });
      done(r);
    };
    const timer = setTimeout(() => finish({ ok: false, why: `no answer in ${secs()} s` }), LIMIT());
    const send = (m: object) => { if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify(m)}\n`); };
    child.stdin.on('error', () => undefined);
    child.on('error', (e) => finish({ ok: false, why: `could not start: ${e.message}` }));
    child.on('exit', (code) => finish({ ok: false, why: `stopped before answering (exit ${code})${err.trim() ? `: ${err.trim().split('\n').pop()!.slice(0, 160)}` : ''}` }));
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdout.on('data', (d) => {
      buf += d;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let m: Msg;
        try { m = JSON.parse(line); } catch { continue; } // servers may print other lines
        if (m.id === 1) { if (m.error) return finish({ ok: false, why: `refused to start: ${m.error.message ?? 'no reason'}` }); send(INITED); send(LIST); }
        if (m.id === 2) return finish(m.error ? { ok: false, why: `could not list its actions: ${m.error.message ?? 'no reason'}` } : { ok: true, actions: (m.result?.tools ?? []).length });
      }
    });
    send(INIT);
  });
}

/** A web connector (streamable HTTP): JSON or event-stream answers; the session id from initialize goes on after. */
export async function checkHttp(url: string, key: string | null): Promise<Result> {
  const post = async (body: object, sid: string | null) => {
    const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(LIMIT()), body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(sid ? { 'Mcp-Session-Id': sid } : {}) } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const t = await r.text();
    const json = r.headers.get('content-type')?.includes('event-stream') ? (t.split('\n').filter((l) => l.startsWith('data:')).pop()?.slice(5) ?? '') : t;
    return { m: (json.trim() ? JSON.parse(json) : {}) as Msg, sid: r.headers.get('mcp-session-id') ?? sid };
  };
  try {
    const a = await post(INIT, null);
    if (a.m.error) return { ok: false, why: `refused to start: ${a.m.error.message ?? 'no reason'}` };
    await post(INITED, a.sid).catch(() => undefined); // a notification: no answer expected
    const b = await post(LIST, a.sid);
    return b.m.error ? { ok: false, why: `could not list its actions: ${b.m.error.message ?? 'no reason'}` } : { ok: true, actions: (b.m.result?.tools ?? []).length };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return { ok: false, why: /abort|timeout/i.test(m) ? `no answer in ${secs()} s` : `no answer: ${m}` };
  }
}
