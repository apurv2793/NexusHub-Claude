import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.ts';
import { writeJsonAtomic } from '../modelRegistry.ts';

// Phase 1 (owner-approved design, 26 Nov 2026, §4): every chat has a run folder. workspace.json stays the live index in
// this phase; this module is the only writer of data/runs/<chat>/ and mirrors a chat into plain files after every
// change. Seat folders (s1…sN, judge) are also where CLI runs and terminals work, so two seats of one tool never share
// files. Files written by a tool (prompt, answer) are never overwritten; a fixed capture keeps the original beside it.
export const RUNS_DIR = () => process.env.NEXUSHUB_RUNS_DIR || path.join(ROOT_DIR, 'data', 'runs');
export const RUN_SCHEMA = 1;
const safe = (s: string) => s.replace(/[^\w.-]/g, '_').slice(0, 80);

import { CRITERIA, judgingOf, readScores, SIGN_OFF, totalsLine } from '../../shared/judging.ts';
import { isJudgeTurn } from '../../shared/prompts.ts';
import { attachBlock, type AttachedFile } from '../../shared/projectFiles.ts';
import { passedBlock, type Passed } from '../../shared/projectPlan.ts';
export type RunSlot = { role: string; key: string; label: string; kind: 'cloud' | 'local' | 'you'; model?: string; seat?: string };
export type RunAnswer = { lessons?: Array<{ id: string; text: string }>; seat?: string; role: string; round: number; key: string; label: string; state: string; prompt: string | null; text: string | null; by: string | null; ms: number | null; machine: string | null; error: string | null; kept: boolean; tokens?: number | null; tokensIn?: number | null; tokenSource?: string | null; summary?: { text: string; by: string } | null; restartAt?: string | null };
export type RunChat = { id: string; title: string; mode: string; kimiOn?: boolean; judging?: string; recipe?: { id: string; title: string; label: string }; slots: RunSlot[]; rounds: number; judge: RunSlot | null; createdAt: string; updatedAt: string; entries: Array<{ q: string; files?: AttachedFile[]; passed?: Passed[]; answers: RunAnswer[]; rating?: number | null }> };
export type RunProject = { name: string; goal: string; done: string; rules: string[] } | null;
export type RunManifest = { schema: 1; chatId: string; title: string; mode: string; tier: 'stays-inside' | 'cloud-allowed'; kimiOn: boolean; rounds: number;
  seats: Array<{ id: string; role: string; key: string; label: string; kind: string; model: string | null }>; questions: number; ratings?: Array<number | null>; lessons?: string[]; recipe?: { id: string; title: string; label: string }; createdAt: string; updatedAt: string; migratedFrom?: string };
export class RunError extends Error { constructor(msg: string, public status: number) { super(msg); } }

