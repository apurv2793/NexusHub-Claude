import type { FleetLoad, RegisterModel, ServiceOverview } from '@/lib/api';
import type { Answer, Chat, ChatSummary, CliTool, Listing, Mode, Project, Slot } from '../../api/workspace';

// Workspace helpers shared by the side rail, the New chat launcher, the chat and project screens.
export interface AI { key: string; n: string; k: 'cloud' | 'local'; c: string; note: string; dis?: string; provider?: string; model?: string; machine?: string; models?: string[] }
export const MODES: Record<Mode, { l: string; ic: string; d: string; min: number; max: number; view: string }> = {
  single: { l: 'Single', ic: '◉', d: 'one AI', min: 1, max: 1, view: 'Notebook' },
  duel: { l: 'Duel', ic: '⇆', d: '2 side by side', min: 2, max: 2, view: 'Lanes' },
  debate: { l: 'Debate', ic: '⚔', d: 'turns, N rounds', min: 2, max: 4, view: 'Mondrian' },
  all: { l: 'Ask all', ic: '✶', d: '3–5 at once', min: 3, max: 5, view: 'Mondrian' },
  recipe: { l: 'Recipe', ic: '⛓', d: 'chain in order', min: 2, max: 4, view: 'Stages' },
};
export const ROLES: Partial<Record<Mode, string[]>> = { single: ['AI'], duel: ['A', 'B'], recipe: ['Draft', 'Review', 'Check', 'Polish'] };
export const icn = (k: string) => (k === 'cloud' ? '☁' : k === 'local' ? '⌂' : '●');
/** Owner's always-on rules (spec: New project › Space & rules). */
export const HOUSE_RULES = ['Paper money only', 'No paid APIs without scope', 'Keys in files only', 'Never touch YUGA models', 'Downloads need your OK'];

const isYuga = (m: RegisterModel) => !!m.roleLock?.some((u) => u.startsWith('yuga.')) || /koinon|yuga/i.test(m.id);
/** Every AI the launcher can offer: the subscription CLIs (piece 3: Claude, Gemini, Kimi answer through their CLI;
 *  Qwen Code is a terminal you drive) and live local models. Each cloud AI lists the models its own CLI offers. */
export function aiList(reg: RegisterModel[], fleet: FleetLoad | null, tools: CliTool[] | null, lanes: Record<'qwen' | 'agy', string[]> | null): AI[] {
  const t = (name: string) => tools?.find((x) => x.tool === name);
  const viaCli = (name: string, a: Omit<AI, 'note' | 'models'>): AI => {
    const x = t(name);
    return { ...a, note: x?.installed ? 'answers in its CLI' : '—', models: x?.models ?? [], dis: tools && !x?.installed ? `${name} CLI is not installed` : undefined };
  };
  const cloud: AI[] = [
    viaCli('claude', { key: 'cloud:claude', n: 'Claude', k: 'cloud', c: '#ff9a5a' }),
    { key: 'cloud:alibaba', n: 'Qwen · Alibaba', k: 'cloud', c: '#ffd15a', note: 'you press Enter', models: lanes?.qwen ?? [] },
    // Gemini CLI stopped serving personal accounts (June 2026): Gemini now comes through Antigravity, driven by you.
    { key: 'cloud:gemini', n: 'Gemini · Antigravity', k: 'cloud', c: '#6fb6ff', note: 'you press Enter', models: lanes?.agy ?? [] },
    { ...viaCli('kimi', { key: 'cloud:kimi', n: 'Kimi', k: 'cloud', c: '#3fe0d0' }), note: 'off · switch on per chat' },
  ];
  const online = (p: string) => fleet?.machines.find((x) => x.providerId === p)?.online ?? true;
  const local = reg.filter((m) => !isYuga(m) && m.status === 'live' && m.where.length > 0).map((m): AI => {
    const w = m.where.find((x) => x.loaded) ?? m.where[0], machine = w.provider.includes('419c') ? '419c' : w.provider.includes('macbook') ? 'Mac' : w.provider;
    return { key: `local:${w.provider}/${w.model}`, n: m.label, k: 'local', c: machine === 'Mac' ? '#9be7ff' : '#5affc0', provider: w.provider, model: w.model, machine,
      note: `${machine} · ${w.loaded ? 'loaded' : 'not loaded'}`, dis: online(w.provider) ? undefined : `${machine} is not answering` };
  }).sort((a, b) => Number(b.note.endsWith(' loaded')) - Number(a.note.endsWith(' loaded')));
  return [...cloud, ...local.slice(0, 6)];
}
export const slotOf = (a: AI, role: string, model?: string): Slot => ({ role, key: a.key, label: model ? `${a.n} · ${model.replace(/^.*\//, '')}` : a.n, kind: a.k, ...(model ? { model } : {}) });

