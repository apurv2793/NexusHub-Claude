# Phase 2: Metering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every answer records NexusHub's share of tokens honestly: **measured** (Claude's own report, local models),
**attributed by time** (Qwen's own log, matched to the seat folder and the turn's time window), or `null` ("—") for
tools that report nothing (Antigravity, Kimi, pasted answers).

**Architecture:** Claude Code runs with `--output-format stream-json --verbose`; NexusHub reads the final `result`
event (answer + usage) and shows the assistant text live; any other output falls back to the old plain-text path
with tokens `null`. `qwenUsageFor(cwd, since, until)` sums usage lines from Qwen Code's session files whose `cwd` is
the seat folder and whose time is inside the turn; the terminal answer route returns it. Answers gain `tokensIn` and
`tokenSource`; `meta.json` carries them; the chat tile shows "412 out · 1,230 in (measured)" or
"(attributed by time)" or "—".

**Tech Stack:** Node + TypeScript, React, `node:test`.

**Out of scope:** Home usage bars (phase 10), the chat token chip and Before-you-start estimate (phase 5), Kimi /
Antigravity logs (no reliable usage record; stay "—").

## Files

| File | Change |
|---|---|
| `server/services/cliTools.ts` | Claude stream-json: live text, answer from `result`, `usage` on the run |
| `server/services/qwenUsage.ts` | `qwenUsageFor(cwd, since, until)` |
| `server/routes/cli.ts` | Terminal answer route returns `usage` for Qwen when `since` is given |
| `server/routes/workspace.ts` | Answers accept `tokensIn`, `tokenSource` |
| `server/services/runs.ts` | `meta.json` carries `tokensIn`, `tokenSource` |
| `web/src/studio2/api/workspace.ts` | Types; `cli.answer(id, label, since)` |
| `web/src/studio2/pages/Workspace.tsx` | Save Claude usage (measured); local tokens marked measured |
| `web/src/studio2/pages/ws/ChatView.tsx` | Save Qwen usage (attributed); tile text; Redo clears tokens |
| `tests/cli.test.ts` | Claude args updated in the expected answer |
| `tests/metering.test.ts` (new) | Claude stream-json, Qwen attribution, answer fields + meta |

---

### Task 0: Worktree

```bash
cd "/Users/apurv2793/Claude only/NexusHub" && git fetch -q claude
WT=/private/tmp/claude-501/-Users-apurv2793-Claude-only/d8be79d1-15cc-482f-989a-9a62afd26539/scratchpad/meter-wt
git worktree add -q -b metering "$WT" claude/main
ln -s "$PWD/node_modules" "$WT/node_modules"; ln -s "$PWD/web/node_modules" "$WT/web/node_modules"; cp -R web/dist "$WT/web/dist"
```

### Task 1: Failing tests

**Files:** Create `tests/metering.test.ts`; modify `tests/cli.test.ts`

- [ ] **Step 1: `tests/metering.test.ts`**

```ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, sleep, testServer } from './helpers.ts';

// Phase 2 (owner-approved design 26 Nov 2026): tokens are measured, attributed by time, or "—" (null). Never guessed.
const srv = testServer(3904);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-meter-'));
const runs = path.join(dir, 'runs'), qwen = path.join(dir, 'qwen');
const claude = path.join(dir, 'claude');
fs.writeFileSync(claude, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "fake 1.0"; exit 0; fi
case "$*" in *FAIL*) echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Claude hit a limit"}'; exit 1;; esac
echo '{"type":"system","subtype":"init"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Ship "}]}}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"weekly."}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"result":"Ship weekly.","usage":{"input_tokens":120,"cache_read_input_tokens":30,"cache_creation_input_tokens":5,"output_tokens":7}}'
`, { mode: 0o755 });
const W = '/api/v1/workspace';