const SEAT = /^(s\d{1,2}|judge)$/;
export const isSeat = (v: unknown): v is string => typeof v === 'string' && SEAT.test(v);
/** Seat ids: s1…sN for the chat's slots, "judge" for a debate judge. */
export const seatsOf = (c: RunChat) => [...c.slots.map((s, i) => ({ id: s.seat ?? `s${i + 1}`, s })), ...(c.judge ? [{ id: 'judge', s: c.judge }] : [])];
/** The seat an answer belongs to: its own `seat`, else (older chats) the slot with the same key and role. */
export function seatOf(c: RunChat, a: Pick<RunAnswer, 'seat' | 'key' | 'role'>): string {
  if (a.seat) return a.seat;
  if (c.judge && a.role === 'Judge' && c.judge.key === a.key) return 'judge';
  const i = c.slots.findIndex((s) => s.key === a.key && s.role === a.role), j = i >= 0 ? i : c.slots.findIndex((s) => s.key === a.key);
  return j >= 0 ? c.slots[j].seat ?? `s${j + 1}` : 'judge';
}
const TAG: Record<string, string> = { you: 'you', 'cloud:claude': 'claude', 'cloud:alibaba': 'qwen', 'cloud:gemini': 'agy', 'cloud:kimi': 'kimi' };
/** The tool part of a file name (same as the CLI and terminal files): claude, qwen, agy, kimi or local. */
export const toolTag = (key: string) => TAG[key] ?? (key.startsWith('local:') ? 'local' : 'cloud');
/** Same formula as the screen's turnLabel (web/src/studio2/api/workspace.ts): q<n>-r<round>-<role>. */
export const turnLabel = (a: { round: number; role: string }, n: number) => `q${n + 1}-r${a.round}-${a.role.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
export const runFolder = (chatId: string) => path.join(RUNS_DIR(), safe(chatId));
const RUN_FILE = (chatId: string) => path.join(runFolder(chatId), 'run.json');
/** A seat's working folder (created on first use). */
export function seatFolder(chatId: string, seat: string): string {
  if (!isSeat(seat)) throw new RunError('A seat is s1…s99 or judge.', 400);
  const f = path.join(runFolder(chatId), 'seats', seat);
  fs.mkdirSync(f, { recursive: true });
  return f;
}

const put = (f: string, s: string) => { try { if (fs.readFileSync(f, 'utf8') === s) return; } catch { /* new file */ } fs.writeFileSync(f, s); };
const putOnce = (f: string, s: string) => { if (!fs.existsSync(f)) fs.writeFileSync(f, s); };
/** The answer as NexusHub holds it; a different text already on disk (the tool's own, or an older fix) is kept once as .original. */
function putAnswer(f: string, text: string) {
  let cur: string | null = null;
  try { cur = fs.readFileSync(f, 'utf8'); } catch { /* new file */ }
  if (cur !== null && cur.trim() === text.trim()) return;
  const orig = f.replace(/\.answer\.md$/, '.answer.original.md');
  if (cur !== null && !fs.existsSync(orig)) fs.writeFileSync(orig, cur);
  fs.writeFileSync(f, text);
}

/** run.json, refused when missing (404) or damaged (409) with a plain reason. */
export function readRun(chatId: string): RunManifest {
  let raw: string;
  try { raw = fs.readFileSync(RUN_FILE(chatId), 'utf8'); } catch { throw new RunError('This chat has no run folder yet.', 404); }
  let v: unknown;
  try { v = JSON.parse(raw); } catch { throw new RunError("This chat's run.json is damaged (not valid JSON). NexusHub will not use it; the next change to the chat rewrites it and keeps the damaged copy beside it.", 409); }
  const schema = (v as { schema?: unknown } | null)?.schema;
  if (schema !== RUN_SCHEMA) throw new RunError(`This chat's run.json is damaged or from another version (schema ${String(schema)}); NexusHub reads schema ${RUN_SCHEMA}.`, 409);
  return v as RunManifest;
}

