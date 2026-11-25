# Phase 0: Kimi becomes owner-driven (like Qwen) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kimi Code stops being run headless (`kimi -p`) and becomes a terminal the owner drives, exactly like Qwen Code
and Antigravity: NexusHub types, the owner presses Enter (owner decision D-7, 26 Nov 2026).

**Architecture:** Kimi joins `TERM_TOOLS` in `server/services/terminals.ts`. Kimi Code has no "start with this prompt"
option (`kimi --help` offers `-p` one-shot only), so its first turn uses a new **launch** mode: NexusHub types only
`kimi -m <model>`; once Kimi runs, the same turn is delivered as the existing one-line pointer. The headless run route
refuses Kimi; the terminal route keeps the per-chat Kimi switch. The web treats Kimi as a terminal tool and shows
"press Enter, then ⤓ Type it in again" after a launch.

**Tech Stack:** Node + Express + TypeScript (server), React + Vite (web `studio2`), `node:test` with a real server on
a temp folder (`tests/helpers.ts`), `scripts/pty-bridge.py` terminals, `scripts/paste-standin.sh` for stand-ins.

**Repo:** `/Users/apurv2793/Claude only/NexusHub` (remote `claude` = github.com/apurv2793/NexusHub-Claude).

---

## Files

| File | Change |
|---|---|
| `server/services/terminals.ts` | Kimi in `TERM_TOOLS`; `NEXUSHUB_KIMI_CMD`; launch mode in `deliverTurn` |
| `server/routes/cli.ts` | Runs route refuses Kimi; terminals route requires the chat's Kimi switch |
| `server/services/cliTools.ts` | Header comment only (Kimi still listed for install check and its models) |
| `tests/cli.test.ts` | Replace the Kimi run test; add the Kimi launch → pointer test |
| `web/src/studio2/api/workspace.ts` | `TermToolName` + `TERM` + `isTerm` include Kimi; turn mode type gains `'launch'` |
| `web/src/studio2/pages/ws/shared.ts` | Kimi's launcher note: "you press Enter · switch on per chat" |
| `web/src/studio2/pages/ws/ChatView.tsx` | `sent` mode type; tile text and Your-turn strip for launch mode |
| `docs/TERMS-NOTES.md` | Kimi row: owner-driven, dated 26 Nov 2026 |

---

### Task 0: Branch

- [ ] **Step 1: Create the branch from an up-to-date main**

```bash
cd "/Users/apurv2793/Claude only/NexusHub"
git fetch claude && git checkout main && git pull --ff-only claude main
git checkout -b kimi-owner-driven
```

Expected: `Switched to a new branch 'kimi-owner-driven'`. (Leave the untracked `config/model-registry.json.bak-*`
file alone.)

---

### Task 1: The run route refuses Kimi; Kimi's terminal needs the chat's switch

**Files:**
- Modify: `tests/cli.test.ts` (the test named `'Kimi answers only in a chat switched on for it'`)
- Modify: `server/routes/cli.ts` (runs route around line 27–32; terminals route around line 60–67)

- [ ] **Step 1: Replace the old Kimi test with the new rule**

In `tests/cli.test.ts`, replace the whole test `'Kimi answers only in a chat switched on for it'` with:

```ts
test('Kimi is owner-driven (D-7): never run headless; its terminal opens only in a chat switched on for it', async () => {
  const off = await chat();
  assert.equal((await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: off.id, tool: 'kimi' })).status, 403);
  const kimi = { role: 'AI', key: 'cloud:kimi', label: 'Kimi', kind: 'cloud', model: 'kimi-code/k3' };
  assert.equal((await call(srv.base, 'POST', `${W}/chats`, { title: 'k', mode: 'single', slots: [kimi] })).status, 400, 'no switch, no Kimi');
  const on = await chat({ kimiOn: true, slots: [kimi] });
  const r = await call(srv.base, 'POST', '/api/v1/cli/runs', { chatId: on.id, tool: 'kimi', model: 'kimi-code/k3', prompt: 'x' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /owner-driven/);
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: on.id, tool: 'kimi' })).body.terminal;
  assert.equal(t.tool, 'kimi');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx tsx --test --test-name-pattern="Kimi is owner-driven" tests/cli.test.ts`