before(() => srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_CLI_TASKS_DIR: path.join(dir, 'tasks'), NEXUSHUB_CLAUDE_BIN: claude, NEXUSHUB_KIMI_BIN: claude, NEXUSHUB_CLI_HOME: dir, NEXUSHUB_QWEN_DIR: qwen, NEXUSHUB_TERMINAL_SHELL: '/bin/sh' }));
after(() => srv.stop());
async function finished(id: string) {
  for (let i = 0; i < 50; i++) { const r = (await call(srv.base, 'GET', `/api/v1/cli/runs/${id}`)).body.run; if (r.state !== 'running') return r; await sleep(100); }
  throw new Error('run never finished');
}

test('Claude: answer and usage come from its own stream-json result (measured); its error is shown as an error', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'm', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] })).body.chat;
  const r = (await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'Ship?', label: 'q1-r1-ai', seat: 's1' })).body.run;
  const done = await finished(r.id);
  assert.equal(done.state, 'done');
  assert.equal(done.answer, 'Ship weekly.');
  assert.deepEqual(done.usage, { input: 155, output: 7 });
  assert.match(done.output, /Ship weekly\./, 'live text, not raw JSON');
  assert.ok(!done.output.includes('"type"'));
  const bad = await finished((await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: c.id, tool: 'claude', model: 'opus', prompt: 'FAIL', seat: 's1' })).body.run.id);
  assert.equal(bad.state, 'error');
  assert.match(bad.error, /Claude hit a limit/);
  assert.equal(bad.usage, null);
});

test('Qwen: tokens from its own log for this seat folder and time window only (attributed by time)', async () => {
  const q = { role: 'AI', key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud' };
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'q', mode: 'single', slots: [q] })).body.chat;
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'qwen', seat: 's1' })).body.terminal;
  const since = Date.now() - 1000, seat = path.join(runs, c.id, 'seats', 's1');
  const line = (cwd: string, at: number, id: string, inp: number, out: number) => JSON.stringify({ type: 'assistant', sessionId: 'S', cwd, timestamp: new Date(at).toISOString(), customProviderId: 'token-plan', message: { id, model: 'qwen3.8-max', usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: 0 } } });
  fs.mkdirSync(path.join(qwen, 'projects', 'p'), { recursive: true });
  fs.writeFileSync(path.join(qwen, 'projects', 'p', 'S.jsonl'), [
    line(seat, Date.now(), 'm1', 100, 20),                 // this seat, this turn: counted
    line(seat, since - 60_000, 'm0', 999, 999),            // this seat, before the turn: not counted
    line(path.join(dir, 'elsewhere'), Date.now(), 'm2', 50, 50), // another folder: not counted
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(seat, 'q1-r1-ai-qwen.answer.md'), 'Qwen: yes.\n');
  await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai&since=${since}`);
  await sleep(1700);
  const a = (await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai&since=${since}`)).body;
  assert.equal(a.text, 'Qwen: yes.');
  assert.deepEqual(a.usage, { requests: 1, inputTokens: 100, outputTokens: 20, cachedInputTokens: 0 });
  const noSince = (await call(srv.base, 'GET', `/api/v1/cli/terminals/${t.id}/answer?label=q1-r1-ai`)).body;
  assert.equal(noSince.usage, null, 'no time window, no attribution');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});

