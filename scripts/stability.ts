// Stability run (owner, 23 Nov: "test for the other formats and ai providers for stability").
// Drives every run type (single, duel, debate, ask all, recipe) through every AI that can answer right now, the
// same way the Workspace screen does: the screen's own prompt builder, local models through /api/v1/models/try,
// Claude / Gemini / Kimi through /api/v1/cli/runs. Only models already loaded are used (nothing is loaded onto a
// machine). Qwen Code is left out: only the owner may drive it. Counts are measured; nothing is estimated.
//   npx tsx scripts/stability.ts [base=http://127.0.0.1:3400] [repeats=2]
import fs from 'node:fs';
// The screen's own prompt builder, loaded at run time (the web code uses the web tsconfig's "@/" paths).
const SHARED = '../web/src/studio2/pages/ws/shared.ts';
const { promptFor } = (await import(SHARED)) as { promptFor: (c: Chat, n: number, i: number, p: null) => string };
type Mode = 'single' | 'duel' | 'debate' | 'all' | 'recipe';
type Slot = { role: string; key: string; label: string; kind: 'cloud' | 'local'; model?: string };
type Answer = Slot & { round: number; state: string };
type Chat = { id: string; mode: Mode; slots: Slot[]; judge: Slot | null; entries: Array<{ q: string; answers: Answer[] }> };

const BASE = process.argv[2] || 'http://127.0.0.1:3400';
const REPEATS = Number(process.argv[3] || 2);
const TOKEN = process.env.NEXUSHUB_ADMIN_TOKEN || '';
async function api<T = any>(method: string, p: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status}: ${j.error ?? ''}`);
  return j as T;
}
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
type AI = { key: string; label: string; kind: 'cloud' | 'local'; model?: string };

async function pool(): Promise<AI[]> {
  const tools = (await api('GET', '/api/v1/cli/tools')).tools as Array<{ tool: string; installed: boolean; models: string[] }>;
  const cloud = tools.filter((t) => t.installed && t.models.length).map((t): AI => ({ key: `cloud:${t.tool}`, label: t.tool, kind: 'cloud', model: t.models[0] }));
  const fleet = (await api('GET', '/api/v1/fleet/load')).machines as Array<{ providerId: string; online: boolean; loaded: Array<{ model: string }> | null }>;
  const local = fleet.filter((m) => m.online).flatMap((m) => (m.loaded ?? []).filter((x) => !/koinon|30b-a3b/i.test(x.model)).map((x): AI => ({ key: `local:${m.providerId}/${x.model}`, label: x.model, kind: 'local' })));
  return [...cloud, ...local];
}

type Row = { mode: Mode; ai: string; role: string; round: number; ok: boolean; ms: number | null; error: string | null };
const rows: Row[] = [];
const slot = (a: AI, role: string): Slot => ({ role, key: a.key, label: a.label, kind: a.kind, ...(a.model ? { model: a.model } : {}) });

async function answerOne(c: Chat, i: number): Promise<Chat> {
  const a = c.entries[0].answers[i], t0 = Date.now();
  const prompt = promptFor(c, 0, i, null);
  const put = (b: object) => api<{ chat: Chat }>('PUT', `/api/v1/workspace/chats/${c.id}/entries/0/answers/${i}`, b).then((r) => r.chat);
  try {
    if (a.kind === 'local') {
      const [provider, ...rest] = a.key.slice('local:'.length).split('/');
      const r = await api('POST', '/api/v1/models/try', { provider, model: rest.join('/'), message: prompt });
      rows.push({ mode: c.mode, ai: a.key, role: a.role, round: a.round, ok: true, ms: r.ms ?? Date.now() - t0, error: null });
      return put({ state: 'done', text: r.answer || '(empty)', by: 'model', ms: r.ms ?? null, machine: r.machine ?? null });
    }
    const tool = a.key.slice('cloud:'.length), model = [...c.slots, ...(c.judge ? [c.judge] : [])].find((s) => s.key === a.key)?.model;
    let r = (await api('POST', '/api/v1/cli/runs', { chatId: c.id, tool, model, prompt, label: `stab-r${a.round}-${a.role.toLowerCase()}` })).run;
    while (r.state === 'running') { await sleep(1000); r = (await api('GET', `/api/v1/cli/runs/${r.id}`)).run; }
    if (r.state !== 'done') throw new Error(r.error ?? 'no answer');
    rows.push({ mode: c.mode, ai: a.key, role: a.role, round: a.round, ok: true, ms: r.ms, error: null });
    return put({ state: 'done', text: r.answer, by: 'model', ms: r.ms, machine: `${tool} · ${model}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    rows.push({ mode: c.mode, ai: a.key, role: a.role, round: a.round, ok: false, ms: Date.now() - t0, error: msg.slice(0, 200) });
    return put({ state: 'error', error: msg.slice(0, 500) });
  }
}