Expected: FAIL (the terminal route answers 400 "A terminal is for qwen or agy", and the run route answers 201).

- [ ] **Step 3: Change the run route**

In `server/routes/cli.ts`, in `app.post('/api/v1/cli/runs', …)`, replace these two lines:

```ts
    if (!CLI_TOOLS.includes(tool as CliTool)) return void res.status(400).json({ error: `The tool is one of ${CLI_TOOLS.join(', ')}. Qwen Code and Antigravity are never started by NexusHub.` });
```
```ts
    if (tool === 'kimi' && !chat.kimiOn) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat when you start it.' });
```

with (first line replaces the first; the Kimi switch line is deleted, the new Kimi line goes right after the first):

```ts
    if (!CLI_TOOLS.includes(tool as CliTool)) return void res.status(400).json({ error: `The tool is one of ${CLI_TOOLS.join(', ')}. Qwen Code, Antigravity and Kimi are never started by NexusHub.` });
    // Owner, 26 Nov (D-7): Kimi is owner-driven like Qwen. It stays in CLI_TOOLS only so /tools reports it and its models.
    if (tool === 'kimi') return void res.status(400).json({ error: 'Kimi is owner-driven now: open its terminal in the chat; NexusHub types, you press Enter.' });
```

- [ ] **Step 4: Change the terminals route**

In `app.post('/api/v1/cli/terminals', …)`, right after the line
`if (!TERM_TOOLS.includes(tool)) return void res.status(400)…`, add:

```ts
    if (tool === 'kimi' && !chat.kimiOn) return void res.status(403).json({ error: 'Kimi is off. Switch it on for this chat when you start it.' });
```

(Task 2 adds `'kimi'` to `TERM_TOOLS`; until then this line is unreachable but type-checks only after Task 2, so do
Task 2 Step 3 before running the test.)

- [ ] **Step 5: Do Task 2 Step 3 (TERM_TOOLS), then run the test**