test('an answer stores tokens in / out and where they came from; meta.json carries them; "—" stays null', async () => {
  const c = (await call(srv.base, 'POST', `${W}/chats`, { title: 'a', mode: 'single', slots: [{ role: 'AI', key: 'cloud:claude', label: 'Claude', kind: 'cloud', model: 'opus' }] })).body.chat;
  await call(srv.base, 'POST', `${W}/chats/${c.id}/entries`, { q: 'Q?' });
  const ok = await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { state: 'done', text: 'A.', by: 'model', tokens: 7, tokensIn: 155, tokenSource: 'measured' });
  const a = ok.body.chat.entries[0].answers[0];
  assert.deepEqual([a.tokens, a.tokensIn, a.tokenSource], [7, 155, 'measured']);
  const meta = JSON.parse(fs.readFileSync(path.join(runs, c.id, 'seats', 's1', 'q1-r1-ai-claude.meta.json'), 'utf8'));
  assert.deepEqual([meta.tokens, meta.tokensIn, meta.tokenSource], [7, 155, 'measured']);
  const bad = (await call(srv.base, 'PUT', `${W}/chats/${c.id}/entries/0/answers/0`, { tokensIn: -3, tokenSource: 'guessed' })).body.chat.entries[0].answers[0];
  assert.deepEqual([bad.tokensIn, bad.tokenSource], [null, null], 'anything not measured or attributed is null');
});
```

- [ ] **Step 2: `tests/cli.test.ts` expected Claude answer**

In the test `'cli run: the answer comes back clean and both files land in the chat task folder'`, replace
`'answer from -p --model opus Round 1: open the case'` with
`'answer from -p --output-format stream-json --verbose --model opus Round 1: open the case'`
(the fake CLI there prints plain text, so the plain-text fallback is what it proves).

In `tests/runs.test.ts`, replace `/answer from -p --model sonnet Hello B/` with
`/answer from -p --output-format stream-json --verbose --model sonnet Hello B/`.

- [ ] **Step 3: Run and watch them fail**

Run: `npx tsx --test tests/metering.test.ts tests/cli.test.ts tests/runs.test.ts`
Expected: FAIL (no `usage`, raw JSON as the answer, old args).

### Task 2: Claude stream-json

**Files:** Modify `server/services/cliTools.ts`

- [ ] **Step 1: Args, type, helper**

Replace `claude: (m, p) => ['-p', '--model', m, p],` with:

```ts
  // Phase 2: stream-json gives the live text and, in the final "result" event, the answer and its usage (measured).
  claude: (m, p) => ['-p', '--output-format', 'stream-json', '--verbose', '--model', m, p],
```

In `export type CliRun = { …; ms: number | null; folder: string };` insert ` usage: { input: number; output: number } | null;`
before ` folder: string`.

After `const safe = (s: string) => …;` (the one in this file) add:

```ts
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
```

- [ ] **Step 2: Parse the stream in `startRun`**

In `startRun`, in the object literal `const r: CliRun & { kill?: () => void } = { …, ms: null, folder };` change
`ms: null, folder` to `ms: null, usage: null, folder`.

Replace from `let stdout = '';` through the end of the `add` function:

```ts
  let stdout = '';
  const add = (chunk: Buffer, isOut: boolean) => {
    const s = strip(chunk.toString('utf8'));
    if (isOut) stdout += s;
    r.output = (r.output + s).slice(-200_000);
  };
```

with:

```ts
  // stdout: stream-json events (Claude) or plain text (older CLIs, stand-ins). Live output shows text, never raw JSON.
  let stdout = '', buf = '', json = false, result: string | null = null, failed = false;
  const show = (s: string) => { r.output = (r.output + s).slice(-200_000); };
  const onLine = (line: string) => {
    let ev: { type?: unknown; message?: { content?: Array<{ type?: string; text?: unknown }> }; result?: unknown; is_error?: unknown; usage?: Record<string, unknown> } | null = null;
    if (line.startsWith('{')) { try { ev = JSON.parse(line); } catch { ev = null; } }
    if (!ev || typeof ev.type !== 'string') { show(`${line}\n`); return; }
    json = true;
    if (ev.type === 'assistant') for (const b of ev.message?.content ?? []) if (b?.type === 'text' && typeof b.text === 'string') show(b.text);
    if (ev.type === 'result') {
      if (typeof ev.result === 'string') result = ev.result;
      failed = ev.is_error === true;
      const u = ev.usage;
      if (!failed && u && typeof u.output_tokens === 'number') r.usage = { input: num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens), output: num(u.output_tokens) };
    }
  };
  const add = (chunk: Buffer, isOut: boolean) => {
    const s = strip(chunk.toString('utf8'));
    if (!isOut) { show(s); return; }
    stdout += s; buf += s;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
  };
