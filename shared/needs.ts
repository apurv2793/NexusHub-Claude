// Phase 10 (HM-2, HM-3, FG-1, owner 25 Nov): the one feed of what waits for the owner. A "stopping" item holds a run
// until the owner acts; everything else is "when you have time". Each has an area for Home's chips (Chats / Projects /
// Models; Settings items show under All only). Pure: server, pages, tests.
import { OWNER_DRIVEN } from './runPlan.ts';

export type Area = 'chats' | 'projects' | 'models' | 'settings';
export type Need = { key: string; stops: boolean; area: Area; at: string | null; title: string; why: string; link: string; chatId?: string; tool?: string };

type A = { role: string; round: number; key: string; label: string; kind: string; state: string; prompt: string | null; sentAt?: string | null; approved?: boolean };
type E = { at: string; answers: A[]; recipeWait?: string | null; reviews?: Record<string, unknown> };
type C = { id: string; title: string; mode: string; scout?: boolean; review?: string; autoSend?: boolean; started?: boolean; projectId: string | null; entries: E[] };

const fin = (a: A) => a.state === 'done' || a.state === 'error';
/** The debate round (1…) the owner must review before the next one starts, if any (same rule as the runner and the chat). */
function reviewDue(c: C, e: E): number | null {
  if (c.mode !== 'debate' || c.review === 'auto') return null;
  const rounds = [...new Set(e.answers.filter((a) => a.role !== 'Judge' && a.role !== 'Score').map((a) => a.round))].sort((x, y) => x - y);
  for (const r of rounds) {
    if (e.reviews?.[r]) continue;
    const mine = e.answers.filter((a) => a.role !== 'Judge' && a.round === r), later = e.answers.filter((a) => a.round > r || a.role === 'Judge');
    if (mine.length && mine.every(fin) && later.length && later.every((a) => a.state === 'pending' || a.state === 'paste')) return r;
    return null;
  }
  return null;
}

/** Turns in the workspace that wait for the owner: a cloud turn of an older chat whose answer is pasted by hand (under
 *  ⋯ on its tile), a recipe waiting for a decision, a debate round waiting for review. All stop their run. */
export function chatNeeds(chats: C[], projects: Array<{ id: string; name: string }>): Need[] {
  const out: Need[] = [];
  // A scouting chat (Toolbelt scouts step 2) is one "when you have time" item of its own, never a stopping one.
  for (const c of chats.filter((x) => !x.scout)) {
    const area: Area = c.projectId && projects.some((p) => p.id === c.projectId) ? 'projects' : 'chats', link = `/chats/c/${c.id}`, base = { stops: true, area, link, chatId: c.id };
    c.entries.forEach((e, n) => {
      const q = `question ${n + 1} · ${c.title}`;
      for (const [i, a] of e.answers.entries()) {
        if (a.state === 'paste' && a.prompt) {
          const who = a.kind === 'you' ? 'Your' : `${OWNER_DRIVEN[a.key] ?? a.label.split(' · ')[0]}'s`;
          out.push({ ...base, tool: a.key, key: `turn_waiting:${c.id}:${n}:${i}`, at: a.sentAt ?? e.at, title: `${who} turn waits for you · ${q}`,
            why: a.kind === 'you' ? 'open the chat and write your answer' : a.sentAt ? 'typed in its terminal: press Enter there, or paste its answer under ⋯ in the chat' : 'older chat: paste its answer under ⋯ in the chat' });
        } else if (a.key === 'cloud:claude' && a.state === 'pending' && a.prompt && !a.approved && !(c.autoSend && c.started)) {
          out.push({ ...base, tool: a.key, key: `claude_send:${c.id}:${n}:${i}`, at: e.at, title: `Claude's turn waits for its answer · ${q}`, why: 'older chat: paste its answer under ⋯ in the chat' });
        }
      }
      if (e.recipeWait) out.push({ ...base, key: `recipe_wait:${c.id}:${n}`, at: e.at, title: `The recipe waits for you · ${q}`, why: e.recipeWait });
      const r = reviewDue(c, e);
      if (r) out.push({ ...base, key: `round_review:${c.id}:${n}:${r}`, at: e.at, title: `Round ${r} is done: review it · ${q}`, why: 'the next round starts after your review' });
    });
  }
  return out;
}

/** Stopping first, each group longest waiting first (no time = last). */
export const sortNeeds = <T extends { stops: boolean; at: string | null }>(xs: T[]) => [...xs].sort((a, b) => Number(b.stops) - Number(a.stops) || (a.at ?? '9').localeCompare(b.at ?? '9'));

export const ALERT_FRESH_MS = 30 * 60_000;
/** Which items go to the phone now: stopping ones only, once each, and only while fresh (an old backlog is remembered,
 *  never sent). `alerted` comes back trimmed to what is still waiting. */
export function needsToAlert<T extends { key: string; stops: boolean; at: string | null }>(items: T[], alerted: string[], now: number): { send: T[]; alerted: string[] } {
  const stopping = items.filter((x) => x.stops);
  const send = stopping.filter((x) => !alerted.includes(x.key) && x.at && now - Date.parse(x.at) <= ALERT_FRESH_MS);
  return { send, alerted: stopping.map((x) => x.key) };
}