/** Mirror one chat into its run folder. Idempotent; never deletes anything. */
export function writeRun(c: RunChat, project: RunProject, staysInside: boolean, extra: Partial<RunManifest> = {}) {
  const dir = runFolder(c.id);
  fs.mkdirSync(dir, { recursive: true });
  let prev: Partial<RunManifest> = {};
  if (fs.existsSync(RUN_FILE(c.id))) {
    try { prev = readRun(c.id); } catch { fs.renameSync(RUN_FILE(c.id), `${RUN_FILE(c.id)}.damaged-${Date.now()}`); }
  }
  const m: RunManifest = {
    schema: 1, chatId: c.id, title: c.title, mode: c.mode, tier: staysInside ? 'stays-inside' : 'cloud-allowed', kimiOn: !!c.kimiOn, rounds: c.rounds,
    seats: seatsOf(c).map(({ id, s }) => ({ id, role: s.role, key: s.key, label: s.label, kind: s.kind, model: s.model ?? null })),
    questions: c.entries.length, ratings: c.entries.map((e) => e.rating ?? null), lessons: [...new Set(c.entries.flatMap((e) => e.answers.flatMap((a) => a.lessons?.map((l) => l.id) ?? [])))], ...(c.recipe ? { recipe: { id: c.recipe.id, title: c.recipe.title, label: c.recipe.label } } : {}), createdAt: c.createdAt, updatedAt: c.updatedAt, ...(prev.migratedFrom ? { migratedFrom: prev.migratedFrom } : {}), ...extra,
  };
  writeJsonAtomic(RUN_FILE(c.id), m);
  if (project) put(path.join(dir, 'brief.md'), `# ${project.name}\n\nGoal: ${project.goal}\n${project.done ? `Done looks like: ${project.done}\n` : ''}${project.rules.length ? `Rules: ${project.rules.join(' · ')}\n` : ''}`);
  c.entries.forEach((e, n) => {
    const q = path.join(dir, `q${String(n + 1).padStart(2, '0')}`);
    fs.mkdirSync(q, { recursive: true });
    put(path.join(q, 'question.md'), `${e.q}\n`);
    if (e.passed?.length) put(path.join(q, 'passed-on.md'), passedBlock(e.passed));
    if (e.files?.length) put(path.join(q, 'attached.md'), `${attachBlock(e.files).trim()}\n`);
    const v = verdictMd(c, e, n);
    if (v) put(path.join(q, 'verdict.md'), v);
    for (const a of e.answers) {
      const seat = seatOf(c, a), base = path.join(seatFolder(c.id, seat), `${safe(turnLabel(a, n))}-${toolTag(a.key)}`);
      if (a.prompt) putOnce(`${base}.prompt.md`, a.prompt);
      if (a.text) putAnswer(`${base}.answer.md`, a.text);
      if (a.summary?.text) put(`${base}.summary.md`, `Summary by ${a.summary.by}:\n\n${a.summary.text}\n`);
      put(`${base}.meta.json`, `${JSON.stringify({ schema: 1, seat, key: a.key, label: a.label, role: a.role, round: a.round, question: n + 1, state: a.state, by: a.by, ms: a.ms, tokens: a.tokens ?? null, tokensIn: a.tokensIn ?? null, tokenSource: a.tokenSource ?? (typeof a.tokens === 'number' ? 'measured' : null), machine: a.machine, error: a.error, kept: !!a.kept, summaryBy: a.summary?.by ?? null, restartAt: a.restartAt ?? null }, null, 2)}\n`);
    }
  });
  const kept = c.entries.flatMap((e, n) => e.answers.filter((a) => a.kept && a.text).map((a) => `## Question ${n + 1} · ${a.label} · ${a.role}\n\n${a.text}\n`));
  put(path.join(dir, 'kept.md'), kept.join('\n'));
}

/** Phase 5b (EC-4 D3): the written verdict of a judged debate question, always kept in the run folder. A judge reply
 *  that does not fit the scoring sheet is written as it came, flagged, and not scored. */