/** Products (spec: Manifold, Greyspace, CineForge, SIDESHOW) from what NexusHub serves. YUGA is never shown. */
export function productsOf(services: ServiceOverview[]): Array<{ name: string; services: number }> {
  const P: Record<string, string> = { manifold: 'Manifold', greyspace: 'Greyspace', sideshow: 'SIDESHOW' };
  const m = new Map<string, number>();
  for (const s of services) {
    if (/yuga/i.test(s.id)) continue;
    const name = /cineforge/i.test(s.notes ?? '') ? 'CineForge' : P[s.id.split('.')[0]];
    if (name) m.set(name, (m.get(name) ?? 0) + 1);
  }
  return [...m].map(([name, services]) => ({ name, services }));
}

export const ago = (iso: string, now: number) => {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  return s < 90 ? 'now' : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : new Date(iso).toLocaleDateString('en-GB', { weekday: 'short' });
};
export const threadsOf = (l: Listing, p: Project) => l.chats.filter((c) => c.projectId === p.id);
export const briefOf = (p: Project | null | undefined) => (p ? `Background (project "${p.name}"): goal: ${p.goal || '—'}${p.done ? ` · done looks like: ${p.done}` : ''}${p.rules.length ? ` · rules: ${p.rules.join('; ')}` : ''}\n` : '');
const cut = (s: string | null, n: number) => (!s ? '' : s.length > n ? `${s.slice(0, n)}…` : s);

/** The prompt for one answer spot: the question, the run type's rules and what the other AIs said (spec: Paste flow 1). */
export function promptFor(chat: Chat, n: number, i: number, project?: Project | null): string {
  const e = chat.entries[n], a = e.answers[i], before = e.answers.slice(0, i).filter((x) => x.state === 'done');
  const earlier = chat.entries.slice(Math.max(0, n - 2), n).map((x) => `Earlier Q: ${cut(x.q, 300)}\nEarlier answer: ${cut(x.answers.find((y) => y.kept && y.text)?.text ?? x.answers.find((y) => y.text)?.text ?? '—', 500)}`).join('\n');
  const head = briefOf(project) + (earlier ? `${earlier}\n` : '');
  let body: string;
  if (chat.mode === 'duel') body = `[Duel · you are ${a.role}] ${e.q}`;
  else if (chat.mode === 'debate' && a.role === 'Judge') body = `[Debate · you are the judge]\nQuestion: ${e.q}\n${before.map((x) => `${x.role} (round ${x.round}, ${x.label}): ${cut(x.text, 500)}`).join('\n')}\nSay which side wins and why. Under 120 words.`;
  else if (chat.mode === 'debate') {
    const other = before.filter((x) => x.role !== a.role).pop();
    body = `[Debate · ${a.role} · round ${a.round} of ${chat.rounds}]\nQuestion: ${e.q}\n${other ? `${other.label} (${other.role}) said: "${cut(other.text, 700)}"\nReply to that point.` : `Open the case ${a.role === 'For' ? 'for' : 'against'}.`} Under 150 words.`;
  } else if (chat.mode === 'recipe') {
    const prev = before.pop();
    body = `[Recipe · stage ${i + 1} of ${e.answers.length}: ${a.role}]\nQuestion: ${e.q}\n${prev ? `The ${prev.role} stage wrote:\n${cut(prev.text, 1500)}\n` : ''}Do the ${a.role} step.`;
  } else body = e.q;
  return (head + body).slice(-4000);
}
/** Debate and Recipe answers wait for the ones before them; the others run side by side. */
export const chained = (m: Mode) => m === 'debate' || m === 'recipe';
export const ready = (chat: Chat, n: number, i: number) => !chained(chat.mode) || chat.entries[n].answers.slice(0, i).every((x) => x.state === 'done');
export const status = (a: Answer) => (a.state === 'done' ? '▶' : a.state === 'paste' ? '⧗' : a.state === 'error' ? '✕' : '○');
export type { Chat, ChatSummary, Listing, Project };