Run: `npx tsx --test --test-name-pattern="Kimi is owner-driven" tests/cli.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add tests/cli.test.ts server/routes/cli.ts server/services/terminals.ts
git commit -m "Kimi is owner-driven: headless runs refused, terminal needs the chat's Kimi switch

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Kimi terminal with launch mode

**Files:**
- Modify: `server/services/terminals.ts` (lines 8–13 header + `TERM_TOOLS`; lines 67–88 `cmd`, `START`, `deliverTurn`)
- Test: `tests/cli.test.ts` (new test after `'turn: tool not running → …'`)

- [ ] **Step 1: Write the failing test**

Add after the test `'turn: tool not running → its start command carries the prompt; running → a one-line pointer; never Enter'`:

```ts
test('Kimi turn: not running → only "kimi -m <model>" is typed (launch); running → the one-line pointer; never Enter', async () => {
  const kimi = { role: 'AI', key: 'cloud:kimi', label: 'Kimi', kind: 'cloud', model: 'kimi-code/k3' };
  const c = await chat({ kimiOn: true, slots: [kimi] });
  const t = (await call(srv.base, 'POST', '/api/v1/cli/terminals', { chatId: c.id, tool: 'kimi' })).body.terminal;
  await sleep(400);
  const first = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r1-against', prompt: 'Kimi prompt', model: 'kimi-code/k3' })).body;
  assert.equal(first.mode, 'launch');
  assert.equal(first.typed, 'kimi -m kimi-code/k3');
  assert.equal(first.sent, false);
  assert.ok(fs.existsSync(path.join(dir, 'tasks', c.id, 'q1-r1-against-kimi.prompt.md')), 'prompt file written for the pointer that follows');
  // the owner presses Enter and Kimi runs (a stand-in: something running in the shell)
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/keys`, { data: '\x15sleep 20\r' });
  await sleep(600);
  const next = (await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/turn`, { label: 'q1-r1-against', prompt: 'Kimi prompt', model: 'kimi-code/k3' })).body;
  assert.equal(next.mode, 'pointer');
  assert.equal(next.typed, 'Read q1-r1-against-kimi.prompt.md in this folder and follow it. Save your full answer, and nothing else, to q1-r1-against-kimi.answer.md in this folder.');
  await call(srv.base, 'POST', `/api/v1/cli/terminals/${t.id}/close`);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx tsx --test --test-name-pattern="Kimi turn" tests/cli.test.ts`
Expected: FAIL (terminal refused with 400: "A terminal is for qwen or agy").

- [ ] **Step 3: Add Kimi to the terminal tools**

In `server/services/terminals.ts`, replace lines 8–13:

```ts
// Piece 3: a real terminal in a chat tile (spec: "Every tool window is a live terminal"; Qwen paste flow). It opens
// the owner's shell in the chat's task folder through scripts/pty-bridge.py (Python's own pty, nothing native).
// NexusHub only TYPES into it (⤓ Paste, and the start command); it never presses Enter for the owner, so Qwen Code
// (Token Plan) and Antigravity (agy) are always started and driven by the owner (interactive use only).
export const TERM_TOOLS = ['qwen', 'agy'] as const;
```

with:

```ts
// Piece 3: a real terminal in a chat tile (spec: "Every tool window is a live terminal"; Qwen paste flow). It opens
// the owner's shell in the chat's task folder through scripts/pty-bridge.py (Python's own pty, nothing native).
// NexusHub only TYPES into it (⤓ Paste, and the start command); it never presses Enter for the owner, so Qwen Code
// (Token Plan), Antigravity (agy) and Kimi Code (owner, 26 Nov: D-7) are always started and driven by the owner.
export const TERM_TOOLS = ['qwen', 'agy', 'kimi'] as const;
```

- [ ] **Step 4: Launch mode in `cmd`, `START` and `deliverTurn`**

Replace from the line `const cmd = (t: TermTool) => …` through the end of `deliverTurn` (the line `return { mode, promptFile, answerFile: answer, typed: line };` and its closing `}`) with:

```ts
const CMD_ENV: Record<TermTool, string> = { qwen: 'NEXUSHUB_QWEN_CMD', agy: 'NEXUSHUB_AGY_CMD', kimi: 'NEXUSHUB_KIMI_CMD' };
const cmd = (t: TermTool) => { const c = process.env[CMD_ENV[t]] || t; return /\s/.test(c) ? `'${c.replace(/'/g, `'\\''`)}'` : c; };
/** Tools that can start with the turn's prompt: one Enter starts them and sends the turn. */
const START: Partial<Record<TermTool, (model: string, file: string) => string>> = {
  qwen: (m, f) => `${cmd('qwen')}${m ? ` -m ${m}` : ''} -i "$(cat '${f}')"`,
  agy: (m, f) => `${cmd('agy')}${m ? ` --model ${m}` : ''} -i "$(cat '${f}')"`,
};
/** Tools with no start-with-a-prompt option (Kimi Code: only -p, which is headless). Their first turn types just the
 *  start command ("launch"); once the tool runs, ⤓ Type it in again sends the one-line pointer. Two Enters, once. */
const LAUNCH: Partial<Record<TermTool, (model: string) => string>> = {
  kimi: (m) => `${cmd('kimi')}${m ? ` -m ${m}` : ''}`,
};
export type TurnMode = 'start' | 'pointer' | 'launch';
/** One turn for an owner-driven tool. The whole prompt goes to a file in the task folder; what gets TYPED is short:
 *  the tool's start command carrying this prompt when the tool isn't running yet (one Enter starts it and sends the
 *  turn), the bare start command for a tool that can't take a prompt at start, or a one-line pointer to the file when
 *  it is running. Never a line end: the owner presses Enter, always. */
export function deliverTurn(t: Term, label: string, prompt: string, model = '') {
  if (!/^[\w.:/-]*$/.test(model)) throw new Error('A model name is letters, digits and . : / - only.');
  const promptFile = `${safe(label)}-${t.tool}.prompt.md`, answer = answerName(label, t.tool);
  const save = `When you have answered, also save your full answer, and nothing else, to the file ${answer} in this folder.`;
  fs.writeFileSync(path.join(t.folder, promptFile), `${prompt}\n\n${save}\n`);
  const start = START[t.tool], launch = LAUNCH[t.tool];
  let mode: TurnMode, line: string;
  if (toolRunning(t)) { mode = 'pointer'; line = `Read ${promptFile} in this folder and follow it. Save your full answer, and nothing else, to ${answer} in this folder.`; }
  else if (start) { mode = 'start'; line = start(model, promptFile); }
  else if (launch) { mode = 'launch'; line = launch(model); }
  else throw new Error(`NexusHub has no start command for ${t.tool}.`);
  typeInto(t, line);
  return { mode, promptFile, answerFile: answer, typed: line };
}
```

- [ ] **Step 5: Run both Kimi tests and the existing terminal tests**

Run: `npx tsx --test --test-name-pattern="Kimi|turn:|terminal|step 1b" tests/cli.test.ts`
Expected: all PASS (the Qwen `start` / `pointer` test and the stand-in test are unchanged).

- [ ] **Step 6: Type-check**

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add server/services/terminals.ts tests/cli.test.ts
git commit -m "Kimi terminal: launch mode types only 'kimi -m <model>', then the one-line pointer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Comments and the Terms note

**Files:**
- Modify: `server/services/cliTools.ts:8-12` (header comment)
- Modify: `docs/TERMS-NOTES.md` (the `Kimi Code` row)

- [ ] **Step 1: Header comment in `cliTools.ts`**

Replace lines 8–12 (the comment starting `// Piece 3 (owner, 23 Nov: "build it")`) with:

```ts
// Piece 3 (owner, 23 Nov: "build it"): Claude Code answers a chat's turns itself: NexusHub runs `claude -p` inside the
// chat's task folder, shows its output live in the tool's tile and keeps the answer. Qwen Code (Token Plan),
// Antigravity (Gemini; Gemini CLI stopped serving personal accounts in June 2026) and, since 26 Nov (D-7), Kimi Code
// are never started here: they are terminals the owner drives (server/services/terminals.ts). Kimi stays in
// CLI_TOOLS only so /api/v1/cli/tools reports whether it is installed and which models its config.toml offers.
```

- [ ] **Step 2: Terms note row**

In `docs/TERMS-NOTES.md`, replace the whole `| Kimi Code (owner's Kimi plan) | … |` row with:

```markdown
| Kimi Code (owner's Kimi plan) | Same as Qwen: types `kimi -m <model>` and then a one-line pointer to the prompt file; **the owner presses Enter**; never runs `kimi` itself, never `-p`; only in chats the owner switched Kimi on for | Owner, 26 Nov (D-7): drive Kimi like Qwen so no headless use needs a terms check | 26 Nov 2026 |
```

- [ ] **Step 3: Commit**

```bash
git add server/services/cliTools.ts docs/TERMS-NOTES.md
git commit -m "Kimi owner-driven: comments and terms note

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Web: Kimi is a terminal tool; launch mode wording

**Files:**
- Modify: `web/src/studio2/api/workspace.ts:32-39,57,61-63`
- Modify: `web/src/studio2/pages/ws/shared.ts:19-30`
- Modify: `web/src/studio2/pages/ws/ChatView.tsx:35,105,157`

- [ ] **Step 1: `workspace.ts` types and the terminal table**

Replace:

```ts
// Piece 3: subscription CLIs (server/routes/cli.ts). Claude and Kimi answer in one-prompt mode; Qwen Code and
// Antigravity (Gemini) tiles are live terminals the owner drives (NexusHub types, never presses Enter).
export type CliToolName = 'claude' | 'kimi';
export type TermToolName = 'qwen' | 'agy';
```

with:

```ts
// Piece 3: subscription CLIs (server/routes/cli.ts). Claude answers in one-prompt mode; Qwen Code, Antigravity
// (Gemini) and Kimi Code (owner, 26 Nov: D-7) tiles are live terminals the owner drives (NexusHub types, never
// presses Enter). Kimi stays a CliToolName only because /cli/tools reports its install and models.
export type CliToolName = 'claude' | 'kimi';
export type TermToolName = 'qwen' | 'agy' | 'kimi';
```

In `TERM`, after the `agy: { … },` line add:

```ts
  // No desk lane: Kimi's models come from /cli/tools (its config.toml), so laneModels gives it an empty list.
  kimi: { lane: 'kimi-cli', name: 'Kimi Code', start: (m) => (m ? `kimi -m ${m}` : 'kimi') },
```

In `cli.turn`, change the response type `mode: 'start' | 'pointer'` to `mode: 'start' | 'pointer' | 'launch'`.

Replace the comment line above `cliOf`:

```ts
/** Which CLI answers a cloud key: claude/kimi run by NexusHub; Qwen (Alibaba) and Gemini (Antigravity) are the owner's terminals. */
```

with:

```ts
/** Which CLI answers a cloud key: Claude is run by NexusHub; Qwen (Alibaba), Gemini (Antigravity) and Kimi are the owner's terminals. */
```

Replace `isTerm`:

```ts
export const isTerm = (t: string | null): t is TermToolName => t === 'qwen' || t === 'agy' || t === 'kimi';
```

- [ ] **Step 2: Launcher note in `shared.ts`**

Replace:

```ts
    { ...viaCli('kimi', { key: 'cloud:kimi', n: 'Kimi', k: 'cloud', c: '#3fe0d0' }), note: 'off · switch on per chat' },
```

with:

```ts
    { ...viaCli('kimi', { key: 'cloud:kimi', n: 'Kimi', k: 'cloud', c: '#3fe0d0' }), note: 'you press Enter · switch on per chat' },
```

and in the `aiList` doc comment replace `(piece 3: Claude, Gemini, Kimi answer through their CLI;
 *  Qwen Code is a terminal you drive)` with `(piece 3: Claude answers through its CLI; Qwen Code,
 *  Antigravity and Kimi are terminals you drive)`.

- [ ] **Step 3: `ChatView.tsx` mode type**

On line 35 change `mode: 'start' | 'pointer'` to `mode: 'start' | 'pointer' | 'launch'`.

- [ ] **Step 4: Tile wording (around line 105)**

Replace:

```tsx
{sent[key].mode === 'start' ? `Typed ${tool}'s start command with this turn: press Enter in the terminal.` : 'Typed a one-line pointer to the prompt file: press Enter in the terminal.'}
```

with:

```tsx
{sent[key].mode === 'start' ? `Typed ${tool}'s start command with this turn: press Enter in the terminal.` : sent[key].mode === 'launch' ? `Typed the command that starts ${tool} (it can't take the turn at start): press Enter, then ⤓ Type it in again.` : 'Typed a one-line pointer to the prompt file: press Enter in the terminal.'}
```

- [ ] **Step 5: Your-turn strip (around line 157)**

Replace:

```tsx
      {waitingYou.map(({ x, i }) => <span key={i}>{x.label} · {x.role}{chat.mode === 'debate' ? ` · round ${x.round}` : ''}: {sent[`${lastN}:${i}`] ? <span className="warn">typed: press Enter in its terminal</span> : <span className="btn pri" onClick={() => typeTurn(lastN, i)}>⤓ Type it in</span>}</span>)}
```

with:

```tsx
      {waitingYou.map(({ x, i }) => {
        const s = sent[`${lastN}:${i}`];
        return <span key={i}>{x.label} · {x.role}{chat.mode === 'debate' ? ` · round ${x.round}` : ''}: {s && s.mode !== 'launch'
          ? <span className="warn">typed: press Enter in its terminal</span>
          : <>{s && <span className="warn">press Enter to start it, then </span>}<span className="btn pri" onClick={() => typeTurn(lastN, i)}>⤓ Type it in{s ? ' again' : ''}</span></>}</span>;
      })}
```

- [ ] **Step 6: Lint and build check**

Run: `npm --prefix web run lint && npm run lint`
Expected: zero findings, no type errors.

- [ ] **Step 7: Commit**

```bash
git add web/src/studio2/api/workspace.ts web/src/studio2/pages/ws/shared.ts web/src/studio2/pages/ws/ChatView.tsx
git commit -m "Web: Kimi is a terminal you drive; launch mode asks for Enter then Type it in again

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Full check, stand-in walkthrough, PR

- [ ] **Step 1: The four checks**

Run: `export PATH=~/.hermes/node/bin:$PATH && bash scripts/check.sh`
Expected: lint, web lint, build (throwaway folder on a branch) and tests all pass.

- [ ] **Step 2: Stand-in walkthrough on SIT (no real Kimi)**

SIT (`scripts/sit.sh`, port 3400, its own data folder) passes the caller's environment through, so start it with the
stand-in typed in place of each owner-driven tool:

```bash
cd "/Users/apurv2793/Claude only/NexusHub"
S="$PWD/scripts/paste-standin.sh"
NEXUSHUB_QWEN_CMD="$S" NEXUSHUB_AGY_CMD="$S" NEXUSHUB_KIMI_CMD="$S" bash scripts/sit.sh kimi-owner-driven
```

Then at http://127.0.0.1:3400: New chat → switch Kimi on → Single → Kimi → a question → Start → ⤓ Type it in → the
terminal shows `'…/paste-standin.sh' -m <model>` → press Enter (stand-in prints `[standin] ready`) → the strip shows
"press Enter to start it, then ⤓ Type it in again" → click it → the pointer is typed → Enter → the tile shows the
stand-in's answer. Ask a follow-up: one Enter.
Expected: both answers picked up by themselves; 2 Enters on the first turn, 1 on the next. Stop SIT with Ctrl-C.

- [ ] **Step 3: Push and open the PR**

```bash
git push -u claude kimi-owner-driven
gh pr create -R apurv2793/NexusHub-Claude --base main --head kimi-owner-driven \
  --title "Kimi becomes owner-driven like Qwen (D-7)" \
  --body "$(cat <<'EOF'
Owner decision D-7 (26 Nov): Kimi Code is driven by the owner like Qwen Code and Antigravity.

- Headless `kimi -p` runs are refused; Kimi stays listed in /cli/tools for its install check and models.
- Kimi gets a chat terminal (only in chats switched on for Kimi).
- Kimi has no start-with-prompt option, so its first turn types `kimi -m <model>` ("launch"), then the one-line pointer.
- Web: Kimi is a terminal tool; the Your-turn strip asks for Enter, then "⤓ Type it in again".
- TERMS-NOTES: Kimi row updated.

Tests: new Kimi rule and launch → pointer tests; existing terminal tests unchanged.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Expected: PR URL printed; CI runs on the 419c runner. Merge and deploy only on the owner's word.

---

## Self-review

- **Spec coverage (D-7):** headless refused (Task 1), terminal + switch (Tasks 1–2), first-turn launch + pointer
  (Task 2), web wording (Task 4), terms note (Task 3), stand-in check for step 1b (Task 5). Old `kimi-cloud` provider
  for the old debate engine and Models "Try" is out of scope: it is already off under `NEXUSHUB_LOCAL_ONLY=true`.
- **Placeholders:** none; every code step shows the code.
- **Names:** `TERM_TOOLS`, `TermTool`, `TurnMode`, `START`, `LAUNCH`, `CMD_ENV`, `deliverTurn` (server);
  `TermToolName`, `TERM`, `isTerm`, `cli.turn` mode `'launch'` (web): used consistently.