function verdictMd(c: RunChat, e: RunChat['entries'][number], n: number): string | null {
  const j = e.answers.find((a) => a.role === 'Judge' && a.state === 'done' && a.text);
  if (c.mode !== 'debate' || !j) return null;
  const roles = [...new Set(e.answers.filter((a) => !isJudgeTurn(a)).map((a) => a.role))];
  const v = readScores(j.text, roles, true);
  const head = `# Verdict · question ${n + 1}\n\nQuestion: ${e.q}\nJudging: ${judgingOf(c) === 'thorough' ? 'Thorough' : 'Standard'} · judge ${j.label} (${toolTag(j.key)})${typeof j.tokens === 'number' ? ` · ${j.tokens} tokens` : ''}\nYour rating: ${e.rating ? `${'★'.repeat(e.rating)}${'☆'.repeat(5 - e.rating)}` : 'not rated yet'}\n`;
  if (!v) return `${head}\n⚑ The judge's reply did not fit the scoring sheet, so it is not scored. As written:\n\n${j.text}\n`;
  const win = v.winner && v.winner !== 'Draw' ? v.sides[v.winner] : null;
  const table = roles.every((r) => v.sides[r].parts)
    ? `| Criterion (0–25) | ${roles.join(' | ')} |\n|---|${roles.map(() => '---').join('|')}|\n${CRITERIA.map((k, i) => `| ${k} | ${roles.map((r) => v.sides[r].parts?.[i]).join(' | ')} |`).join('\n')}\n| **Total** | ${roles.map((r) => v.sides[r].total).join(' | ')} |\n\n`
    : '';
  const rounds = e.answers.filter((a) => a.role === 'Score' && a.state === 'done').map((a) => {
    const s = readScores(a.text, roles, false);
    return `- Round ${a.round}: ${s ? `${totalsLine(s)}${s.why ? ` — ${s.why}` : ''}` : '⚑ did not fit the scoring sheet'}`;
  });
  return `${head}\nWinner: ${v.winner} · ${totalsLine(v)}${win ? ` · sign-off ${SIGN_OFF}: ${win.total >= SIGN_OFF ? 'met' : 'not met'}` : ''}\n\n${table}## Round by round\n\n${[...rounds, `- Round ${c.rounds} (verdict): ${totalsLine(v)}`].join('\n')}\n\n## Why\n\n${v.why || '—'}\n`;
}

/** Older chats (before run folders): write their run folder once and copy their old CLI task folder into
 *  legacy-cli-tasks/ (copied, never moved or deleted). True when it migrated something. */
export function migrateChat(c: RunChat, project: RunProject, staysInside: boolean, tasksDir: string): boolean {
  if (fs.existsSync(RUN_FILE(c.id))) return false;
  const old = path.join(tasksDir, safe(c.id)), had = fs.existsSync(old);
  writeRun(c, project, staysInside, { migratedFrom: had ? 'workspace.json + data/cli-tasks' : 'workspace.json' });
  if (had) fs.cpSync(old, path.join(runFolder(c.id), 'legacy-cli-tasks'), { recursive: true });
  return true;
}

const plain = (rel: string) => {
  const m = /^seats\/(?:s\d+|judge)\/q(\d+)-r(\d+)-(.+)-[a-z]+\.(prompt|answer|meta)\.(?:md|json)$/.exec(rel);
  if (m) return `Question ${m[1]} · round ${m[2]} · ${m[3]} · ${m[4]}`;
  const q = /^q(\d+)\/(question|verdict|attached|passed-on)\.md$/.exec(rel);
  return q ? `Question ${Number(q[1])} · ${q[2]}` : rel;
};
/** One file of a chat's run folder as text (phase 5e "Open files"). The path must stay inside the folder; links and
 *  folders are refused; 200 KB at most. */
export function readRunFile(chatId: string, rel: string): string {
  readRun(chatId);
  const dir = runFolder(chatId), p = path.resolve(dir, rel);
  if (!rel || path.isAbsolute(rel) || !p.startsWith(dir + path.sep)) throw new RunError('That file is not in this run folder.', 400);
  let st: fs.Stats;
  try { st = fs.lstatSync(p); } catch { throw new RunError('No such file.', 404); }
  if (!st.isFile()) throw new RunError('No such file.', 404);
  if (st.size > 200_000) throw new RunError('That file is too big to show here (over 200 KB); open the folder instead.', 413);
  return fs.readFileSync(p, 'utf8');
}
/** Every file in a chat's run folder with a plain name (the 📁 Run folder panel, phase 5). */
export function runFiles(chatId: string): Array<{ path: string; name: string; bytes: number }> {
  readRun(chatId);
  const dir = runFolder(chatId), out: Array<{ path: string; name: string; bytes: number }> = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const rel = path.relative(dir, p).split(path.sep).join('/'); out.push({ path: rel, name: plain(rel), bytes: fs.statSync(p).size }); }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
