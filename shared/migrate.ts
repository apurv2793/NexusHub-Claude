import type { Block, Recipe } from './engine.ts';
import type { RecipeBody } from './recipes.ts';

// Chat redesign phase 3 (spec §3, §6): the old recipes become block chains. A Recipe studio recipe (and every old
// team template, which the studio reads as a straight "hands on" chain) converts when it is a straight line; one with
// branches, score conditions or send-back loops stays in the Recipe studio and says why (none exist on 5 Dec).
export const AI_OF: Record<string, string> = { 'cloud:claude': 'claude-code', 'cloud:alibaba': 'qwen', 'cloud:gemini': 'agy', 'cloud:kimi': 'kimi' };
/** A studio AI key as a recipe "who": a dock provider id, the owner, or local:<model>. */
export const whoOf = (ai: string) => AI_OF[ai] ?? (ai === 'you' ? 'owner' : ai ? `local:${ai}` : '');

export function fromStudio(id: string, version: number, b: RecipeBody): Recipe | { problem: string } {
  const st = b.stages.filter((s) => s.kind !== 'note');
  if (!st.length) return { problem: 'It has no stages.' };
  if (st.some((s) => s.kind === 'tool')) return { problem: 'It has a tool stage; those do not run in chats.' };
  if (b.links.some((l) => l.when || l.kind === 'yes' || l.kind === 'no' || l.kind === 'send back') || st.some((s) => s.kind === 'decision')) return { problem: 'It has branches, conditions or loops; it stays in the Recipe studio.' };
  // A straight line: each stage hands on to at most one, and one stage starts it.
  const next = new Map<string, string>(), into = new Set<string>();
  for (const l of b.links) { if (next.has(l.from)) return { problem: 'A stage hands on to two stages; it stays in the Recipe studio.' }; next.set(l.from, l.to); into.add(l.to); }
  const starts = st.filter((s) => !into.has(s.id));
  if (starts.length !== 1) return { problem: 'It does not form one line of stages; it stays in the Recipe studio.' };
  const order: typeof st = [];
  for (let cur: string | undefined = starts[0].id; cur && order.length <= st.length; cur = next.get(cur)) { const s = st.find((x) => x.id === cur); if (s) order.push(s); }
  if (order.length !== st.length) return { problem: 'Some stages are not on the line; it stays in the Recipe studio.' };
  const blocks: Block[] = order.map((s, i) => {
    const who = whoOf(s.kind === 'merge' && !s.ai ? '' : s.ai);
    const title = (s.name || `Stage ${i + 1}`).slice(0, 60), bid = `s${i + 1}`;
    if (s.kind === 'you' || who === 'owner') return { id: bid, kind: 'pause', title, task: s.prompt?.trim() || `Your turn: ${s.role || title}.` };
    const task = [s.role ? `You are the ${s.role}.` : '', s.prompt?.trim() || '', s.gets ? `You get: ${s.gets}.` : '', s.handsOn ? `Hand on: ${s.handsOn}.` : ''].filter(Boolean).join('\n');
    return { id: bid, kind: 'ask', title, ...(who ? { who: [who] } : {}), sees: i === 0 ? ['question'] : s.kind === 'merge' ? ['all'] : ['last'], ...(task ? { task } : {}) };
  });
  return { id, name: b.title || id, version, blocks };
}

/** A saved new-chat template (mode + seats) as a built-in recipe with its AIs. */
export function fromChatTemplate(t: { name: string; mode: string; seats?: Array<{ key: string }> }): { recipeId: string; ais: string[] } | { problem: string } {
  const recipeId = { single: 'single', duel: 'duel', debate: 'debate', all: 'ask-all' }[t.mode];
  if (!recipeId) return { problem: `"${t.name}" runs a recipe: open that recipe instead.` };
  const ais = (t.seats ?? []).map((s) => (s.key.startsWith('local:') ? s.key : AI_OF[s.key] ?? '')).filter(Boolean);
  return { recipeId, ais };
}
