import { memoryApi, type LessonView } from '../../api/memory';
import { modelOf as lessonModel } from '../../../../../shared/memory.ts';
import { agyFamilies } from '../../../../../shared/runPlan.ts';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { recipesApi, type RecipeRow } from '../../api/recipes';
import type { Stage } from '../../../../../shared/recipes.ts';
import { useNavigate } from 'react-router';
import { req, type FleetLoad } from '@/lib/api';
import { ws, type Chat, type Mode, type Slot } from '../../api/workspace';
import { Top } from '../../frame';
import { pf, toSend, type Picked } from '../../api/projectFiles';
import { AttachTray, ListNote, ProjectFiles } from './ProjectFiles';
import { plan as planApi } from '../../api/projectPlan';
import { PassOn } from './Plan';
import { overBy, type Passed, type PlanCard } from '../../../../../shared/projectPlan.ts';
import type { ChatTemplate, TemplateSeat, TemplateSetup } from '../../../../../shared/chatTemplates.ts';
import { entersOwed, icn, MODES, ownerStage, ROLES, runnable, useDefaults, slotOf, staysInside, type AI, type Project } from './shared';

// New chat (spec: New chat FINAL; mockup new-chat-final.html, R2a): the L3 Mondrian launcher, the step rail whose
// current tile grows, and the "You'll run" line. Cloud on top, local below; unavailable AIs are greyed with the reason.
type TbRow = { id: string; name: string; kind: string | null; state: string; permission: 'ask' | 'auto' | 'off'; health: { light: string; why: string | null }; keyPresent: boolean | null; reaches: string | null; launch?: unknown };
const YOU: AI = { key: 'you', n: 'You', k: 'cloud', c: '#ff3df2', note: 'you decide' };
const STEPS: Array<[string, string]> = [['Compose', 'pick AIs and the run type'], ['Roles & extras', 'who does what'], ['Ask & start', 'your question']];
const TIT = ['Compose your run', 'Who does what?', 'Ask your question'];
const u = (n: number) => `calc(${n} * 100cqw / 616)`; // mockup viewBox units → container width
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ position: 'absolute', left: `${((x - 3.5 - 52) / 616) * 100}%`, top: `${((y - 3.5 - 2) / 316) * 100}%`, width: `${((w + 7) / 616) * 100}%`, height: `${((h + 7) / 316) * 100}%`, border: `${u(7)} solid #000`, boxSizing: 'border-box' });
const CLOUD_R: Record<string, number[]> = { 'cloud:claude': [60, 10, 190, 110], 'cloud:alibaba': [250, 10, 170, 70], 'cloud:gemini': [420, 10, 120, 70], 'cloud:kimi': [540, 10, 120, 110] };
const FILL = [[250, 80, 170, 40, '#0a1b26'], [420, 80, 120, 40, '#0d2230'], [60, 120, 190, 80, '#071520'], [470, 120, 190, 80, '#0b1e2a']] as const;

/** Phase 5d (NC-2): one seat per row: a tool, its model and its role; the same tool can sit more than once. */
type Seat = { key: string; model?: string; role?: string; stage?: string };
/** Phase 6a (NC-4, RC-4): the recipe this chat will run, and which version. */
type RecipePick = { id: string; title: string; label: string; draft: boolean; stages: Stage[] };
const STAYS_TAG = 'stays inside';

