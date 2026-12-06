import { useEffect, useState } from 'react';
import { defaultsApi } from '../../api/workspace';
import { RECOMMENDED, type Defaults } from '../../../../../shared/defaults.ts';
import { LOCAL_ONLY_PRODUCTS } from '../../../../../shared/runPlan.ts';
import { PRODUCT_LIST, servesProduct } from '../../../../../shared/products.ts';
import type { FleetLoad, RegisterModel, ServiceOverview } from '@/lib/api';
import type { Answer, Chat, ChatSummary, CliTool, Listing, Mode, Project, Slot } from '../../api/workspace';

// Workspace helpers shared by the side rail, the New chat launcher, the chat and project screens.
export interface AI { key: string; n: string; k: 'cloud' | 'local'; c: string; note: string; dis?: string; away?: string; provider?: string; model?: string; machine?: string; models?: string[] }
export const MODES: Record<Mode, { l: string; ic: string; d: string; min: number; max: number; view: string }> = {
  single: { l: 'Single', ic: '◉', d: 'one AI', min: 1, max: 1, view: 'Notebook' },
  duel: { l: 'Duel', ic: '⇆', d: '2 side by side', min: 2, max: 2, view: 'Lanes' },
  debate: { l: 'Debate', ic: '⚔', d: 'turns, N rounds', min: 2, max: 4, view: 'Mondrian' },
  all: { l: 'Ask all', ic: '✶', d: '3 or more at once', min: 3, max: Infinity, view: 'Mondrian' },
  recipe: { l: 'Recipe', ic: '⛓', d: 'chain in order', min: 2, max: 4, view: 'Stages' },
};
/** Chat redesign: a chat run by the blocks engine has a recipe instead of a mode. */
export const modeOf = (m: Mode | 'blocks') => (m === 'blocks' ? { l: 'Recipe', ic: '▤', d: 'blocks', min: 1, max: 8, view: 'Run' } : MODES[m]);
export const ROLES: Partial<Record<Mode, string[]>> = { single: ['AI'], duel: ['A', 'B'], recipe: ['Draft', 'Review', 'Check', 'Polish'] };
export const icn = (k: string) => (k === 'cloud' ? '☁' : k === 'local' ? '⌂' : '●');
/** Owner's always-on rules (spec: New project › Space & rules). */
export const HOUSE_RULES = ['Paper money only', 'No paid APIs without scope', 'Keys in files only', 'Never touch YUGA models', 'Downloads need your OK'];

