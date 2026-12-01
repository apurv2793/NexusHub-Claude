// Test data for the full journey test (owner, 28 Nov: "take data which the test copy lacks in order to complete the
// test set"). SIT only: refuses any server that is not the SIT copy. Adds, never replaces:
//   - a failed exam run (a model name that does not exist, so no model is ever asked) → Home "Seen";
//   - a published recipe "E2E · published recipe" (a copy of Code Review Panel) → Run with checks / Run now;
//   - one debate chat "E2E · journey chat" (Claude vs Qwen, AI judge, review each round), newest in the list, whose
//     questions show a finished run (rating), a round waiting for review, a Claude prompt waiting for ▶ Send and a
//     Qwen turn waiting for ⤓ Type it in. Written as stored data: nothing is sent to Claude or Qwen.
//   npx tsx scripts/e2e-seed.ts [base=http://127.0.0.1:3400] [sitData=~/.nexushub-sit]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:3400';
const DATA = process.argv[3] || path.join(os.homedir(), '.nexushub-sit');
const api = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) as any };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if ((await api('GET', '/api/v1/system/health')).body.env !== 'sit') { console.error(`${BASE} is not the SIT copy: nothing seeded.`); process.exit(1); }

// 1. A failed exam: the model does not exist, so every case fails at once ("Not a score").
const ex = await api('POST', '/api/v1/exams/ashbound.engine_code/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'e2e-no-such-model' } });
let exam = 'not started';
for (let t = 0; t < 30 && ex.body.runId; t++) { await sleep(1000); exam = (await api('GET', `/api/v1/exams/runs/${ex.body.runId}`)).body.run?.status ?? exam; if (exam === 'failed' || exam === 'stopped') break; }
console.log(`failed exam: ${exam}`);

// 2. A published recipe (save → ★ good → publish).
const list = (await api('GET', '/api/v1/recipes')).body;
const mine = (list.recipes ?? list).find((r: any) => r.title === 'E2E · published recipe');
if (mine?.published > 0) console.log('published recipe: already there');
else {
  const id = mine?.id ?? (await api('POST', '/api/v1/recipes', { copyOf: 'template-code-review-panel' })).body.recipe.id;
  const stages = (await api('GET', `/api/v1/recipes/${id}`)).body.recipe.stages.map((x: { tools: unknown }) => ({ ...x, tools: x.tools ?? [] }));
  await api('PUT', `/api/v1/recipes/${id}`, { title: 'E2E · published recipe', stages, chatView: { turn: 'one reviewer answer', view: 'Stages', result: 'the final review', terminal: 'none' } });
  await api('POST', `/api/v1/recipes/${id}/rating`, { rating: 'good' });
  const p = await api('POST', `/api/v1/recipes/${id}/publish`);
  console.log(`published recipe: ${p.status === 200 ? 'published' : p.body.error}`);
}

// 3. The journey chat, written into SIT's workspace file (read on every request), newest so it opens first.
const FILE = path.join(DATA, 'workspace.json');
const ws = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const now = new Date().toISOString(), ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const claude = { role: 'For', key: 'cloud:claude', label: 'Claude · opus', kind: 'cloud', model: 'opus', seat: 's1' };
const qwen = { role: 'Against', key: 'cloud:alibaba', label: 'Qwen · Alibaba', kind: 'cloud', seat: 's2' };
const judge = { role: 'Judge', key: 'local:ollama-419c/qwen3.8:27b', label: 'Qwen3.8 27B', kind: 'local' };
const A = (s: Record<string, unknown>, round: number, state: string, x: Record<string, unknown> = {}) => ({ seat: s.seat ?? 'judge', role: s.role, round, key: s.key, label: s.label, kind: s.kind,
  state, prompt: state === 'done' ? null : x.prompt ?? null, text: state === 'done' ? x.text ?? `${s.role} answer, round ${round}.` : null, by: state === 'done' ? 'pasted' : null,
  ms: null, machine: null, error: null, kept: false, restartAt: null, skipped: false, summary: null, ...x });
const verdict = 'Winner: For\nFor: answers 22, evidence 21, reasoning 21, other side 20\nAgainst: answers 15, evidence 14, reasoning 16, other side 17\nWhy: For answers the rollback point.';
const chat = {
  id: 'chat-e2e-journey', title: 'E2E · journey chat', mode: 'debate', autoSend: false, slots: [claude, qwen], review: 'each', rounds: 2, judge,
  judging: 'standard', view: 'sentences', projectId: null, movedAt: null, createdAt: ago(60), updatedAt: now,
  entries: [
    { q: 'Should we ship weekly?', at: ago(55), answers: [A(claude, 1, 'done'), A(qwen, 1, 'done'), A(claude, 2, 'done'), A(qwen, 2, 'done'), A(judge, 2, 'done', { text: verdict })], reviews: { 1: { at: ago(50) } } },
    { q: 'Should releases wait for a full test pass?', at: ago(40), answers: [A(claude, 1, 'done'), A(qwen, 1, 'done'), A(claude, 2, 'pending'), A(qwen, 2, 'pending'), A(judge, 2, 'pending')] },
    { q: 'Name one risk of weekly releases.', at: ago(20), answers: [A(claude, 1, 'pending', { prompt: 'Argue FOR, in 3 lines: name one risk of weekly releases and how to contain it.' }), A(qwen, 1, 'pending'), A(claude, 2, 'pending'), A(qwen, 2, 'pending'), A(judge, 2, 'pending')] },
    { q: 'Name one benefit of weekly releases.', at: ago(10), answers: [A(claude, 1, 'done'), A(qwen, 1, 'paste', { prompt: 'Argue AGAINST, in 3 lines: name one benefit of weekly releases and its cost.' }), A(claude, 2, 'pending'), A(qwen, 2, 'pending'), A(judge, 2, 'pending')] },
  ],
};
ws.chats = [chat, ...ws.chats.filter((c: { id: string }) => c.id !== chat.id)];
const tmp = `${FILE}.e2e-${process.pid}`;
fs.writeFileSync(tmp, JSON.stringify(ws, null, 1));
fs.renameSync(tmp, FILE);
console.log(`journey chat: ${(await api('GET', `/api/v1/workspace/chats/${chat.id}`)).status === 200 ? 'ready' : 'NOT readable'}`);