async function runChat(mode: Mode, team: Array<[AI, string]>, judge: AI | null, q: string) {
  const kimiOn = team.some(([a]) => a.key === 'cloud:kimi') || judge?.key === 'cloud:kimi';
  let c = (await api('POST', '/api/v1/workspace/chats', { title: `[stability] ${mode}`, mode, rounds: 2, kimiOn, slots: team.map(([a, r]) => slot(a, r)), judge: judge ? slot(judge, 'Judge') : null })).chat as Chat;
  c = (await api('POST', `/api/v1/workspace/chats/${c.id}/entries`, { q })).chat;
  for (let i = 0; i < c.entries[0].answers.length; i++) {
    c = await answerOne(c, i);
    if ((mode === 'debate' || mode === 'recipe') && c.entries[0].answers[i].state === 'error') break; // chained: the screen stops too
  }
}

const P = await pool();
if (!P.length) { console.log('Nothing can answer right now.'); process.exit(1); }
const at = (i: number) => P[i % P.length];
const Q = 'Should a two-person team ship a weekly release or a monthly one? Answer in under 80 words.';
console.log(`AIs in this run: ${P.map((a) => a.key + (a.model ? ` (${a.model})` : '')).join(', ')} · repeats ${REPEATS}`);
for (let r = 0; r < REPEATS; r++) {
  for (let i = 0; i < P.length; i++) await runChat('single', [[at(i), 'AI']], null, Q);
  for (let i = 0; i < P.length; i++) await runChat('duel', [[at(i), 'A'], [at(i + 1), 'B']], null, Q);
  await runChat('debate', [0, 1, 2, 3].slice(0, Math.max(2, Math.min(4, P.length))).map((i) => [at(i), i % 2 ? 'Against' : 'For'] as [AI, string]), P.find((a) => a.kind === 'local') ?? null, Q);
  await runChat('all', [0, 1, 2, 3, 4].slice(0, Math.max(3, Math.min(5, P.length))).map((i) => [at(i), String(i + 1)] as [AI, string]), null, Q);
  await runChat('recipe', [[at(0), 'Draft'], [at(1), 'Review'], [at(2), 'Check']], null, Q);
  console.log(`repeat ${r + 1}: ${rows.filter((x) => x.ok).length}/${rows.length} answers ok so far`);
}

const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const sec = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)}s`);
const group = (k: (r: Row) => string) => [...new Set(rows.map(k))].map((g) => { const rs = rows.filter((r) => k(r) === g), ok = rs.filter((r) => r.ok); return { g, n: rs.length, ok: ok.length, median: pct(ok.map((r) => r.ms ?? 0), 0.5), p90: pct(ok.map((r) => r.ms ?? 0), 0.9), errors: [...new Set(rs.filter((r) => !r.ok).map((r) => r.error))] }; });
for (const [title, k] of [['by run type', (r: Row) => r.mode], ['by AI', (r: Row) => r.ai]] as const) {
  console.log(`\n${title}`);
  for (const x of group(k)) console.log(`  ${x.g.padEnd(46)} ${x.ok}/${x.n} ok · median ${sec(x.median)} · p90 ${sec(x.p90)}${x.errors.length ? ` · errors: ${x.errors.join(' | ')}` : ''}`);
}
const out = process.env.E2E_OUT;
if (out) fs.writeFileSync(`${out}/stability.json`, JSON.stringify({ base: BASE, repeats: REPEATS, ais: P, rows }, null, 1));
console.log(`\nTOTAL ${rows.filter((r) => r.ok).length}/${rows.length} answers ok`);