export function Launcher({ ais: all, fleet, project, initialQ, initialRecipe, card, onStart }: { ais: AI[]; fleet: FleetLoad | null; project?: Project; /** Project extras step 2: the planned thread this chat starts. */ card?: PlanCard; initialQ?: string; initialRecipe?: { id: string; draft: boolean }; onStart: (c: Chat) => void }) {
  const nav = useNavigate();
  // NC-3: in a project that stays inside NexusHub, cloud blocks stay visible but greyed, with the reason.
  const stays = staysInside(project);
  const ais = stays ? all.map((a) => (a.k === 'cloud' ? { ...a, dis: STAYS_TAG } : a)) : all;
  const ok0 = ais.filter((a) => !a.dis);
  const first = ok0.find((a) => a.k === 'local') ?? ok0[0];
  const planTeam = card?.team.length ? card.team : project?.team ?? [], fromProject = planTeam.map((t) => t.key).filter((k) => ok0.some((a) => a.key === k));
  const missing = card ? planTeam.filter((t) => !ok0.some((a) => a.key === t.key)).map((t) => t.label) : [];
  const init0 = fromProject.length ? fromProject : first ? [first.key] : [];
  const init = card?.mode && !card.team.length ? init0.slice(0, MODES[card.mode].max) : init0; // the project's team may be bigger than the card's run type takes
  const fit = (m: Mode, n: number) => n >= MODES[m].min && n <= MODES[m].max;
  const [seats, setSeats] = useState<Seat[]>(init.map((key) => ({ key })));
  const picked = seats.map((s) => s.key);
  const [mode, setModeS] = useState<Mode>(project && fit(card?.mode ?? project.runType, init.length) ? card?.mode ?? project.runType : init.length === 1 ? 'single' : init.length === 2 ? 'duel' : 'all');
  const [judge, setJudge] = useState('you');
  const [rounds, setRounds] = useState(3);
  const [step, setStep] = useState(1);
  const [q, setQ] = useState(card?.goal ?? initialQ ?? '');
  // What the planned thread is given: everything found, less what the owner unticked.
  const [give, setGive] = useState<Passed[] | null>(null), [noGive, setNoGive] = useState<string[]>([]), [look, setLook] = useState(0), passed = (give ?? []).filter((x) => !noGive.includes(`${x.chatId}:${x.n}:${x.i}`));
  const [typeOpen, setTypeOpen] = useState(false);
  const [err, setErr] = useState('');
  // Project extras step 1: files going with the question, by project (a chat outside a project has none).
  const [att, setAtt] = useState<Record<string, Picked[]>>({}), files = project ? att[project.id] ?? [] : [], setFiles = (x: Picked[]) => project && setAtt((o) => ({ ...o, [project.id]: x }));
  const [starting, setStarting] = useState(false);
  // Piece 3 (owner, 23 Nov): pick each CLI's model here; Kimi only when switched on for this chat; CLI prompts wait
  // for your review unless "send automatically" is chosen (then a Ready check comes first).
  const [models, setModels] = useState<Record<string, string>>({});
  const [kimiOn, setKimiOn] = useState(false);
  // NC-1 v3: this chat's choices on the Before-you-start card, starting from Your defaults (phase 5f).
  // Your own pick on the card, else the default.
  const defaults = useDefaults();
  // Phase 6a (NC-4): Recipe lists the published recipes; picking one fills the seats from its stages (AIs changeable).
  const [rcp, setRcp] = useState<RecipePick | null>(null);
  // Phase 7a (PJ-5): the lessons kept for these AIs (and this recipe) are always on the card.
  const [kept, setKept] = useState<LessonView[]>([]);
  useEffect(() => { let live = true; memoryApi.list().then((r) => { if (live) setKept(r.lessons); }, () => undefined); return () => { live = false; }; }, []);
  const [rows, setRows] = useState<RecipeRow[] | null>(null);
  const loadRows = () => recipesApi.list().then((r) => setRows(r.recipes.filter((x) => x.status === 'published')), (e) => { setRows([]); setErr(`Recipes could not be loaded: ${e instanceof Error ? e.message : String(e)}`); });
  const keyFor = (s: Stage) => (ownerStage(s) ? 'you' : s.ai.startsWith('cloud:') ? s.ai : all.find((a) => a.k === 'local' && !a.dis && (a.model === s.ai || a.key.endsWith(`/${s.ai}`)))?.key ?? '');
  const pickRecipe = async (id: string, draft = false, over?: TemplateSeat[]) => {
    try {
      const { recipe: r } = await recipesApi.get(id);
      const label = draft ? `${r.draft ? `v${r.published}.${r.draft}` : `v${r.published}`} draft (test run)` : `v${r.published} · published`;
      const body = draft || r.draft === 0 ? r : [...r.versions].reverse().find((v) => v.label === label)?.body ?? r;
      const st = runnable(body);
      // A saved template's own AI per stage wins when it still has one seat per stage.
      const next = st.map((s, i): Seat => ({ key: over?.length === st.length ? over[i].key : keyFor(s), model: over?.length === st.length ? over[i].model : undefined, role: (s.name || s.role || 'Stage').slice(0, 30), stage: s.id }));
      const gone = st.filter((_, i) => !next[i].key);
      setErr(gone.length ? `Pick an AI for ${gone.map((s) => `"${s.name}"`).join(', ')}: ${gone.length === 1 ? 'its' : 'their'} recipe AI isn't available here.` : '');
      setSeats(next.map((x) => (x.key ? x : { ...x, key: ok0.find((a) => a.k === 'local')?.key ?? ok0[0]?.key ?? 'you' })));
      setModeS('recipe');
      setRcp({ id, title: body.title, label, draft, stages: st });
    } catch (e) { setErr(`That recipe could not be opened: ${e instanceof Error ? e.message : String(e)}`); }
  };
  // Arriving from a recipe's "▶ Run with checks" (or a draft's test run): fill the launcher once.
  const want = initialRecipe ? `${initialRecipe.id}:${initialRecipe.draft}` : '';
  useEffect(() => { if (!want) return; const [id, d] = want.split(':'); void Promise.resolve().then(() => { void loadRows(); void pickRecipe(id, d === 'true'); }); }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
  // Saved templates (28 Nov): a name plus this launcher's setup; one click at the top fills it all in again.
  const [tpls, setTpls] = useState<ChatTemplate[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplMsg, setTplMsg] = useState('');
  const [tplBin, setTplBin] = useState(''); // the template waiting for "Move to the Trash?" yes
  useEffect(() => { let live = true; ws.templates().then((r) => { if (live) setTpls(r.templates); }, () => undefined); return () => { live = false; }; }, []);
  // Toolbelt step 3: approved connectors; "Ask me" ones are given to this chat here (Give it / Not this time).
  const [tb, setTb] = useState<TbRow[]>([]), [gives, setGives] = useState<string[]>([]);
  // Product extras step 1: the project's product sets the toolbelt limit and puts its recipes first.
  const [prods, setProds] = useState<Array<{ id: string; name: string; settings?: { recipes: string[]; toolbelt: 'all' | 'pick'; toolbeltItems: string[] } }>>([]);
  useEffect(() => { let live = true; req<{ products: typeof prods }>('/api/v1/products').then((r) => { if (live) setProds(r.products); }, () => undefined); return () => { live = false; }; }, []);
  useEffect(() => { let live = true; req<{ addons: TbRow[] }>('/api/v1/toolbelt').then((r) => { if (live) setTb(r.addons.filter((a) => a.state === 'library' && (!a.kind || a.kind === 'connector'))); }, () => undefined); return () => { live = false; }; }, []);
  const [viewO, setView] = useState<'sentences' | 'track' | null>(null);
  const [judgingO, setJudging] = useState<'standard' | 'thorough' | null>(null);
  const [reviewO, setReview] = useState<'each' | 'auto' | null>(null);
  const [autoSendO, setAutoSend] = useState<boolean | null>(null);
  const view = viewO ?? defaults?.chatView ?? 'sentences', judging = judgingO ?? defaults?.judging ?? 'standard';
  const review = reviewO ?? defaults?.roundReview ?? 'each', autoSend = autoSendO ?? defaults?.cliPrompts === 'auto';

  const by = (k: string) => (k === 'you' ? YOU : ais.find((a) => a.key === k) ?? { ...YOU, key: k, n: k });
  const n = picked.length;
  const okModes = (len = n) => Object.fromEntries((Object.keys(MODES) as Mode[]).map((k) => [k, fit(k, len)])) as Record<Mode, boolean>;
  const suggest = (len: number): Mode => (len === 1 ? 'single' : len === 2 ? 'duel' : 'all');
  const setSeatsM = (next: Seat[], m?: Mode) => {
    if (!next.length) return setErr('Keep at least one AI: pick another one first.');
    setErr('');
    setRcp(null); // picking AIs by hand leaves the recipe
    setSeats(next);
    setModeS(m && fit(m, next.length) ? m : fit(mode, next.length) ? mode : suggest(next.length));
  };
  const setPick = (p: string[], m?: Mode) => setSeatsM(p.map((key) => ({ key })), m);
  // A block adds a seat of its tool, or takes all of that tool's seats out.
  const toggle = (k: string) => setSeatsM(picked.includes(k) ? seats.filter((s) => s.key !== k) : [...seats, { key: k }]);
  const setMode = (k: Mode) => { if (k === 'recipe' && !rows) void loadRows(); if (k !== 'recipe') setRcp(null); if (k === 'recipe' || okModes()[k]) { setModeS(k); setSeats((xs) => xs.map(({ key, model }) => ({ key, model }))); setTypeOpen(false); } };
  const roleAt = (i: number) => seats[i]?.role ?? (mode === 'all' ? String(i + 1) : mode === 'debate' ? (i % 2 ? 'Against' : 'For') : (ROLES[mode] ?? ['AI'])[i] ?? `Seat ${i + 1}`);
  const slots = (): Array<[string, string]> => {
    const base = seats.map((s, i): [string, string] => [roleAt(i), s.key]);
    return mode === 'debate' ? [...base, ['Judge', judge]] : base;
  };
  const setSeat = (i: number, x: Partial<Seat>) => setSeats((xs) => xs.map((s, j) => (j === i ? { ...s, ...x } : s)));
  const swap = (i: number) => { const p = [...seats]; [p[i - 1], p[i]] = [p[i], p[i - 1]]; setSeats(p); };

  // ---------- the Mondrian (L3)
  const locals = ais.filter((a) => a.k === 'local');
  const W = [160, 180, 160, 100, 140, 120, 140, 120].slice(0, locals.length), sum = W.reduce((s, x) => s + x, 0);
  const LOCAL_R: Record<string, number[]> = locals.length === 4 ? { [locals[0].key]: [60, 200, 160, 110], [locals[1].key]: [220, 200, 180, 110], [locals[2].key]: [400, 250, 160, 60], [locals[3].key]: [560, 200, 100, 110] }
    : Object.fromEntries(locals.map((a, i) => { const x = 60 + (W.slice(0, i).reduce((s, v) => s + v, 0) / sum) * 600; return [a.key, [x, 200, (W[i] / sum) * 600, 110]]; }));
  const roleOf = (k: string) => { const rs = slots().filter((s) => s[1] === k && s[0] !== 'Judge').map((s) => s[0]); return rs.length ? rs.join(' + ') : ''; };
  const block = (a: AI, [x, y, w, h]: number[], guide?: string) => {
    const on = picked.includes(a.key), role = roleOf(a.key);
    return (
      <button key={a.key} disabled={!!a.dis} title={a.dis ?? a.note} aria-pressed={on} data-guide={guide} onClick={() => toggle(a.key)}
        style={{ ...box(x, y, w, h), background: on ? `${a.c}e0` : '#0d2230', filter: on ? `drop-shadow(0 0 10px ${a.c})` : undefined, opacity: a.dis ? 0.45 : 1, cursor: a.dis ? 'not-allowed' : 'pointer', textAlign: 'left', padding: `${u(6)} ${u(8)}`, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch', zIndex: on ? 2 : 1 }}>
        <b style={{ display: 'block', color: on ? '#03050a' : a.c, fontSize: u(13), fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.n}</b>
        <span style={{ display: 'block', color: on ? '#03050a' : '#7fa9b2', fontSize: u(10.5), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{icn(a.k)} {role ? role.toUpperCase() : a.dis ?? a.note}</span>
      </button>
    );
  };
  const ok = okModes();
  const need = (k: Mode) => `needs ${MODES[k].min === MODES[k].max ? MODES[k].min : MODES[k].max === Infinity ? `${MODES[k].min} or more` : `${MODES[k].min}–${MODES[k].max}`}`;
  const mondrian = (maxw: number) => (
    <div style={{ position: 'relative', width: '100%', maxWidth: maxw, containerType: 'inline-size' }}>
      <div style={{ position: 'relative', aspectRatio: '616 / 316' }}>
        {FILL.map(([x, y, w, h, c], i) => <div key={i} style={{ ...box(x, y, w, h), background: c }} />)}
        {locals.length === 4 && <div style={{ ...box(400, 200, 160, 50), background: '#0a1b26' }} />}
        {!locals.length && <div style={{ ...box(60, 200, 600, 110), background: '#0a1b26', color: 'var(--dim)', display: 'grid', placeItems: 'center', fontSize: u(12) }}>⌂ no local models are live right now</div>}
        <span style={{ position: 'absolute', left: `${(20 / 616) * 100}%`, top: `${(141 / 316) * 100}%`, color: '#2c6a76', fontSize: u(10), fontFamily: 'JetBrains Mono', lineHeight: 1.8, pointerEvents: 'none', zIndex: 3 }}>☁ CLOUD ▲<br />⌂ LOCAL ▼</span>
        {ais.filter((a) => a.k === 'cloud').map((a) => block(a, CLOUD_R[a.key], a.key === 'cloud:claude' ? 'lc-claude' : a.key === 'cloud:alibaba' ? 'lc-qwen' : a.key === 'cloud:gemini' ? 'lc-agy' : undefined))}
        {locals.map((a, i) => block(a, LOCAL_R[a.key], i === locals.findIndex((x) => !x.dis && !picked.includes(x.key)) ? 'lc-ai' : undefined))}
        <button data-guide="lc-type" aria-expanded={typeOpen} onClick={() => setTypeOpen((t) => !t)} style={{ ...box(250, 120, 220, 80), background: '#e8fffd', color: '#03050a', zIndex: 3, textAlign: 'center' }}>
          <b style={{ display: 'block', fontSize: u(15), fontWeight: 600 }}>{MODES[mode].ic} {MODES[mode].l} ▾</b>
          <span style={{ display: 'block', fontSize: u(11), color: '#2c4a55' }}>{n} AI{n === 1 ? '' : 's'} · click to change type</span>
        </button>
      </div>
      {typeOpen && (
        <div className="tmenu" style={{ left: '50%', top: '62%', transform: 'translateX(-50%)' }}>
          {(Object.keys(MODES) as Mode[]).map((k) => <button key={k} className={k === mode ? 'on' : ''} aria-current={k === mode || undefined} data-guide={`tm-${k}`} disabled={!ok[k]} onClick={() => setMode(k)}>{MODES[k].ic} {MODES[k].l} <small>· {ok[k] ? MODES[k].d : `${need(k)} AIs`}</small></button>)}
        </div>
      )}
    </div>
  );
  const typeChips = (
    <div className="tchips">{(Object.keys(MODES) as Mode[]).map((k) => <button key={k} className={`tc${k === mode ? ' on' : ''}`} aria-current={k === mode || undefined} disabled={!ok[k]} onClick={() => setMode(k)}>{MODES[k].ic} {MODES[k].l}<small>{ok[k] ? MODES[k].d : need(k)}</small></button>)}</div>
  );
  const okA = ais.filter((a) => !a.dis), okC = okA.filter((a) => a.k === 'cloud'), okL = okA.filter((a) => a.k === 'local');
  const MIX: Array<[string, string[]]> = [['Cloud vs local', [okC[0], okL[0]]], ['Local only (free)', okL.slice(0, 2)], ['Cloud only', okC.slice(0, 2)], ['All available', okA.slice(0, 5)]]
    .map(([l, xs]) => [l as string, (xs as Array<AI | undefined>).filter((x): x is AI => !!x).map((x) => x.key)] as [string, string[]]).filter(([, xs]) => xs.length > 0);
  const TPL: Array<[string, Mode, string[]]> = ([['Quick duel', 'duel', [okC[0], okL[0]]], ['Debate', 'debate', [okC[0], okL[0] ?? okC[1]]], ['Ask everyone', 'all', okA.slice(0, 4)], ['Draft → review', 'recipe', [okL[0], okC[0]]]] as Array<[string, Mode, Array<AI | undefined>]>)
    .map(([l, m, xs]) => [l, m, xs.filter((x): x is AI => !!x).map((x) => x.key)] as [string, Mode, string[]]).filter(([, m, xs]) => fit(m, xs.length));
  const mixRow = (
    <div className="who-row"><span style={{ color: 'var(--dim)' }}>Quick picks:</span>{MIX.map(([l, xs]) => <button key={l} className="mix" onClick={() => setPick(xs)}>{l}</button>)}
      <span style={{ color: 'var(--dim)', marginLeft: 8 }}>Templates:</span>{TPL.map(([l, m, xs]) => <button key={l} className="mix" onClick={() => setPick(xs, m)}>{MODES[m].ic} {l}</button>)}</div>
  );
  const judges = [YOU, ...okA.filter((a) => !picked.includes(a.key))];
  const modelOf = (k: string) => models[k] ?? by(k).models?.[0] ?? ''; // the judge's model
  const seatModel = (i: number) => seats[i].model ?? by(seats[i].key).models?.[0] ?? '';
  const inRun = [...new Set(slots().map(([, k]) => k))].map(by).filter((a) => a.key !== 'you');
  const cliIn = inRun.filter((a) => a.key === 'cloud:claude'); // the CLI NexusHub sends itself (Kimi is owner-driven, D-7)
  const kimiIn = inRun.some((a) => a.key === 'cloud:kimi');
  const judgeAi = mode === 'debate' && judge !== 'you' ? by(judge) : null;
  const setupNow = (): TemplateSetup => ({
    mode, rounds, review, autoSend, judging, view, judge,
    seats: seats.map((s, i) => ({ key: s.key, role: roleAt(i).slice(0, 30), ...(by(s.key).k === 'cloud' && by(s.key).models?.length ? { model: seatModel(i) } : {}) })),
    ...(judgeAi?.models?.length ? { judgeModel: modelOf(judgeAi.key) } : {}),
    ...(rcp && !rcp.draft ? { recipeId: rcp.id } : {}),
  });
  const saveTpl = async () => {
    const name = tplName.trim();
    if (!name) { setTplMsg('Give the template a name first.'); return; }
    try { const r = await ws.saveTemplate(name, setupNow()); setTpls(r.templates); setTplName(''); setTplMsg(`✓ Saved "${r.template.name}". It is at the top of New chat now.`); }
    catch (e) { setTplMsg(`Not saved: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const binTpl = async (id: string) => {
    try { setTpls((await ws.trashTemplate(id)).templates); setTplBin(''); }
    catch (e) { setErr(`Not moved to the Trash: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const applyTpl = (t: ChatTemplate) => {
    const x = t.setup, can = (k: string) => k === 'you' || okA.some((a) => a.key === k);
    const left = x.seats.filter((s) => can(s.key)), gone = x.seats.length - left.length;
    if (!left.length) { setErr(`None of the AIs in "${t.name}" can run right now.`); return; }
    if (x.recipeId) { void loadRows(); void pickRecipe(x.recipeId, false, gone ? undefined : x.seats); }
    else { setRcp(null); setSeats(left.map(({ key, model, role }) => ({ key, model, role }))); setModeS(fit(x.mode, left.length) ? x.mode : suggest(left.length)); }
    setJudge(can(x.judge) ? x.judge : 'you');
    if (x.judgeModel) setModels((m) => ({ ...m, [x.judge]: x.judgeModel! }));
    setRounds(x.rounds); setReview(x.review); setAutoSend(x.autoSend);
    if (x.judging) setJudging(x.judging);
    if (x.view) setView(x.view);
    setErr(gone ? `${gone} AI${gone === 1 ? '' : 's'} in "${t.name}" can't run right now, so ${gone === 1 ? 'it was' : 'they were'} left out.` : '');
  };
  const savedRow = tpls.length > 0 && (
    <div className="who-row" data-guide="lc-saved" style={{ flexWrap: 'wrap', gap: 6 }}><span style={{ color: 'var(--dim)' }}>Your templates:</span>
      {tpls.map((t) => <span key={t.id} style={{ display: 'inline-flex', gap: 2 }}>
        <button className="mix" title={`${MODES[t.setup.mode].l} · ${t.setup.seats.length} seat${t.setup.seats.length === 1 ? '' : 's'}: fills New chat in one click`} onClick={() => applyTpl(t)}>{MODES[t.setup.mode].ic} {t.name}</button>
        <button className="mix" aria-label={`Move ${t.name} to the Trash`} title="Move to the Trash" onClick={() => setTplBin(t.id)}>🗑</button></span>)}
      {tplBin && <span className="warn">Move "{tpls.find((t) => t.id === tplBin)?.name}" to the Trash? It is not erased. <button className="mix" onClick={() => void binTpl(tplBin)}>✓ Move it</button> <button className="mix" onClick={() => setTplBin('')}>Cancel</button></span>}
    </div>
  );
  // Toolbelt step 3 (design §7.1): each seat gets what it can take. Only healthy add-ons are offered; a red one says why.
  const hasClaude = seats.some((s) => s.key === 'cloud:claude'), inside = staysInside(project);
  // Step 4: a project allows ("Everything on" minus its exceptions) or picks; outside a project, all.
  const prod = project?.product ? prods.find((x) => x.id === project.product!.toLowerCase() || x.name.toLowerCase() === project.product!.toLowerCase()) : undefined;
  const inLimit = (id: string, l?: { toolbelt: 'all' | 'pick'; toolbeltItems?: string[] }) => !l || (l.toolbelt === 'pick' ? (l.toolbeltItems ?? []).includes(id) : !(l.toolbeltItems ?? []).includes(id));
  const allowed = (id: string) => inLimit(id, project ?? undefined) && inLimit(id, prod?.settings);
  const ready = tb.filter((a) => allowed(a.id) && a.health.light === 'green' && a.keyPresent !== false && a.launch);
  const autoA = ready.filter((a) => a.permission === 'auto'), askA = ready.filter((a) => a.permission === 'ask');
  const notReady = tb.filter((a) => allowed(a.id) && a.permission !== 'off' && !ready.includes(a));
  const toClaude = [...autoA, ...askA.filter((a) => gives.includes(a.id))].map((a) => a.name);
  const seatNote = [...new Set(seats.map((s) => s.key))].map((k) => { const a = by(k); return k === 'cloud:claude' ? `Claude: ${inside ? 'none (stays inside NexusHub)' : toClaude.join(', ') || 'none'}` : a.k === 'local' ? `${a.n}: none (local models take no add-ons)` : k === 'you' ? null : `${a.n}: its own add-ons only (not checked yet)`; }).filter(Boolean).join(' · ');
  const toolsCell = (
    <div key="tv" data-guide="lc-tools" style={{ color: '#cfeaf0', lineHeight: 1.7, display: 'block' }}>
      read files · search <span style={{ color: 'var(--dim)' }}>(always)</span>
      {!inside && autoA.map((a) => <span key={a.id}> · <span style={{ color: '#5affc0' }}>✓ {a.name}</span> <span style={{ color: 'var(--dim)' }}>(Auto)</span></span>)}
      {!inside && hasClaude && askA.map((a) => <div key={a.id} style={{ border: '1px solid var(--am)', padding: '4px 10px', margin: '4px 0', background: 'rgba(255,209,90,.06)' }}>🔧 <b>{a.name}</b> is "Ask me": give it to Claude for this chat?{' '}
        <button className="mix" aria-pressed={gives.includes(a.id)} onClick={() => setGives((g) => (g.includes(a.id) ? g : [...g, a.id]))}>{gives.includes(a.id) ? '✓ Given' : '✓ Give it'}</button>{' '}
        <button className="mix" onClick={() => setGives((g) => g.filter((x) => x !== a.id))}>Not this time</button> <span style={{ color: 'var(--dim)' }}>· reaches {a.reaches ?? '—'} · health ● green</span></div>)}
      {!inside && notReady.length > 0 && <div style={{ color: 'var(--dim)', fontSize: 12 }}>Not handed over: {notReady.map((a) => `${a.name} (${a.keyPresent === false ? 'key file missing' : a.health.why ?? 'not checked yet'})`).join(' · ')}</div>}
      <div style={{ color: 'var(--dim)', fontSize: 12 }}>Each seat gets what it can take: {seatNote || '—'}</div>
    </div>
  );
  const saveRow = [
    <div key="tk" className="rk">TOOLS</div>,
    toolsCell,
    <div key="sk" className="rk">SAVE</div>,
    <div key="sv" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><input className="sel" data-guide="lc-save-name" aria-label="Template name" placeholder="Name this setup…" maxLength={60} value={tplName} onChange={(e) => { setTplName(e.target.value); setTplMsg(''); }} />
      <button className="mix" data-guide="lc-save" onClick={() => void saveTpl()}>💾 Save as a template</button>{tplMsg && <span className={tplMsg.startsWith('✓') ? 'ok' : 'warn'}>{tplMsg}</span>}</div>,
  ];
  // Step 2 extras: the judge's model, and the Kimi switch (Kimi only when switched on for this chat).
  const extras = (kimiIn || (judgeAi?.k === 'cloud' && judgeAi.models?.length)) && (
    <div className="who-row" style={{ flexWrap: 'wrap', gap: 8 }}>
      {judgeAi?.k === 'cloud' && judgeAi.models?.length ? <span style={{ color: judgeAi.c }}>Judge model: <select className="sel" aria-label="Judge model" value={modelOf(judgeAi.key)} onChange={(e) => setModels((m) => ({ ...m, [judgeAi.key]: e.target.value }))}>{modelOptions(judgeAi.key, judgeAi.models)}</select></span> : null}
      {kimiIn && <label data-guide="lc-kimi" style={{ color: kimiOn ? '#3fe0d0' : '#ffd15a' }}><input type="checkbox" checked={kimiOn} onChange={(e) => setKimiOn(e.target.checked)} /> {kimiOn ? 'Kimi is on for this chat only' : 'Kimi is off by your rule: switch it on for this chat'}</label>}
    </div>
  );
  // NC-2: the seat list. "＋ Add a seat" can repeat any tool (each seat gets its own folder and terminal).
  const roleChoices = mode === 'debate' ? ['For', 'Against'] : mode === 'recipe' ? (ROLES.recipe ?? []) : null;
  const recipeSeats = rcp && (
    <div className="rolem" data-guide="lc-recipe-seats">
      {seats.map((s, i) => { const m = by(s.key); return [
        <div key={`${i}k`} className="rk">STAGE {i + 1}</div>,
        <div key={`${i}v`} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><b>{s.role}</b>
          {s.key === 'you' ? <span style={{ color: YOU.c }}>● You decide</span> : <select className="sel" aria-label={`AI for stage ${i + 1}`} value={s.key} onChange={(e) => setSeat(i, { key: e.target.value, model: undefined })}>{okA.map((a) => <option key={a.key} value={a.key}>{icn(a.k)} {a.n}</option>)}</select>}
          {m.k === 'cloud' && m.models?.length && s.key !== 'you' ? <select className="sel" aria-label={`Stage ${i + 1} model`} value={seatModel(i)} onChange={(e) => setSeat(i, { model: e.target.value })}>{modelOptions(m.key, m.models)}</select> : null}</div>,
      ]; })}
      <div className="rk">FROM</div><div className="dim">⛓ {rcp.title} · {rcp.label}. Change any AI here; the stages, arrows and loops come from the recipe.</div>
      {saveRow}
    </div>
  );
  const roles = (
    <div className="rolem" data-guide="lc-seats">
      {seats.map((s, i) => { const m = by(s.key); return [
        <div key={`${i}k`} className="rk">SEAT {i + 1}</div>,
        <div key={`${i}v`} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className="sw" style={{ background: m.c }} /><span style={{ color: m.c }}>{icn(m.k)} {m.n}</span>
          {m.k === 'cloud' && m.models?.length ? <select className="sel" data-guide={i === 0 ? 'lc-model' : undefined} aria-label={`Seat ${i + 1} model`} value={seatModel(i)} onChange={(e) => setSeat(i, { model: e.target.value })}>{modelOptions(m.key, m.models)}</select> : null}
          {roleChoices ? <select className="sel" aria-label={`Seat ${i + 1} role`} value={roleAt(i)} onChange={(e) => setSeat(i, { role: e.target.value })}>{roleChoices.map((r) => <option key={r} value={r}>{r}</option>)}</select> : <span className="dim">{roleAt(i)}</span>}
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 4 }}>
            {i > 0 && <button className="mix" aria-label={`Move seat ${i + 1} up`} onClick={() => swap(i)}>⇅</button>}
            {seats.length > 1 && <button className="mix" aria-label={`Remove seat ${i + 1}`} onClick={() => setSeatsM(seats.filter((_, j) => j !== i))}>✕</button>}</span></div>,
      ]; })}
      <div className="rk">＋</div><div><select className="sel" data-guide="lc-add-seat" aria-label="Add a seat" value="" onChange={(e) => { if (e.target.value) setSeatsM([...seats, { key: e.target.value }]); }}>
        <option value="">＋ Add a seat (any tool, again if you like)…</option>{okA.map((a) => <option key={a.key} value={a.key}>{icn(a.k)} {a.n}</option>)}</select></div>
      {mode === 'debate' && <><div className="rk">JUDGE</div><div><select className="sel" data-guide="lc-judge" aria-label="Judge" value={judge} onChange={(e) => setJudge(e.target.value)}>{judges.map((j) => <option key={j.key} value={j.key}>{j.key === 'you' ? 'You decide' : `${icn(j.k)} ${j.n}`}</option>)}</select></div>
        <div className="rk">ROUNDS</div><div><select className="sel" aria-label="Rounds" value={rounds} onChange={(e) => setRounds(+e.target.value)}>{[2, 3, 4, 5].map((r) => <option key={r} value={r}>{r}</option>)}</select></div></>}
      {saveRow}
    </div>
  );
  const ask = (
    <>
      <textarea className="big" data-guide="lc-q" style={{ minHeight: 90, marginTop: 12 }} placeholder="Your question…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Your question" />
      <div className="disj">{project ? `Thread in project "${project.name}": the project brief is sent along as background.` : 'Standalone chat: not in any project or product. Move it later from the side rail.'}</div>
      {project && <div style={{ maxWidth: 820, width: '100%', marginTop: 8 }}>
        <AttachTray files={files} onChange={setFiles} ais={slots().map(([r, k]) => `${by(k).n} (${r})`)} cloud={[...new Set(slots().map(([, k]) => by(k)).filter((m) => m.k === 'cloud' && m.key !== 'you').map((m) => m.n))]} />
        <ListNote key={project.id} id={project.id} />
        {card && <PassOn key={look} project={project} card={card} files={files} cloud={[...new Set(slots().map(([, k]) => by(k)).filter((m) => m.k === 'cloud' && m.key !== 'you').map((m) => m.n))]} off={noGive} onOff={setNoGive} onItems={setGive} />}
        <details data-guide="lc-files"><summary style={{ cursor: 'pointer', color: 'var(--cy)' }}>📎 Attach files from the project's folder</summary><ProjectFiles key={project.id} project={project} picked={files} onAttach={(x) => setFiles([...files.filter((f) => f.path !== x.path), x])} /></details></div>}
    </>
  );
  const sum1 = (i: number) => (i === 1 ? `${MODES[mode].ic} ${MODES[mode].l} · ${picked.map((k) => by(k).n.split(' ')[0]).join(', ')}` : i === 2 ? slots().map(([r, k]) => `${r}: ${by(k).n.split(' ')[0]}`).join(' · ') : q ? `"${q.slice(0, 26)}…"` : '—');

  const start = async () => {
    setErr(''); setStarting(true);
    try {
      if (kimiIn && !kimiOn) { setErr('Kimi is off by your rule. Tick "switch it on for this chat", or take Kimi out.'); setStarting(false); return; }
      if (card && project) { // what goes must still be what was shown, before a chat is made
        const is = (await planApi.passing(project.id, card.id)).items, was = passed.find((x) => !is.some((y) => y.chatId === x.chatId && y.n === x.n && y.i === x.i && y.text === x.text));
        if (was) throw new Error(`The answer from "${was.thread}" changed since you looked. Look again before you start.`);
      }
      if (project && files.length) await pf.checkAttached(project.id, toSend(files)); // before anything is made
      const begin = card ? { card: card.id, passed } : undefined;
      const mo = (k: string) => (by(k).k === 'cloud' && by(k).models?.length ? modelOf(k) : undefined);
      const sl = slots(), real = seats.map((s, i): Slot => slotOf(by(s.key), roleAt(i), by(s.key).k === 'cloud' && by(s.key).models?.length ? seatModel(i) : undefined));
      const jk = mode === 'debate' ? sl.find(([r]) => r === 'Judge')?.[1] : undefined;
      const title = card?.name || q.trim().replace(/\s+/g, ' ').slice(0, 80) || `New ${MODES[mode].l.toLowerCase()}`;
      if (rcp) {
        const rs = seats.map((x, i): Slot => (x.key === 'you' ? { role: roleAt(i), key: 'you', label: 'You', kind: 'you' } : slotOf(by(x.key), roleAt(i), by(x.key).k === 'cloud' && by(x.key).models?.length ? seatModel(i) : undefined)));
        const rc = (await ws.createChat({ title, mode: 'recipe', recipeId: rcp.id, draft: rcp.draft, slots: rs, projectId: project?.id ?? null, kimiOn: kimiIn && kimiOn, autoSend, view, addons: inside ? [] : gives })).chat;
        onStart((await ws.ask(rc.id, q.trim() || title, toSend(files), begin)).chat);
        return;
      }
      const c = (await ws.createChat({ title, mode, slots: real, rounds, judge: jk && jk !== 'you' ? slotOf(by(jk), 'Judge', mo(jk)) : null, projectId: project?.id ?? null, kimiOn: kimiIn && kimiOn, autoSend, view, addons: inside ? [] : gives, ...(mode === 'debate' ? { review, ...(jk && jk !== 'you' ? { judging } : {}) } : {}) })).chat;
      onStart((await ws.ask(c.id, q.trim() || title, toSend(files), begin)).chat);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStarting(false); setLook((x) => x + 1); }
  };

  // ---------- "You'll run" line: real counts and the machines' state now; tokens are not measured ("—")
  const sl = slots(), ms = sl.map(([, k]) => by(k)).filter((m) => m.key !== 'you');
  const cloud = ms.filter((m) => m.k === 'cloud'), local = ms.filter((m) => m.k === 'local');
  const asks = ms.filter((m) => m.key === 'cloud:alibaba').length * (mode === 'debate' ? rounds : 1);
  const machines = [...new Set(local.map((m) => m.provider ?? ''))].map((p) => {
    const f = fleet?.machines.find((x) => x.providerId === p), name = local.find((m) => m.provider === p)?.machine ?? p;
    return <span key={p}> · ⌂ {name}: {f ? (f.online ? <span className="ok">✓ answering{f.loadedGb !== null ? ` · ${f.loadedGb} of ${f.memoryGb} GB loaded` : ''}</span> : <span className="warn">○ not answering</span>) : '—'}{f?.windowNow ? <span className="warn"> · booked: {f.windowNow.name}</span> : null}</span>;
  });
  // NC-1 v3: what this run will ask of you, before it starts. Changes here apply to this chat only.
  const owed = entersOwed({ mode, rounds, judging, seats, judge: judgeAi ? { key: judgeAi.key } : null });
  const TOK: Record<string, string> = { 'cloud:claude': 'Claude measured', 'cloud:alibaba': 'Qwen attributed by time', 'cloud:gemini': 'Antigravity "—"', 'cloud:kimi': 'Kimi "—"' };
  const toks = [...new Set(ms.map((m) => (m.k === 'local' ? 'local models measured' : TOK[m.key] ?? `${m.n} "—"`)))];
  const waits = local.length ? [...new Set(local.map((m) => m.provider ?? ''))].map((p) => ({ p, f: fleet?.machines.find((x) => x.providerId === p), name: local.find((m) => m.provider === p)?.machine ?? p })).filter(({ f }) => f && (!f.online || f.windowNow)) : [];
  const pick = <T extends string>(label: string, val: T, set: (v: T) => void, opts: Array<[T, string]>, guide?: string) => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }} data-guide={guide}><span className="dim" style={{ minWidth: 130 }}>{label}</span>
      {opts.map(([v, l]) => <button key={v} className={`mix${val === v ? ' on' : ''}`} aria-pressed={val === v} onClick={() => set(v)}>{l}</button>)}</div>
  );
  const beforeCard = (
    <div data-guide="lc-before" style={{ border: '1px solid var(--mg, #ff3df2)', padding: '10px 12px', margin: '12px 0', maxWidth: 820, width: '100%', boxSizing: 'border-box', fontSize: 13 }}>
      <div><b className="pk" style={{ whiteSpace: 'nowrap' }}>Before you start</b> <span className="dim" style={{ fontSize: 11.5 }}>· starts from Your defaults; changes here apply to this chat only</span></div>
      <div style={{ marginTop: 4 }} className={stays || cloud.length ? 'ok' : undefined}>{stays ? `🔒 Stays inside NexusHub: only local models (${project?.product ? `${project.product} project` : 'set in Space & rules'})` : cloud.length ? '✓ Cloud allowed: this chat does not have to stay inside NexusHub' : '⌂ Local models only in this chat'}</div>
      <div className={owed.total ? 'warn' : undefined}>{owed.total ? `⏎ You will press Enter ${owed.total} time${owed.total === 1 ? '' : 's'} (${owed.parts.map((p) => `${p.who} ${p.n}`).join(', ')}${owed.parts.some((p) => p.who === 'Kimi') ? '; Kimi\'s first turn takes two' : ''})` : `⏎ No Enters needed: ${cloud.length ? 'NexusHub sends these itself' : 'local models answer by themselves'}`}</div>
      {rcp && <div>⛓ Recipe "{rcp.title}" ({rcp.label}): {rcp.stages.map((x) => x.name).join(' → ')}{rcp.stages.length ? ' · loops and branches may add turns' : ''}</div>}
      <div>Tokens: NexusHub's share only · {toks.join(' · ')}</div>
      {(() => { const mine = kept.filter((l) => (l.about.kind === 'model' ? picked.some((k) => lessonModel(k) === l.about.key) : l.about.key === rcp?.id)); const inP = mine.filter((l) => l.state.use);
        return mine.length > 0 && <div data-guide="lc-lessons" title={mine.map((l) => `${l.about.label}: ${l.text}${l.state.use ? ' (in prompts)' : ''}`).join('\n')}>🧠 {mine.length} lesson{mine.length === 1 ? '' : 's'} for these AIs{rcp ? ' and this recipe' : ''}: {inP.length ? `${inP.length} go${inP.length === 1 ? 'es' : ''} into prompts` : 'none in prompts'} · {mine.slice(0, 2).map((l) => `"${l.text}"`).join(' · ')}{mine.length > 2 ? ' …' : ''}</div>; })()}
      {kimiIn && <div className={kimiOn ? 'dim' : 'warn'}>ⓘ {kimiOn ? 'Kimi is on for this chat only' : 'Kimi is off by your rule: switch it on in step 2, or take Kimi out'}</div>}
      {waits.map(({ p, f, name }) => <div key={p} className="warn">⌂ Local turns may wait in the machine's line: {name} {f?.online ? `is booked (${f.windowNow?.name})` : 'is not answering'}</div>)}
      <div style={{ marginTop: 6 }}>
        {pick('View', view, setView, [['track', 'Track + sentences'], ['sentences', 'Sentences']], 'lc-view')}
        {mode === 'debate' && judgeAi && pick('Judging', judging, setJudging, [['standard', 'Standard'], ['thorough', 'Thorough']], 'lc-judging')}
        {mode === 'debate' && judgeAi && <div className="dim" style={{ fontSize: 11.5, marginLeft: 136 }}>Feedback: {judging === 'standard' ? 'verdict card' : 'verdict card + scoreboard'} · written report always</div>}
        {mode === 'debate' && pick('Round review', review, setReview, [['each', 'Review each round'], ['auto', 'Automatic']], 'lc-review-mode')}
        {cliIn.length > 0 && pick('Claude prompts', autoSend ? 'auto' : 'review', (v) => setAutoSend(v === 'auto'), [['review', '✎ Review each one first'], ['auto', '⚡ Automatic after a Ready check']], 'lc-review')}
      </div>
    </div>
  );
  const runline: ReactNode = (
    <><b className="k">YOU'LL RUN</b><span>{MODES[mode].ic} {MODES[mode].l}</span> · {sl.map(([r, k], i) => { const m = by(k); return <span key={i}>{i ? ' · ' : ''}<span style={{ color: 'var(--dim)' }}>{r}:</span> <span style={{ color: m.c }}>{k === 'you' ? '●' : icn(m.k)} {m.n}</span></span>; })}
      {mode === 'debate' && ` · ${rounds} rounds`}{cloud.length > 0 && <> · ☁ tokens — {asks > 0 && `· Alibaba asks: ${asks}`} · <span className="warn">{cliIn.length ? (autoSend ? '☁ CLIs answer after your Ready check' : '☁ you review each CLI prompt, then ▶ Send') : ''}{ms.some((m) => m.key === 'cloud:alibaba' || m.key === 'cloud:gemini') ? `${cliIn.length ? ' · ' : ''}${ms.filter((m) => m.key === 'cloud:alibaba' || m.key === 'cloud:gemini').map((m) => m.n.split(' ')[0]).join(' and ')}: you press Enter` : ''}</span></>}{machines}
      {ms.every((m) => !m.dis) ? <> · <span className="ok">✓ all can run</span></> : <> · <span className="warn">⚠ one AI cannot run</span></>}
      <span style={{ marginLeft: 'auto', color: 'var(--dim)', fontSize: 11 }}>machines: measured now · tokens: not measured</span></>
  );

  const staysLine = stays && <div data-guide="lc-stays" style={{ border: '1px solid #5affc0', padding: '6px 10px', marginBottom: 8, maxWidth: 820, width: '100%', boxSizing: 'border-box' }}>🔒 Stays inside NexusHub: this project keeps its work on your machines, so cloud AIs are not used ({project?.product ? `${project.product} project` : 'set in Space & rules'}).</div>;
  const recipePicker = mode === 'recipe' && (
    <div className="who-row" data-guide="lc-recipe" style={{ flexWrap: 'wrap', gap: 8 }}><span style={{ color: 'var(--dim)' }}>⛓ Recipe:</span>
      <select className="sel" aria-label="Recipe to run" value={rcp?.id ?? ''} onChange={(e) => { if (e.target.value) void pickRecipe(e.target.value); }}>
        <option value="">{rows === null ? 'Loading recipes…' : rows.length ? 'Pick a published recipe…' : 'No published recipes yet'}</option>
        {rcp && !(rows ?? []).some((r) => r.id === rcp.id) && <option value={rcp.id}>{rcp.title} · {rcp.label}</option>}
        {[...(rows ?? [])].sort((a, b) => Number(!!prod?.settings?.recipes.includes(b.id)) - Number(!!prod?.settings?.recipes.includes(a.id))).map((r) => <option key={r.id} value={r.id}>{prod?.settings?.recipes.includes(r.id) ? `◆ ${prod.name} · ` : ''}{r.title} · {r.label}</option>)}</select>
      {rcp ? <span className="dim">{rcp.stages.map((x) => x.name).join(' → ')}</span> : <span className="dim">or keep your own Draft → Review chain</span>}</div>
  );
  const body = step === 1 ? <>{savedRow}{staysLine}{mondrian(820)}{typeChips}{recipePicker}{mixRow}</> : step === 2 ? <><div style={{ maxWidth: 420, width: '100%' }}>{mondrian(420)}</div>{rcp ? recipeSeats : roles}{extras}</> : <><div style={{ maxWidth: 360, width: '100%' }}>{mondrian(360)}</div>{ask}{beforeCard}</>;
  return (
    <div className="m-newchat" style={{ display: 'contents' }}>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr)' }}>
        <Top>{project ? <><a style={{ color: 'var(--cy)', cursor: 'pointer' }} onClick={() => nav('/chats/p/' + project.id)}>◂ {project.name}</a><span className="dim">›</span><b>New thread</b></> : <b>New chat</b>}<span className="tag" style={{ color: 'var(--cy)' }}>step {step} of 3</span></Top>
        <div className="page" style={{ gridTemplateColumns: '210px minmax(0,1fr)' }}>
          <div className="mr2">{STEPS.map(([t, s], i) => (
            <button key={t} className={`mb${step === i + 1 ? ' on' : step > i + 1 ? ' done' : ''}`} aria-current={step === i + 1 ? 'step' : undefined} style={{ flex: step === i + 1 ? 6 : 1.4 }} onClick={() => { setStep(i + 1); setTypeOpen(false); }}>
              <span className="k">STEP {i + 1}{step > i + 1 ? ' ✓' : ''}</span><b>{t}</b>{step > i + 1 ? sum1(i + 1) : s}</button>))}</div>
          <div className="chat" style={{ gridTemplateRows: 'minmax(0,1fr) auto' }}>
            <div className="stage">
              {project && <div style={{ border: '1px solid var(--cy)', background: 'rgba(0,255,240,.06)', padding: '8px 12px', marginBottom: 10, maxWidth: 820 }}>In project <b>{project.name}</b> · {card ? <>filled in from planned thread {(project.plan ?? []).findIndex((x) => x.id === card.id) + 1}, <b>{card.name}</b>: goal ✓ · team ✓ · run type ✓. Change anything as usual.{missing.length > 0 && <span className="warn"> Can't run right now, so left out: {missing.join(', ')}.</span>}</> : 'filled in from the project: team ✓ · run type ✓ · brief ✓. Change anything as usual.'}</div>}
              <h3>{TIT[step - 1]}</h3><div className="sub">Step {step} of 3{step === 1 ? ' · click blocks to add AIs · click the white block to change the run type' : ''}</div>
              {body}
              {err && <div className="disj" role="alert" style={{ color: '#ff9cf7' }}>{err}</div>}
              <div className="nav">
                {step > 1 && <button className="hbtn" onClick={() => setStep(step - 1)}>◀ Back</button>}
                {step < 3 ? <><button className="send" data-guide="lc-next" onClick={() => { setStep(step + 1); setTypeOpen(false); }}>Next ▶</button><button className="hbtn" data-guide="lc-skip" onClick={() => setStep(3)}>Skip to ask</button></>
                  : <button className="send" data-guide="lc-start" disabled={starting || !n || overBy(files, passed) > 0 || (!!card && !give)} onClick={start}>{starting ? 'Starting…' : `Start ${MODES[mode].l.toLowerCase()} ➜`}</button>}
              </div>
            </div>
            <div className="runline">{runline}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A cloud AI's model menu. Antigravity's is grouped by family (Gemini, Claude, GPT-OSS: phase 8c, MD-3). */
function modelOptions(key: string, models: string[]): ReactNode {
  const opt = (x: string) => <option key={x} value={x}>{x.replace(/^token-plan\//, '')}</option>;
  return key === 'cloud:gemini' ? agyFamilies(models).filter(([, ms]) => ms.length).map(([f, ms]) => <optgroup key={f} label={f}>{ms.map(opt)}</optgroup>) : models.map(opt);
}
