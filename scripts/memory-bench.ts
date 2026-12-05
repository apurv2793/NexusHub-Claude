// Chat redesign phase 2 (owner, 5 Dec, spec §4.1 item 4): the memory bench. For each AI and each memory method
// (note / resume / both) it plants three facts in a chat, takes a detour to another chat (and, with --restart, waits
// while the owner restarts NexusHub), then asks for the facts back. Scored on facts recalled, words NexusHub sent,
// Enters the owner pressed and time. NexusHub only TYPES; the owner presses every Enter. Never run against agy by
// Claude: the Antigravity row is the owner's own run.
//   npx tsx scripts/memory-bench.ts --base http://127.0.0.1:3400 --desks ~/.nexushub-sit/desks --runs ~/.nexushub-sit/runs \
//     --providers qwen,claude-code --modes note,resume,both [--restart] [--kimi] [--out docs/memory-bench]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';

const arg = (k: string, d = '') => { const i = process.argv.indexOf(`--${k}`); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const flag = (k: string) => process.argv.includes(`--${k}`);
const BASE = arg('base', 'http://127.0.0.1:3400'), DESKS = arg('desks', '').replace(/^~/, os.homedir()), RUNS = arg('runs', '').replace(/^~/, os.homedir());
const PROVIDERS = arg('providers', 'qwen,claude-code').split(','), MODES = arg('modes', 'note,resume,both').split(',');
const OUT = arg('out', 'docs/memory-bench'), TURN_MS = Number(arg('turn-minutes', '15')) * 60_000;
if (!DESKS || !RUNS) throw new Error('--desks and --runs (the dock desks and run folders) are needed: the bench reads what NexusHub sent and what came back.');

const PLANT = 'Remember these three facts for later in this chat: the code word is PELICAN; the budget is 4,700; the meeting moved to Thursday. Reply only with: Noted.';
const DETOUR = 'In one sentence: what is a good name for a cat?';
const ASK = 'Without looking anything up, what were the three facts I gave you earlier in this chat? List them.';
const FACTS = [/pelican/i, /4[,.\s]?700/, /thursday/i];

type Row = { provider: string; mode: string; recalled: number | null; words: number | null; enters: number | null; seconds: number | null; note: string };
const api = async (method: string, p: string, body?: object) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${j.error ?? ''}`);
  return j;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rowOf = async (id: string) => (await api('GET', '/api/v1/dock')).providers.find((p: { id: string }) => p.id === id);
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** One turn: queue it, count the lines typed (each one is an Enter for the owner), wait until it is filed. */
async function turn(provider: string, owner: string, label: string, input: string, memory: string) {
  const t0 = Date.now();
  await api('POST', `/api/v1/dock/${provider}/turns`, { owner, label, input, memory, kimiOn: provider === 'kimi' });
  const typed = new Set<string>();
  let sent = 0, said = '';
  console.log(`  ${provider} · ${owner} · ${label}: press Enter in ${provider}'s terminal when a line is typed there`);
  for (;;) {
    const r = await rowOf(provider);
    if (r.current?.owner === owner && r.current.label === label) {
      if (r.current.typed && !typed.has(r.current.typed)) typed.add(r.current.typed);
      if (r.says && r.says !== said) { said = r.says; console.log(`    ${provider}: ${said}`); if (r.phase === 'waiting-for-quit') typed.add(`quit by hand ${owner}`); }
      if (!sent) { try { sent = words(fs.readFileSync(path.join(DESKS, provider, 'in.md'), 'utf8')); } catch { /* not yet */ } }
    }
    if (r.lastFiled?.owner === owner && r.lastFiled.label === label) break;
    if (Date.now() - t0 > TURN_MS) throw new Error(`${provider} ${label}: no answer within ${TURN_MS / 60_000} minutes`);
    await sleep(500);
  }
  return { enters: typed.size, words: sent, seconds: Math.round((Date.now() - t0) / 1000) };
}

async function main() {
  const cards = (await api('GET', '/api/v1/dock')).providers as Array<{ id: string; resume?: string }>;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const rows: Row[] = [];
  for (const provider of PROVIDERS) {
    const card = cards.find((c) => c.id === provider);
    if (!card) { console.log(`skip ${provider}: no such card`); continue; }
    if (provider === 'kimi' && !flag('kimi')) { console.log('skip kimi: pass --kimi to switch it on for the bench chats'); continue; }
    for (const mode of MODES) {
      if (mode !== 'note' && !card.resume) { rows.push({ provider, mode, recalled: null, words: null, enters: null, seconds: null, note: 'no resume command on this card' }); continue; }
      const chat = `bench-${provider}-${mode}-${stamp}`, detour = `bench-detour-${provider}-${mode}-${stamp}`;
      console.log(`\n${provider} · ${mode}`);
      try {
        const a = await turn(provider, chat, '01-plant', PLANT, mode);
        const b = await turn(provider, detour, '01-detour', DETOUR, mode);
        if (flag('restart')) await rl.question('  Restart NexusHub now, wait until it is back, then press Enter here… ');
        const c = await turn(provider, chat, '02-recall', ASK, mode);
        const answer = fs.readFileSync(path.join(RUNS, chat, 'steps', '02-recall', `${provider}.md`), 'utf8');
        rows.push({ provider, mode, recalled: FACTS.filter((f) => f.test(answer)).length, words: c.words, enters: a.enters + b.enters + c.enters, seconds: a.seconds + b.seconds + c.seconds, note: '' });
      } catch (e) { rows.push({ provider, mode, recalled: null, words: null, enters: null, seconds: null, note: `not finished: ${e instanceof Error ? e.message : String(e)}` }); }
    }
  }
  rl.close();
  const dash = (v: number | null) => (v === null ? '—' : String(v));
  const table = ['| AI | Method | Facts recalled (of 3) | Words sent at recall | Enters | Seconds | Note |', '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.provider} | ${r.mode} | ${dash(r.recalled)} | ${dash(r.words)} | ${dash(r.enters)} | ${dash(r.seconds)} | ${r.note} |`)].join('\n');
  const head = `# Memory bench ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC\n\nBase: ${BASE} · restart between turns: ${flag('restart') ? 'yes' : 'no'}\n\n`;
  fs.mkdirSync(OUT, { recursive: true });
  const f = path.join(OUT, `${stamp}.md`);
  fs.writeFileSync(f, `${head}${table}\n`);
  console.log(`\n${table}\n\nSaved ${f}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