```

- [ ] **Step 3: Finish uses the result**

In `finish`, replace:

```ts
    r.ms = Date.now() - t0;
    const answer = stdout.trim();
    if (!err && code === 0 && answer && !r.error) {
```

with:

```ts
    r.ms = Date.now() - t0;
    if (buf) { onLine(buf); buf = ''; }
    if (json && failed && !r.error) r.error = (result ?? '').slice(0, 300) || `${tool} reported an error`;
    const answer = (json ? result ?? '' : stdout).trim();
    if (!err && code === 0 && answer && !r.error) {
```

and in the error branch keep everything, adding `r.usage = null;` as its first line.

- [ ] **Step 4:** `npx tsx --test tests/metering.test.ts tests/cli.test.ts tests/runs.test.ts` → Claude test PASS.

### Task 3: Qwen attribution

**Files:** Modify `server/services/qwenUsage.ts`, `server/routes/cli.ts`

- [ ] **Step 1: `qwenUsageFor`** (append to `qwenUsage.ts`)

```ts
/** Phase 2: tokens Qwen Code itself recorded for requests made from `cwd` between `since` and `until` (ms).
 *  NexusHub matches them to one seat's turn by its folder and the time window ("attributed by time"); only usage
 *  numbers are read. null when nothing matched (shown as "—"). */
export async function qwenUsageFor(cwd: string, since: number, until: number, dir = QWEN_DIR()) {
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
  const want = real(cwd), projects = path.join(dir, 'projects');
  if (!fs.existsSync(projects)) return null;
  const seen = new Set<string>();
  const t = { requests: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  for (const file of sessionFiles(projects, since - 60_000)) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.includes('"usage"')) continue;
      let o: any;
      try { o = JSON.parse(line); } catch { continue; }
      const m = o?.type === 'assistant' ? o.message : undefined, u = m?.usage;
      if (!u || typeof u !== 'object' || typeof o.cwd !== 'string' || real(o.cwd) !== want) continue;
      const at = typeof o.timestamp === 'number' ? o.timestamp : Date.parse(o.timestamp);
      if (!Number.isFinite(at) || at < since || at > until) continue;
      const id = `${o.sessionId ?? file}|${m.id ?? u.request_id ?? o.uuid}`;
      if (seen.has(id)) continue;
      seen.add(id);
      t.requests += 1; t.inputTokens += count(u.input_tokens); t.outputTokens += count(u.output_tokens); t.cachedInputTokens += count(u.cache_read_input_tokens);
    }
  }
  return t.requests ? t : null;
}
```

- [ ] **Step 2: Answer route** (`server/routes/cli.ts`)

Add `import { qwenUsageFor } from '../services/qwenUsage.ts';`. Replace the `GET /api/v1/cli/terminals/:id/answer` handler with:

```ts
  app.get('/api/v1/cli/terminals/:id/answer', async (req: Request, res: Response) => {
    const t = term(req, res);
    if (!t) return;
    const label = typeof req.query.label === 'string' ? req.query.label : 'turn';
    const text = answerFile(t, label), since = Number(req.query.since);
    // Phase 2: Qwen's own log, matched to this seat's folder and the turn's time window ("attributed by time").
    const usage = text && t.tool === 'qwen' && since > 0 ? await qwenUsageFor(t.folder, since, Date.now()).catch(() => null) : null;
    res.json({ file: answerName(label, t.tool), text, usage });
  });
```

- [ ] **Step 3:** run the three test files → Qwen test PASS.

### Task 4: Answer fields + meta

**Files:** Modify `server/routes/workspace.ts`, `server/services/runs.ts`

- [ ] **Step 1:** in `type Answer`, replace `tokens?: number | null };` with
  `tokens?: number | null; tokensIn?: number | null; tokenSource?: 'measured' | 'attributed' | null };`
- [ ] **Step 2:** in the answer `PUT`, after the `b.tokens` line add:

```ts
    if (b.tokensIn !== undefined) a.tokensIn = typeof b.tokensIn === 'number' && Number.isInteger(b.tokensIn) && b.tokensIn >= 0 ? b.tokensIn : null;
    // Where the numbers came from: the tool's own report (measured) or its log matched by folder and time (attributed).
    if (b.tokenSource !== undefined) a.tokenSource = b.tokenSource === 'measured' || b.tokenSource === 'attributed' ? b.tokenSource : null;