const isYuga = (m: RegisterModel) => !!m.roleLock?.some((u) => u.startsWith('yuga.')) || /koinon|yuga/i.test(m.id);
/** Every AI the launcher can offer: the subscription CLIs (piece 3: Claude answers through its CLI; Qwen Code,
 *  Antigravity and Kimi are terminals you drive) and live local models. Each cloud AI lists the models its own CLI offers. */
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
    // Phase 8c (MD-3 A): Antigravity also serves Claude and GPT-OSS models; a seat reads "Antigravity · <model>".
    { key: 'cloud:gemini', n: 'Antigravity', k: 'cloud', c: '#6fb6ff', note: 'you press Enter · Gemini, Claude, GPT-OSS', models: lanes?.agy ?? [] },
    { ...viaCli('kimi', { key: 'cloud:kimi', n: 'Kimi', k: 'cloud', c: '#3fe0d0' }), note: 'you press Enter · switch on per chat' },
  ];
  const online = (p: string) => fleet?.machines.find((x) => x.providerId === p)?.online ?? true;
  // Owner (6 Dec): models on trial (candidate) take part in chats too, marked "on trial". A model with thinking levels
  // has one register row per level; a chat seat runs the model itself, so it is listed once.
  const local = reg.filter((m) => !isYuga(m) && (m.status === 'live' || m.status === 'candidate') && m.where.length > 0).map((m): AI => {
    const w = m.where.find((x) => x.loaded) ?? m.where[0], machine = w.provider.includes('419c') ? '419c' : w.provider.includes('macbook') ? 'Mac' : w.provider;
    return { key: `local:${w.provider}/${w.model}`, n: m.label.replace(/ · (high|medium|low)$/, ''), k: 'local', c: machine === 'Mac' ? '#9be7ff' : '#5affc0', provider: w.provider, model: w.model, machine,
      note: `${machine} · ${w.loaded ? 'loaded' : 'not loaded'}${m.status === 'candidate' ? ' · on trial' : ''}`,
      // Owner (6 Dec): local models take part however slow their machine is: an away machine's model can still be
      // picked; its turn waits in the machine's line until the machine answers.
      ...(online(w.provider) ? {} : { away: `${machine} slow or away: its turns wait` }) };
  }).sort((a, b) => Number(b.note.includes('· loaded')) - Number(a.note.includes('· loaded')));
  return [...cloud, ...local.filter((a, i) => local.findIndex((b) => b.key === a.key) === i).slice(0, 8)];
}
/** The AIs a planned thread's team is picked from. Kimi is switched on per chat; a project that stays inside has local AIs only. */
export const teamChoice = (p: Project, ais: AI[]) => ais.filter((a) => a.key !== 'cloud:kimi' && !(p.staysInside || (p.product && LOCAL_ONLY_PRODUCTS.includes(p.product)) ? a.k === 'cloud' : false));
/** Who a planning session asks (§7): the project's team; without one, the local AIs New chat's quick pick would take. */
export function sessionTeam(p: Project, ais: AI[]): { team: Slot[]; left: string[]; modes: Array<'single' | 'duel' | 'debate' | 'all'>; local: Slot | null } {
  const can = teamChoice(p, ais).filter((a) => !a.dis), locals = can.filter((a) => a.k === 'local');
  const find = (t: Slot) => can.find((a) => a.key === t.key), slot = (a: AI, model?: string) => slotOf(a, 'AI', model ?? a.models?.[0]);
  const team = p.team.length ? p.team.flatMap((t) => { const a = find(t); return a ? [slot(a, t.model)] : []; }) : locals.slice(0, 2).map((a) => slot(a));
  return { team, left: p.team.filter((t) => !find(t)).map((t) => t.label), modes: (['single', 'duel', 'debate', 'all'] as const).filter((m) => (p.team.length ? team.length : can.length) >= MODES[m].min), local: locals[0] ? slot(locals[0]) : null };
}
export const slotOf = (a: AI, role: string, model?: string): Slot => ({ role, key: a.key, label: model ? `${a.n} · ${model.replace(/^.*\//, '')}` : a.n, kind: a.k, ...(model ? { model } : {}) });

/** Phase 9: every product on the one list (shared/products.ts), with how many NexusHub services it uses (0 for a new
 *  one like Ashbound). YUGA is never a product. */
export function productsOf(services: ServiceOverview[]): Array<{ name: string; services: number }> {
  return PRODUCT_LIST.map((p) => ({ name: p.name, services: services.filter((s) => servesProduct(p, s)).length }));
}

export const ago = (iso: string, now: number) => {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  return s < 90 ? 'now' : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : new Date(iso).toLocaleDateString('en-GB', { weekday: 'short' });
};
export const threadsOf = (l: Listing, p: Project) => l.chats.filter((c) => c.projectId === p.id);
export { briefOf, chained, isJudgeTurn, promptFor, ready } from '../../../../../shared/prompts.ts';
export { CRITERIA, readScores, SIGN_OFF, totalsLine } from '../../../../../shared/judging.ts';
export const status = (a: Answer) => (a.state === 'done' ? '▶' : a.state === 'paste' ? '⧗' : a.state === 'error' ? '✕' : '○');
export type { Chat, ChatSummary, Listing, Project };

// Phase 5f (ST-4 A): "Your defaults", fetched once per page load (null until it arrives; recommended if it fails).
let defaultsOnce: Promise<Defaults> | null = null;
export function useDefaults(): Defaults | null {
  const [d, setD] = useState<Defaults | null>(null);
  useEffect(() => {
    let live = true;
    (defaultsOnce ??= defaultsApi.get().then((r) => r.defaults).catch(() => { defaultsOnce = null; return RECOMMENDED; })).then((x) => { if (live) setD(x); });
    return () => { live = false; };
  }, []);
  return d;
}
export { entersOwed, OWNER_DRIVEN, staysInside } from '../../../../../shared/runPlan.ts';
export { compareRows, runRows, starsText, timeText, tokensText, type RunRow } from '../../../../../shared/history.ts';
export { ownerStage, runnable } from '../../../../../shared/recipeRun.ts';