```

- [ ] **Step 3:** in `runs.ts`, `RunAnswer`: replace `tokens?: number | null };` with
  `tokens?: number | null; tokensIn?: number | null; tokenSource?: string | null };` and in the meta object replace
  `tokens: a.tokens ?? null,` with
  `tokens: a.tokens ?? null, tokensIn: a.tokensIn ?? null, tokenSource: a.tokenSource ?? (typeof a.tokens === 'number' ? 'measured' : null),`
- [ ] **Step 4:** all three test files PASS; `npm run lint`; commit server + tests:

```bash
git add server tests
git commit -m "Metering: Claude usage from stream-json (measured), Qwen from its log by seat folder and time (attributed)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Web

**Files:** `web/src/studio2/api/workspace.ts`, `web/src/studio2/pages/Workspace.tsx`, `web/src/studio2/pages/ws/ChatView.tsx`

- [ ] **Step 1: types (`workspace.ts`)**: in `Answer` replace `tokens?: number | null }` with
  `tokens?: number | null; tokensIn?: number | null; tokenSource?: 'measured' | 'attributed' | null }`; in `CliRun`
  add `usage: { input: number; output: number } | null;` before `folder: string`; replace the `answer:` line in `cli` with:

```ts
  answer: (id: string, label: string, since?: number) => req<{ file: string; text: string | null; usage: { requests: number; inputTokens: number; outputTokens: number; cachedInputTokens: number } | null }>(`${C}/terminals/${id}/answer?label=${encodeURIComponent(label)}${since ? `&since=${since}` : ''}`),
```

- [ ] **Step 2: `Workspace.tsx`**: in `askCli`'s done branch add to the saved fields
  `tokens: r.usage?.output ?? null, tokensIn: r.usage?.input ?? null, tokenSource: r.usage ? 'measured' : null`; in the
  local-model save (`tokens: r.tokens ?? null`) add `, tokenSource: typeof r.tokens === 'number' ? 'measured' : null`.
- [ ] **Step 3: `ChatView.tsx`**:
  - in the pick-up interval: `const r = await cli.answer(s.term, s.label, s.at).catch(() => null);` and save
    `tokens: r.usage?.outputTokens ?? null, tokensIn: r.usage?.inputTokens ?? null, tokenSource: r.usage ? 'attributed' : null`
    instead of `tokens: null`;
  - in "⇣ Check now": `await cli.answer(term, turnLabel(a, n), sent[key]?.at)` and save the same three fields;
  - Redo: add `tokens: null, tokensIn: null, tokenSource: null` to its save;
  - tile text: add above the component's first `const` (module level)

```ts
/** Tokens as recorded: "412 out · 1230 in (measured)", "(attributed by time)", or "—" when nothing was recorded. */
const tokensText = (a: Answer) => typeof a.tokens !== 'number' ? '—'
  : `${a.tokens} out${typeof a.tokensIn === 'number' ? ` · ${a.tokensIn} in` : ''} (${a.tokenSource === 'attributed' ? 'attributed by time' : 'measured'})`;
```

  and replace `tokens ${typeof a.tokens === 'number' ? `${a.tokens} out (measured)` : '—'}` with `tokens ${tokensText(a)}`.
- [ ] **Step 4:** `npm --prefix web run lint && npm run lint`; commit.

### Task 6: Full check, SIT, PR

- [ ] `bash scripts/check.sh` → `checks passed`.
- [ ] SIT (paste stand-ins): a Qwen chat answers through the stand-in → tile shows "tokens —" (the stand-in writes no
  Qwen log), proving no number is invented. Real Claude is not called in SIT.
- [ ] PR to `main`; merge and deploy only on the owner's word. After deploy, the owner's first real Claude and Qwen
  turns show measured / attributed numbers.

## Self-review

- Coverage: measured (Claude, local), attributed (Qwen), "—" (Antigravity, Kimi, pasted, stand-ins); meta.json; tile
  text; Redo clears. Home bars / chip / estimates: later phases (stated).
- Names: `usage {input, output}` (CLI run), `qwenUsageFor` → `{requests, inputTokens, outputTokens, cachedInputTokens}`,
  `tokensIn`, `tokenSource`, `tokensText` used consistently.
