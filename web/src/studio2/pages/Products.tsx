import { useCallback, useEffect, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { ExamBoard, FleetLoad, LiveMetrics, ModelPlatform, ServiceOverview } from '@/lib/api';
import { NotBuilt, Top } from '../frame';
import { productsApi, type Layouts, type Tile } from '../api/products';
import '../mockup-css/product-template.css';
import './products.css';
import { PRODUCT_LIST } from '../../../../shared/products.ts';
import type { ProductState, ProductSettings } from '../api/products';
import { req } from '@/lib/api';
import { recipesApi, type RecipeRow } from '../api/recipes';
import { ToolbeltTicks } from './ws/Projects';
import { ProductRequests } from './ProductRequests';
import { ProductSession } from './ProductSession';
import { AddUseCase, NewProduct, UndoMade } from './NewProduct';
import { TeachPanel, TeachRow } from './ProductTeach';
import { pausedWords } from '../../../../shared/products.ts';

// Products (spec: Product template FINAL; mockup docs/superpowers/specs/mockups/product-template.html).
// A product's control room: the mockup's Mondrian modules, filled from the services, registry, exams and call log.
// Click a module to grow it; ✎ Edit template is the PT2 grid (drag, resize from the corner), saved per product.
// YUGA is never a product here; code is never changed from NexusHub; service keys are stored hashed.

// Phase 9: the one product list (shared/products.ts): Ashbound added, Greyspace paused, Manifold locked.
// Step 10: read on every render, as products made in NexusHub join it.
const listed = (): Record<string, { n: string; c: string; what: string; re: RegExp; custom: boolean }> => Object.fromEntries(PRODUCT_LIST.map((x) => [x.id, { n: x.name, c: x.color, what: x.what, re: x.match, custom: !!x.custom }]));
// The approved mockup's layout per product (6 rows), with a top row for the core modules it left out.
const W = (m: string, n: number) => Array(n).fill(m).join(' ');
const START: Record<string, string[]> = {
  cineforge: [`${W('over', 8)} ${W('hist', 4)}`, 'pipe pipe pipe pipe pipe pipe pipe pipe gal gal gal gal', 'pipe pipe pipe pipe pipe pipe pipe pipe gal gal gal gal', 'uses uses uses uses req req req req gal gal gal gal', 'uses uses uses uses req req req req health health health health', 'proj proj proj rec rec rec rules rules health health health health', 'proj proj proj rec rec rec rules rules code code code code'],
  ashbound: [`${W('over', 8)} ${W('hist', 4)}`, 'uses uses uses uses uses uses rules rules rules rules rules rules', 'uses uses uses uses uses uses rules rules rules rules rules rules', 'exams exams exams exams rec rec rec rec code code code code', 'exams exams exams exams rec rec rec rec code code code code', 'proj proj proj proj proj proj health health health health health health', 'proj proj proj proj proj proj health health health health health health'],
  greyspace: [`${W('over', 8)} ${W('hist', 4)}`, 'uses uses uses uses uses uses rules rules rules rules rules rules', 'uses uses uses uses uses uses rules rules rules rules rules rules', 'exams exams exams exams rec rec rec rec code code code code', 'exams exams exams exams rec rec rec rec code code code code', 'proj proj proj proj proj proj health health health health health health', 'proj proj proj proj proj proj health health health health health health'],
  manifold: [`${W('over', 8)} ${W('hist', 4)}`, 'uses uses uses uses uses uses health health health health health health', 'uses uses uses uses uses uses health health health health health health', 'req req req req mach mach mach mach exams exams exams exams', 'req req req req mach mach mach mach exams exams exams exams', 'proj proj proj rec rec rec rules rules rules rules rules rules', 'proj proj proj rec rec rec rules rules rules rules rules rules'],
  sideshow: [`${W('over', 6)} ${W('rules', 3)} ${W('hist', 3)}`, 'uses uses uses uses uses uses uses keys keys keys keys keys', 'uses uses uses uses uses uses uses keys keys keys keys keys', 'rec rec rec rec rec rec code code code code code code', 'rec rec rec rec rec rec code code code code code code', 'proj proj proj proj proj proj health health health health health health', 'proj proj proj proj proj proj health health health health health health'],
};
const fromAreas = (rows: string[]): Tile[] => {
  const t: Record<string, Tile> = {};
  rows.forEach((r, y) => r.split(' ').forEach((m, x) => {
    const o = (t[m] ??= { m, x, y, w: 1, h: 1 });
    o.w = Math.max(o.w, x - o.x + 1); o.h = Math.max(o.h, y - o.y + 1);
  }));
  return Object.values(t);
};
const M: Record<string, [string, string, string]> = {
  over: ['OVERVIEW', '#00fff0', 'What the product is and its status'],
  uses: ['USE CASES SERVED', '#00fff0', 'Each use case NexusHub serves: model, fallback, planned or live'],
  health: ['LIVE CALLS & HEALTH', '#00fff0', 'Calls, errors and speed, from the call log'],
  proj: ['PROJECTS', '#00fff0', 'Projects for this product'],
  rules: ['RULES & TOOLBELT', '#00fff0', 'Product rules and toolbelt'],
  hist: ['HISTORY', '#00fff0', 'What changed, newest first'],
  exams: ['EXAMS & SCORES', '#6fb6ff', 'Test scores per use case, each with its source'],
  req: ['REQUESTS FROM THE PRODUCT', '#ffd15a', 'What the product asks for, what NexusHub notices, and what you write down'],
  code: ["CODE · PRODUCT'S OWN SESSION", '#ff3df2', "Opens the product's own session; NexusHub never edits product code"],
  mach: ['MACHINES & TENANCY', '#9be7ff', 'Where it runs and its memory rules'],
  keys: ['SERVICE KEYS', '#ff5a7a', 'Minted by you, stored hashed, never shown'],
  pipe: ['PIPELINE', '#ff9a5a', "The product's stages, from its recipe"],
  gal: ['GALLERY', '#ff9a5a', 'Latest outputs to look at and rate'],
  rec: ['RECIPES', '#5affc0', 'Product recipes'],
};
const CORE = ['over', 'uses', 'health', 'proj', 'rules', 'hist'];
const COLS = 12, ROWS = 7;
const clash = (t: Tile, all: Tile[]) => all.some((o) => o.m !== t.m && t.x < o.x + o.w && o.x < t.x + t.w && t.y < o.y + o.h && o.y < t.y + t.h);
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pct = (v: number | null) => (v === null ? '—' : v <= 1 ? `${Math.round(v * 100)}%` : String(v));
const machine = (p?: string) => (!p ? '—' : p.includes('419c') ? '419c' : p.includes('macbook') ? 'Mac' : p);
const dimBtn = (t: string) => <span className="btn gh" style={{ fontSize: 11, opacity: 0.45, cursor: 'default' }}>{t}</span>;

type Data = { prod: ProductState[]; projs: Array<{ id: string; name: string; product: string | null }>; svc: ServiceOverview[]; plat: ModelPlatform | null; board: ExamBoard | null; live: LiveMetrics | null; fleet: FleetLoad | null; lay: Layouts | null; err: string };
type Drag = { m: string; mode: 'move' | 'size' | 'add'; sx: number; sy: number; orig: Tile | null; moved: boolean };

const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Product extras step 1 (§2.2): the product's own recipes — new, link, unlink; each opens in the Recipe studio. */
function ProductRecipes({ id, name, linked, paused, onChanged }: { id: string; name: string; linked: string[]; paused: boolean; onChanged: () => void }) {
  const nav = useNavigate();
  const [rows, setRows] = useState<RecipeRow[] | null>(null), [owned, setOwned] = useState<string[]>([]), [pick, setPick] = useState(''), [err, setErr] = useState('');
  const key = linked.join(',');
  useEffect(() => { let live = true; Promise.all([recipesApi.list(), productsApi.list()]).then(([r, p]) => { if (live) { setRows(r.recipes); setOwned(p.products.flatMap((x) => x.settings?.recipes ?? [])); } }, (e) => { if (live) { setRows([]); setErr(errOf(e)); } }); return () => { live = false; }; }, [key]);
  const act = async (path: string, method: string, body?: unknown) => { try { await req(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setErr(''); onChanged(); return true; } catch (e) { setErr(errOf(e)); return false; } };
  const mine = (rows ?? []).filter((r) => linked.includes(r.id)), free = (rows ?? []).filter((r) => !owned.includes(r.id));
  return (
    <div data-guide="pr-recipes" onClick={(e) => e.stopPropagation()}>
      {err && <div className="warn" role="alert">⚠ {err}</div>}
      {!rows ? '—' : mine.length ? mine.map((r) => (
        <div key={r.id} className="gt" style={{ gridTemplateColumns: 'minmax(0,1fr) 120px auto auto' }}><b>⛓ {r.title}</b><span className="dim">{r.label}</span>
          <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => nav(`/recipes?id=${r.id}`)}>open ↗</span>
          {!paused && <span className="lnk" style={{ cursor: 'pointer' }} title={`Unlink from ${name} (the recipe stays)`} onClick={() => void act(`/api/v1/products/${id}/recipes/${r.id}`, 'DELETE')}>✕</span>}</div>
      )) : <div className="dim">No recipes yet. ＋ New recipe for {name} starts one here.</div>}
      {paused ? <div className="dim" style={{ fontSize: 11 }}>{pausedWords(name)}</div> : <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="btn gh" style={{ fontSize: 11, marginTop: 0 }} onClick={async () => { try { const r = await recipesApi.create({ title: `New ${name} recipe`, stages: [], links: [], chatView: { turn: '', view: '', result: '', terminal: '' } }); if (await act(`/api/v1/products/${id}/recipes`, 'POST', { recipeId: r.recipe.id })) nav(`/recipes?id=${r.recipe.id}`); } catch (e) { setErr(errOf(e)); } }}>＋ New recipe for {name}</span>
        <select className="inp" aria-label={`Link a recipe to ${name}`} value={pick} onChange={(e) => setPick(e.target.value)} style={{ fontSize: 11 }}><option value="">Link an existing recipe…</option>{free.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.label}</option>)}</select>
        {pick && <span className="btn gh" style={{ fontSize: 11, marginTop: 0 }} onClick={() => void act(`/api/v1/products/${id}/recipes`, 'POST', { recipeId: pick }).then(() => setPick(''))}>✓ Link</span>}
      </div>}
    </div>
  );
}

type HistDecision = { at: string; what: string; why: string | null; by: string };
type HistDay = { date: string; calls: number; errors: number; p50Ms: number | null; byRecipe: number; queued: number };
type HistCall = { at: string; service: string; model: string | null; outcome: string; latencyMs: number; waitMs?: number | null; caller: string; answeredBy: string | null };
const secs = (ms: number | null) => (ms == null ? '—' : ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
/** Product extras step 5 (§4, W1): one timeline, newest first: decisions (what, why, who) and a line per day of calls,
 *  measured from the call log (never the call text). A day opens its calls. */
function ProductHistory({ id, full }: { id: string; full: boolean }) {
  const [h, setH] = useState<{ decisions: HistDecision[]; callDays: HistDay[] } | null>(null), [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null), [calls, setCalls] = useState<HistCall[] | null>(null);
  useEffect(() => { let live = true; req<{ decisions: HistDecision[]; callDays: HistDay[] }>(`/api/v1/products/${id}/history?days=30`).then((r) => { if (live) setH(r); }, (e) => { if (live) setErr(errOf(e)); }); return () => { live = false; }; }, [id]);
  const day = (d: string) => { if (open === d) return setOpen(null); setOpen(d); setCalls(null); req<{ calls: HistCall[] }>(`/api/v1/products/${id}/history/calls?date=${d}`).then((r) => setCalls(r.calls), (e) => setErr(errOf(e))); };
  if (err) return <div className="warn" role="alert">⚠ {err}</div>;
  if (!h) return <>—</>;
  const rows = [...h.decisions.map((d) => ({ k: d.at, d })), ...h.callDays.map((c) => ({ k: `${c.date}T20:00:00.000Z`, c }))].sort((a, b) => b.k.localeCompare(a.k)).slice(0, full ? 200 : 3);
  return <div data-guide="pr-history" onClick={full ? (e) => e.stopPropagation() : undefined}>
    {!rows.length && <div className="dim">Nothing in the last 30 days yet: decisions and calls show here as they happen.</div>}
    {rows.map((r) => 'd' in r && r.d ? <div key={`d${r.k}${r.d.what}`}>✎ {when(r.d.at)} · {r.d.what}{r.d.why && <span className="dim"> · {r.d.why}</span>} <span className="dim">· by {r.d.by}</span></div>
      : 'c' in r && r.c ? <div key={`c${r.c.date}`}>
        <span className={full ? 'lnk' : undefined} style={full ? { cursor: 'pointer' } : undefined} onClick={full ? () => day(r.c!.date) : undefined}>{full ? (open === r.c.date ? '▾ ' : '▸ ') : ''}{r.c.date} · {r.c.calls} call{r.c.calls === 1 ? '' : 's'}</span>
        <span className="dim"> · {r.c.errors ? <span style={{ color: 'var(--am)' }}>{r.c.errors} not answered</span> : 'all answered'} · median {secs(r.c.p50Ms)}{r.c.byRecipe ? ` · ${r.c.byRecipe} by a recipe` : ''}{r.c.queued ? ` · ${r.c.queued} queued` : ''}</span>
        {full && open === r.c.date && <div style={{ marginLeft: 14, fontSize: 11 }}>{!calls ? '—' : calls.map((c, i) => <div key={i} className="gt" style={{ gridTemplateColumns: '48px minmax(0,1fr) 90px 60px' }}>
          <span className="dim">{new Date(c.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}</span>
          <span>{c.service} <span className="dim">· {c.answeredBy === 'recipe' ? 'recipe' : c.model ?? '—'} · {c.caller}</span></span>
          <span className={c.outcome === 'ok' ? 'ok' : 'dim'}>{c.outcome === 'ok' ? 'answered' : c.outcome}</span><span className="dim" title={c.waitMs ? `after waiting ${secs(c.waitMs)} for its slot` : undefined}>{c.outcome === 'queued' ? '—' : secs(c.latencyMs)}</span></div>)}
          {calls?.length === 500 && <div className="dim">first 500 shown</div>}</div>}
      </div> : null)}
    {full && <span className="dim">source: changes recorded here (NexusHub can't tell people from tools, so it says "admin access") and the call log (times only; queue wait not counted)</span>}
  </div>;
}

type PChip = { stage: string; name: string; ai: string; runs: number; failed: number; p50Ms: number | null };
type PStep = { id: string; kind: 'own'; name: string } | { id: string; kind: 'nexushub'; useCase: string; what: string | null; answerer: { recipeId: string; title: string; mode: string } | null; model: string | null;
  today: { calls: number; errors: number; p50Ms: number | null }; waiting: number; chips: PChip[] | null };
type PRun = { at: string; ms: number; ok: boolean; by: string | null; error?: string; via: string };
/** Product extras step 6 (§4, W2 "Flow with stages inside"): the product's flow, left to right. NexusHub's steps are its
 *  use cases; a recipe's stages show as chips with today's runs; a chip opens its runs. Your own steps sit around them. */
function ProductPipeline({ id, full, paused }: { id: string; full: boolean; paused: boolean }) {
  const [steps, setSteps] = useState<PStep[] | null>(null), [err, setErr] = useState(''), [name, setName] = useState('');
  const [open, setOpen] = useState<{ key: string; stage: string | null; label: string } | null>(null), [runs, setRuns] = useState<Array<PRun | HistCall> | null>(null);
  useEffect(() => { let live = true; req<{ steps: PStep[] }>(`/api/v1/products/${id}/pipeline`).then((r) => { if (live) setSteps(r.steps); }, (e) => { if (live) setErr(errOf(e)); }); return () => { live = false; }; }, [id]);
  const save = async (order: string[]) => { try { setSteps((await req<{ steps: PStep[] }>(`/api/v1/products/${id}/pipeline`, { method: 'PUT', body: JSON.stringify({ order }) })).steps); setErr(''); } catch (e) { setErr(errOf(e)); } };
  const show = (key: string, stage: string | null, label: string) => {
    if (open?.key === key && open.stage === stage) return setOpen(null);
    setOpen({ key, stage, label }); setRuns(null);
    req<{ runs?: PRun[]; calls?: HistCall[] }>(`/api/v1/products/${id}/pipeline/runs?useCase=${encodeURIComponent(key)}${stage ? `&stage=${encodeURIComponent(stage)}` : ''}`).then((r) => setRuns(r.runs ?? r.calls ?? []), (e) => setErr(errOf(e)));
  };
  if (err && !steps) return <div className="warn" role="alert">⚠ {err}</div>;
  if (!steps) return <>—</>;
  const order = steps.map((x) => x.id), edit = full && !paused;
  const move = (i: number, d: number) => { const o = [...order]; [o[i], o[i + d]] = [o[i + d], o[i]]; void save(o); };
  const nums = (n: number, failed: number, p50: number | null, word: string) => <span className="dim">{n} {word}{n === 1 ? '' : 's'}{failed ? <span style={{ color: 'var(--am)' }}> · {failed} failed</span> : ''} · median {secs(p50)}</span>;
  return <div data-guide="pr-pipeline" onClick={full ? (e) => e.stopPropagation() : undefined}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'stretch' }}>
      {!steps.length && <span className="dim">No use cases or steps yet.</span>}
      {steps.map((st, i) => <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {i > 0 && <span className="dim">→</span>}
        <div className="cardx" style={{ padding: '4px 8px', fontSize: 11, minWidth: 90, ...(st.kind === 'own' ? { borderStyle: 'dashed' } : {}) }}>
          {st.kind === 'own' ? <><b>{st.name}</b><div className="dim">{P_OWN}</div></> : <>
            <b title={st.what ?? undefined}>{st.useCase}</b>
            <div className="dim">{st.answerer ? `⛓ ${st.answerer.title} · ${st.answerer.mode}` : st.model ?? '—'}</div>
            {st.chips ? <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>{st.chips.map((c) => <span key={c.stage} className="btn gh" title={`${c.ai} · today: ${c.runs} runs, ${c.failed} failed, median ${secs(c.p50Ms)}`}
              style={{ fontSize: 10, marginTop: 0, padding: '1px 6px', ...(open?.key === st.useCase && open.stage === c.stage ? { outline: '1px solid var(--ac, #9be7ff)' } : {}) }}
              onClick={full ? () => show(st.useCase, c.stage, `${st.useCase} › ${c.name}`) : undefined}>{c.name} <span className="dim">{c.runs}{c.failed ? <span style={{ color: 'var(--am)' }}>·{c.failed}✕</span> : ''}</span></span>)}</div>
              : <span className={full ? 'lnk' : undefined} style={full ? { cursor: 'pointer' } : undefined} onClick={full ? () => show(st.useCase, null, `${st.useCase} · calls today`) : undefined}>one model</span>}
            <div>{nums(st.today.calls, st.today.errors, st.today.p50Ms, 'call')}{st.waiting ? <span style={{ color: 'var(--am)' }}> · {st.waiting} queued</span> : ''}</div>
          </>}
          {edit && <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
            {i > 0 && <span className="lnk" style={{ cursor: 'pointer' }} title="Move left" onClick={() => move(i, -1)}>‹</span>}
            {i < steps.length - 1 && <span className="lnk" style={{ cursor: 'pointer' }} title="Move right" onClick={() => move(i, 1)}>›</span>}
            {st.kind === 'own' && <span className="lnk" style={{ cursor: 'pointer' }} title="Remove this step" onClick={() => void save(order.filter((x) => x !== st.id))}>✕</span>}
          </div>}
        </div></div>)}
    </div>
    {edit && <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
      <input className="inp" aria-label="Name of your own step" placeholder="Your own step, e.g. Shoot" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} style={{ fontSize: 11 }} />
      {name.trim() && <span className="btn gh" style={{ fontSize: 11, marginTop: 0 }} onClick={() => { if (order.includes(`own:${name.trim()}`)) return setErr('That step is already there.'); void save([...order, `own:${name.trim()}`]).then(() => setName('')); }}>＋ Add step</span>}
    </div>}
    {full && open && <div style={{ marginTop: 8, fontSize: 11 }}><b>{open.label}</b> <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setOpen(null)}>✕</span>
      {!runs ? <div>—</div> : !runs.length ? <div className="dim">{open.stage ? 'No runs in the last 7 days.' : 'No calls today.'}</div> : runs.map((r, j) => <div key={j} className="gt" style={{ gridTemplateColumns: '90px minmax(0,1fr) 80px 60px' }}>
        <span className="dim">{new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' })}</span>
        {'via' in r ? <><span>{r.by ?? '—'} <span className="dim">· {r.via}</span>{r.error && <span className="dim"> · {r.error}</span>}</span><span className={r.ok ? 'ok' : 'dim'}>{r.ok ? 'answered' : 'failed'}</span><span className="dim">{secs(r.ms)}</span></>
          : <><span>{r.answeredBy === 'recipe' ? 'recipe' : r.model ?? '—'} <span className="dim">· {r.caller}</span></span><span className={r.outcome === 'ok' ? 'ok' : 'dim'}>{r.outcome === 'ok' ? 'answered' : r.outcome}</span><span className="dim">{r.outcome === 'queued' ? '—' : secs(r.latencyMs)}</span></>}
      </div>)}</div>}
    {full && <span className="dim">source: the call log and each recipe stage's runs today (times only) · your own steps are labels</span>}
  </div>;
}
const P_OWN = 'your step';

type GAnswer = { id: string; at: string; service: string; caller: string; expiresAt: string | null; latencyMs: number; by: string; answeredBy: string; question: string; answer: string; stars: number | null; taught: 'good' | 'avoid' | 'skipped' | null };
type GWork = { id: string; at: string; caller: string; title: string; text: string | null; url: string | null; ref: string | null; stars: number | null };
/** Product extras step 7 (§4, W3): the answers NexusHub gave the product (kept only as its data rule allows) and the
 *  product's finished work (sent back with its own key), both rated ★ by you. Ratings feed the recipe's track record. */
function ProductGallery({ id, name, full, paused }: { id: string; name: string; full: boolean; paused: boolean }) {
  const [g, setG] = useState<{ answers: GAnswer[]; work: GWork[]; answersHidden: boolean } | null>(null), [err, setErr] = useState(''), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => req<{ answers: GAnswer[]; work: GWork[]; answersHidden: boolean }>(`/api/v1/products/${id}/gallery`).then(setG, (e) => setErr(errOf(e))), [id]);
  useEffect(() => { void load(); }, [load]);
  const rate = async (kind: 'answer' | 'work', item: string, stars: number) => { try { await req(`/api/v1/products/${id}/gallery/${kind}/${item}/rating`, { method: 'PUT', body: JSON.stringify({ stars }) }); setErr(''); void load(); } catch (e) { setErr(errOf(e)); } };
  const starsOf = (kind: 'answer' | 'work', item: string, n: number | null) => full
    ? <span role="radiogroup" aria-label="Your rating">{[1, 2, 3, 4, 5].map((k) => <span key={k} role="radio" aria-checked={n === k} aria-label={`${k} star${k === 1 ? '' : 's'}`} style={{ cursor: 'pointer', color: n && k <= n ? 'var(--am)' : undefined }} className={n && k <= n ? undefined : 'dim'} onClick={() => void rate(kind, item, k)}>{n && k <= n ? '★' : '☆'}</span>)}</span>
    : <span className="dim">{n ? `★${n}` : 'not rated'}</span>;
  if (err && !g) return <div className="warn" role="alert">⚠ {err}</div>;
  if (!g) return <>—</>;
  const t = (iso: string) => when(iso);
  if (!full) return <div data-guide="pr-gallery">
    <div>{g.answersHidden ? 'answers hidden' : `${g.answers.length} answer${g.answers.length === 1 ? '' : 's'} kept`} · {g.work.length} finished work{g.work.length === 1 ? '' : 's'}</div>
    {[...g.work.slice(0, 1).map((w) => <div key={w.id}>▣ {w.title} {starsOf('work', w.id, w.stars)}</div>), ...g.answers.slice(0, 2).map((a) => <div key={a.id}>✉ {a.service} · {a.by} {starsOf('answer', a.id, a.stars)}</div>)]}
    {!g.answersHidden && !g.answers.length && !g.work.length && <span className="dim">Nothing yet: answers show here when a service keeps them (its data rule).</span>}
  </div>;
  return <div data-guide="pr-gallery" onClick={(e) => e.stopPropagation()}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    <b>Finished work from {name}</b>
    {!g.work.length ? <div className="dim">None yet. {name} sends it with one of its caller keys: POST /v1/products/{id}/work (once its own session adds that).</div> : g.work.map((w) => <div key={w.id} className="cardx" style={{ fontSize: 11, padding: '4px 8px', marginTop: 4 }}>
      <div><b>{w.title}</b> <span className="dim">· {t(w.at)} · from {w.caller}{w.ref ? ` · built on ${w.ref}` : ''}</span> {starsOf('work', w.id, w.stars)} <span className="lnk" style={{ cursor: 'pointer' }} title="Remove (a copy goes to the Trash)" onClick={async () => { try { await req(`/api/v1/products/${id}/gallery/work/${w.id}`, { method: 'DELETE' }); void load(); } catch (e) { setErr(errOf(e)); } }}>✕</span></div>
      {w.url && <a className="lnk" href={w.url} target="_blank" rel="noreferrer noopener">{w.url}</a>}
      {w.text && <div style={{ whiteSpace: 'pre-wrap', maxHeight: open === w.id ? undefined : 60, overflow: 'hidden' }}>{w.text}</div>}
      {w.text && w.text.length > 200 && <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === w.id ? null : w.id)}>{open === w.id ? 'less' : 'more'}</span>}
    </div>)}
    <div style={{ marginTop: 8 }}><b>Answers NexusHub gave</b> <span className="dim">· kept only as each service's data rule allows</span></div>
    {g.answersHidden ? <div className="dim">Hidden: {name}'s questions and answers are never shown here.</div> : !g.answers.length ? <div className="dim">None kept right now.</div> : g.answers.map((a) => <div key={a.id} className="cardx" style={{ fontSize: 11, padding: '4px 8px', marginTop: 4 }}>
      <div>{t(a.at)} · <b>{a.service}</b> <span className="dim">· {a.by} · {a.caller} · {secs(a.latencyMs)} · {a.expiresAt ? `kept until ${t(a.expiresAt)}` : 'kept, no end date'}</span> {starsOf('answer', a.id, a.stars)}</div>
      <div className="dim" title={a.question}>Q: {a.question.slice(0, 160)}</div>
      <div style={{ whiteSpace: 'pre-wrap', maxHeight: open === a.id ? undefined : 60, overflow: 'hidden' }}>{a.answer}</div>
      {!paused && <TeachRow product={id} answer={a} onDone={load} />}
      {a.answer.length > 200 && <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'less' : 'more'}</span>}
    </div>)}
    {!g.answersHidden && <TeachPanel product={id} paused={paused} seen={g.answers.map((a) => `${a.stars ?? ''}${a.taught ?? ''}`).join()} onChanged={load} />}
    <span className="dim">source: the kept calls and {name}'s own sends · your ★ also counts in a recipe's track record</span>
  </div>;
}

type Waiting = { version: string | null; lessons: number };
const waits = (w: Waiting) => [w.version ?? '', w.lessons ? `${w.lessons} new lesson${w.lessons === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
type Gate = { lessons?: number; problem: string | null; rated?: string | null; exam: { title: string } | null; recipe: { runId: string; value: number | null } | null; model: { label: string; runId?: string; value?: number | null } | null };
/** Product extras step 2 (§2.1): switch a use case to one of the product's recipes (live), after its exam — or a try
 *  when the use case has none — and back to the model. Queued answers come with the planner. */
function UseCaseSwitch({ product, uc, main, answerer, waiting, onChanged }: { waiting?: Waiting | null; product: string; uc: string; main: { provider: string; model: string } | null; answerer?: { recipeId: string; title: string; limitSec: number; mode: 'live' | 'queued' } | null; onChanged: () => void }) {
  const [open, setOpen] = useState(false), [rows, setRows] = useState<RecipeRow[]>([]), [rid, setRid] = useState(''), [g, setG] = useState<Gate | null>(null);
  const [q, setQ] = useState(''), [tried, setTried] = useState<string | null>(null), [good, setGood] = useState(false), [limit, setLimit] = useState(90), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [mode, setMode] = useState<'live' | 'queued'>('live');
  const base = `/api/v1/products/${product}/usecases/${encodeURIComponent(uc)}`;
  useEffect(() => { if (!open) return; let live = true; Promise.all([recipesApi.list(), productsApi.list()]).then(([r, p]) => { const mine = p.products.find((x) => x.id === product)?.settings?.recipes ?? []; if (live) setRows(r.recipes.filter((x) => mine.includes(x.id) && x.status === 'published')); }, (e) => setErr(errOf(e))); return () => { live = false; }; }, [open, product]);
  const gate = useCallback(async (id: string) => { if (!id) return setG(null); try { setG(await req<Gate>(`${base}/gate?recipeId=${id}`)); } catch (e) { setErr(errOf(e)); } }, [base]);
  const examRun = async (target: Record<string, unknown>) => { setBusy('exam'); setErr(''); try { await req(`/api/v1/exams/${encodeURIComponent(uc)}/runs`, { method: 'POST', body: JSON.stringify({ target }) }); } catch (e) { setErr(errOf(e)); } setBusy(''); };
  const act = async (method: string, body?: unknown) => { setErr(''); try { await req(`${base}/answerer`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setOpen(false); onChanged(); } catch (e) { setErr(errOf(e)); } };
  const ok = !!g && !g.problem && !g.rated && (g.exam ? g.recipe?.value != null && g.model?.value != null && g.recipe.value >= g.model.value : !!tried && good);
  if (!open) return <span className="btn gh" data-guide="uc-change" style={{ fontSize: 11, marginTop: 0 }} onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{answerer ? 'Change…' : 'Use a recipe…'}</span>;
  return (
    <div className="cardx" style={{ fontSize: 12, marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
      {err && <div className="warn" role="alert">⚠ {err}</div>}
      {answerer && <div style={{ marginBottom: 6 }}>{waiting && <div className="warn">⧗ {waits(waiting)} wait{waiting.version ? (waiting.lessons ? '' : 's') : waiting.lessons === 1 ? 's' : ''}: the approved version keeps answering until you examine it and press ✓ below.</div>}Now answered by <b>⛓ {answerer.title}</b> ({answerer.mode === 'queued' ? 'queued: a ticket now, the planner runs it' : `live, ${answerer.limitSec} s limit`}). <span className="btn gh" style={{ fontSize: 11, marginTop: 0 }} onClick={() => void act('DELETE')}>Back to the model</span></div>}
      <div><b>Recipe</b> <select className="inp" aria-label="Recipe to answer this use case" value={rid} onChange={(e) => { setRid(e.target.value); setTried(null); setGood(false); void gate(e.target.value); }}>
        <option value="">{rows.length ? 'Pick one of this product’s published recipes…' : 'No published recipes linked to this product yet'}</option>{rows.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.label}</option>)}</select></div>
      {g?.problem && <div className="warn">{g.problem}</div>}
      {g?.rated && <div className="warn">⚠ {g.rated} (Gallery › What your ratings teach)</div>}
      {g && !g.problem && (g.exam ? <div style={{ marginTop: 6 }}>
        <b>Exam: {g.exam.title}</b> — recipe <b>{g.recipe?.value ?? '—'}</b> vs model ({g.model?.label ?? '—'}) <b>{g.model?.value ?? '—'}</b>. It must score at least as well{g.lessons ? ` (with its ${g.lessons} lesson${g.lessons === 1 ? '' : 's'})` : ''}.<br />
        <span className="btn gh" style={{ fontSize: 11 }} onClick={() => void examRun({ kind: 'recipe', recipeId: rid })}>▶ Run the exam on the recipe</span>{' '}
        {main && <span className="btn gh" style={{ fontSize: 11 }} onClick={() => void examRun({ kind: 'model', provider: main.provider, model: main.model })}>▶ Run it on the model</span>}{' '}
        <span className="btn gh" style={{ fontSize: 11 }} onClick={() => void gate(rid)}>↻ Refresh scores</span> {busy && <span className="dim">starting…</span>}
        <div className="dim" style={{ fontSize: 11 }}>Exams run in the background (Models › Exams shows progress); press ↻ when they finish.</div>
      </div> : <div style={{ marginTop: 6 }}>
        <b>No exam for this use case:</b> try it once on a sample question, then decide.
        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}><input className="inp" style={{ flex: 1 }} aria-label="Sample question" value={q} placeholder="A question the product would send" onChange={(e) => setQ(e.target.value)} />
          <span className="btn gh" style={{ fontSize: 11, marginTop: 0 }} onClick={async () => { if (!q.trim()) return; setBusy('try'); setErr(''); try { const r = await req<{ text: string; ms: number }>(`${base}/try`, { method: 'POST', body: JSON.stringify({ recipeId: rid, question: q }) }); setTried(`${r.text}\n\n(${Math.round(r.ms / 1000)} s)`); } catch (e) { setErr(errOf(e)); } setBusy(''); }}>{busy === 'try' ? 'Running…' : '▶ Try once'}</span></div>
        {tried && <><pre style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto', fontSize: 11 }}>{tried}</pre><label><input type="checkbox" checked={good} onChange={(e) => setGood(e.target.checked)} /> The answer is good enough for {product}'s calls</label></>}
      </div>)}
      {g && !g.problem && <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {(['live', 'queued'] as const).map((m) => <span key={m} className={`opt${mode === m ? ' on' : ''}`} style={{ cursor: 'pointer' }} title={m === 'live' ? 'The product waits for the answer' : 'The product gets a ticket at once and collects the answer when the planner has run it'} onClick={() => setMode(m)}>{m === 'live' ? 'Live' : 'Queued'}</span>)}
        {mode === 'live' ? <><span className="dim">time limit</span><input className="inp" type="number" min={10} max={600} style={{ width: 70 }} aria-label="Time limit in seconds" value={limit} onChange={(e) => setLimit(Number(e.target.value))} /><span className="dim">s, then the model answers</span></>
          : <span className="dim">a ticket now; the planner runs it in the next free window (Machines › Planner); if it can't, the model answers</span>}
        <span className="btn gh" style={ok ? { borderColor: '#5affc0', color: '#5affc0', marginTop: 0 } : { opacity: 0.45, marginTop: 0 }} onClick={() => ok && void act('PUT', { recipeId: rid, mode, limitSec: limit, triedOk: !g.exam && good, confirm: true })}>✓ Switch to the recipe</span>
      </div>}
      <span className="lnk" style={{ cursor: 'pointer', fontSize: 11 }} onClick={() => setOpen(false)}>close</span>
    </div>
  );
}

export function Products() {
  const { pathname, search } = useLocation();
  const askKey = new URLSearchParams(search).get('keys'); // Home's "Make key ↗": open SERVICE KEYS with the mint panel
  const nav = useNavigate();
  const PR = listed(), IDS = Object.keys(PR), p = IDS.find((k) => pathname.split('/')[2] === k) ?? 'cineforge';
  const P = PR[p];
  const [d, setD] = useState<Data>({ prod: [], projs: [], svc: [], plat: null, board: null, live: null, fleet: null, lay: null, err: '' });
  const load = useCallback(async () => {
    const r = await Promise.allSettled([productsApi.services(), productsApi.platform(), productsApi.exams(), productsApi.live(), productsApi.fleet(), productsApi.layouts(), productsApi.list(), productsApi.projects()]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((o) => ({
      prod: v(r[6], { products: o.prod }).products, projs: v(r[7], { projects: o.projs }).projects,
      svc: v(r[0], { services: o.svc }).services, plat: v(r[1], o.plat), board: v(r[2], o.board), live: v(r[3], o.live), fleet: v(r[4], o.fleet), lay: v(r[5], o.lay),
      err: r.some((x) => x.status === 'rejected') ? 'Some data could not be read; what is shown may be out of date.' : '',
    }));
  }, []);
  useEffect(() => { const first = setTimeout(load, 0), t = setInterval(load, 30_000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);

  const [big, setBig] = useState<string | null>(askKey ? 'keys' : null);
  const [edit, setEdit] = useState<Tile[] | null>(null); // the draft while ✎ Edit template is open
  const [note, setNote] = useState('');
  const [ov, setOv] = useState<null | 'mint' | 'new'>(askKey ? 'mint' : new URLSearchParams(search).get('new') === '1' ? 'new' : null);
  const [mint, setMint] = useState({ service: askKey ?? '', caller: '', shown: '' });
  const [toast, setToast] = useState('');
  const [sure, setSure] = useState(false); // phase 9: Pause / Resume Confirm
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 8000); };
  const pick = (k: string) => { setBig(null); setEdit(null); setOv(null); setNote(''); nav(`/products/${k}`); };

  // ---------- this product's slice of the real data
  const svc = d.svc.filter((s) => P.re.test(`${s.id} ${s.label}`));
  const ucs = Object.entries(d.plat?.useCases ?? {}).filter(([k, u]) => P.re.test(`${k} ${u.product}`)).map(([k]) => k);
  const deps = (d.plat?.deployments ?? []).filter((x) => !x.key.startsWith('seat.') && !x.key.startsWith('yuga.') && (ucs.includes(x.useCase ?? x.key) || P.re.test(x.key)));
  const label = (model?: string) => (model ? d.svc.find((s) => s.servedBy?.model === model)?.servedBy?.modelLabel ?? model : '—');
  const calls = (d.live?.day.byService ?? []).filter((g) => svc.some((s) => s.id === g.key));
  const total = calls.reduce((n, g) => n + g.calls, 0), errs = calls.reduce((n, g) => n + Object.values(g.failures).reduce((a, b) => a + b, 0), 0);
  const exams = (d.board?.exams ?? []).filter((e) => P.re.test(e.useCase) || (e.useCase.startsWith('rated.') && (ucs.includes(e.useCase.slice(6)) || deps.some((x) => x.key === e.useCase.slice(6)))));
  const st = d.prod.find((x) => x.id === p), myProjects = d.projs.filter((x) => x.product === P.n); // phase 9
  const keys = svc.flatMap((s) => s.keys.map((k) => ({ ...k, label: s.label })));
  const lay = d.lay?.layouts[p];
  const tiles = lay?.tiles ?? fromAreas(START[p] ?? START.ashbound);
  const live = svc.filter((s) => s.stage === 'live').length, planned = svc.length - live;
  const rules = [...new Set(svc.map((s) => s.dataRule.split('. ')[0].replace(/\.$/, '')))].filter((r) => !/^No model/.test(r));
  const hosts = [...new Set(deps.map((x) => x.primary?.provider).filter((x): x is string => !!x))];

  // Product extras step 1 (§2.3): the product's toolbelt limit; its projects can only narrow it.
  const ps: ProductSettings = st?.settings ?? { recipes: [], toolbelt: 'all', toolbeltItems: [] };
  const setTools = async (toolbelt: 'all' | 'pick', toolbeltItems: string[]) => { try { await req(`/api/v1/products/${p}/toolbelt`, { method: 'PUT', body: JSON.stringify({ toolbelt, toolbeltItems }) }); await load(); } catch (e) { flash(`Not saved: ${errOf(e)}`); } };
  const tools = (
    <div data-guide="pr-tools" style={{ marginTop: 4 }} onClick={(e) => e.stopPropagation()}><b>Toolbelt</b>{' '}
      {(['all', 'pick'] as const).map((x) => <span key={x} className={`opt${ps.toolbelt === x ? ' on' : ''}`} style={{ cursor: st?.paused ? 'default' : 'pointer' }} onClick={() => !st?.paused && ps.toolbelt !== x && void setTools(x, [])}>{x === 'all' ? 'Everything on' : `Pick for ${P.n}`}</span>)}
      <ToolbeltTicks tm={ps.toolbelt} items={ps.toolbeltItems} onChange={(x) => void setTools(ps.toolbelt, x)} disabled={!!st?.paused} scope="product" />
      <div className="dim" style={{ fontSize: 11 }}>The limit for every {P.n} project (they can only narrow it). Recipes answering {P.n}'s calls will get its Auto add-ons only.{st?.paused ? ` ${pausedWords(P.n)}` : ''}</div>
    </div>
  );
  const body = (m: string, full: boolean): ReactNode => {
    switch (m) {
      case 'over': return <><b>{P.n}</b> · {P.what}<br /><span className="dim">Status: {svc.length ? `${live} service${live === 1 ? '' : 's'} live${planned ? ` · ${planned} planned` : ''}` : '—'}</span>
        {full && svc.map((s) => <div key={s.id} className="gt" style={{ gridTemplateColumns: '1fr auto' }}><span>{s.label}</span><span className={s.available ? 'ok' : 'dim'}>{s.problem ? `⚠ ${s.problem}` : s.available ? '● available' : '○ not available'}</span></div>)}</>;
      case 'uses': return <table><tbody>
        {deps.map((x) => { const an = st?.settings?.answers?.[x.key]; return <tr key={x.key}><td>{x.key}</td>
          <td className="dim">{an ? <span style={{ color: 'var(--tx)' }}>⛓ {an.title} <span className="dim">· {an.mode === 'queued' ? 'queued (ticket, then the planner)' : `live · ${an.limitSec} s`}, then {label(x.primary?.model)}</span>{st?.waiting?.[x.key] && <span style={{ color: 'var(--am)' }}> · ⧗ {waits(st.waiting[x.key])} to examine</span>}</span> : <>{label(x.primary?.model)}{x.fallbacks?.[0] ? ` · ${label(x.fallbacks[0].model)} fallback` : ''}</>}
            {full && !st?.paused && <div><UseCaseSwitch product={p} uc={x.key} main={x.primary ? { provider: x.primary.provider, model: x.primary.model } : null} answerer={an} waiting={st?.waiting?.[x.key] ?? null} onChanged={() => void load()} /></div>}</td>
          <td><span className="pill" style={{ color: x.stage === 'live' ? '#5affc0' : '#ffd15a' }}>{x.stage}</span></td></tr>; })}
        {full && P.custom && !st?.paused && <tr><td colSpan={3}><AddUseCase product={p} onAdded={() => void load()} /></td></tr>}
        {svc.filter((s) => s.kind !== 'model').map((s) => <tr key={s.id}><td>{s.id}</td><td className="dim">{s.label}</td><td><span className="pill" style={{ color: s.stage === 'live' ? '#5affc0' : '#ffd15a' }}>{s.stage}</span></td></tr>)}
        {!deps.length && !svc.length && <tr><td className="dim">—</td></tr>}
      </tbody></table>;
      case 'health': return <>Calls today <b>{d.live ? total : '—'}</b> · errors <b>{d.live ? errs : '—'}</b> · p50 <b>{calls.length === 1 && calls[0].p50Ms !== null ? `${(calls[0].p50Ms / 1000).toFixed(1)} s` : '—'}</b><br />
        <span className="dim">source: NexusHub call log · "—" until measured{calls.length > 1 ? ' · per use case below when grown' : ''}</span>
        {full && calls.map((g) => <div key={g.key} className="gt" style={{ gridTemplateColumns: '1fr auto' }}><span>{d.live?.names?.services[g.key] ?? g.key}</span><span>{g.calls} calls · p50 {g.p50Ms === null ? '—' : `${(g.p50Ms / 1000).toFixed(1)} s`}</span></div>)}
        {full && svc.filter((s) => s.usage?.keptCalls != null).map((s) => <div key={s.id} className="dim" style={{ fontSize: 12 }}>{s.label}: {String(s.usage?.keptCalls)} calls kept</div>)}</>;
      case 'proj': return <>{myProjects.length ? myProjects.slice(0, full ? 50 : 4).map((x) => <div key={x.id} className="lnk" style={{ cursor: 'pointer' }} onClick={(ev) => { ev.stopPropagation(); nav(`/chats/p/${x.id}`); }}>{st?.locked ? '🔒 ' : ''}{x.name}</div>) : '—'}<br />
        <span className="dim">{st?.paused ? `paused: no new projects in ${P.n}` : `＋ New project from Chats → Move to product (takes ${P.n}'s rules)`}</span></>;
      case 'rules': return <>{full ? svc.map((s) => <div key={s.id} className="gt" style={{ gridTemplateColumns: '220px 1fr' }}><b>{s.label}</b><span>{s.dataRule}</span></div>) : rules.length ? rules.map((r) => <div key={r}>{r}</div>) : '—'}{tools}</>;
      case 'hist': return <>{(lay?.versions ?? []).slice(0, full ? 20 : 2).map((v) => <div key={v.at}>Template saved {when(v.at)} <span className="dim">· {v.modules} modules</span></div>)}
        {!lay?.versions.length && <span className="dim">Starting template (the approved mockup's), not changed yet<br /></span>}
        <ProductHistory id={p} full={full} /></>;
      case 'exams': return <>{exams.length ? exams.slice(0, full ? 20 : 3).map((e) => {
        const r = [...e.results].filter((x) => x.finishedAt).sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)))[0];
        return <div key={e.useCase} title={e.stale ?? undefined}>{e.title}: <b>{r ? `${r.headline.name} ${pct(r.headline.value)}` : '—'}</b> <span className="dim">{r ? `· ${r.label} · ${when(r.finishedAt)}` : '· not run'}</span>{e.stale && <span className="pill" style={{ color: '#ffd15a', marginLeft: 6 }}>stale, not run</span>}</div>;
      }) : '—'}<span className="dim">source: NexusHub exams · "—" if not run</span></>;
      case 'req': return <ProductRequests key={p} id={p} name={P.n} full={full} paused={!!st?.paused} linked={st?.settings?.recipes ?? []} />;
      case 'code': return <ProductSession key={p} id={p} name={P.n} full={full} paused={!!st?.paused} locked={!!st?.locked} />;
      case 'mach': return <>{hosts.length ? hosts.map((h) => { const f = d.fleet?.machines.find((x) => x.providerId === h); return <div key={h}>{machine(h)} <span className={f?.online ? 'ok' : 'dim'}>{f ? (f.online ? '● online' : '○ not answering') : '—'}</span></div>; }) : '—'}
        <span className="dim">priority on 419c — <NotBuilt what="tenancy" /> · floor 24 GB · quiet hours</span></>;
      case 'keys': return <>{keys.length ? `${keys.length} key${keys.length === 1 ? '' : 's'} · stored hashed` : <span style={{ color: 'var(--am)' }}>⧗ no key yet: you mint it</span>}<br />
        {full && keys.map((k) => <div key={k.id} className="gt" style={{ gridTemplateColumns: '1fr auto' }}><span>{k.caller} <span className="dim">· {k.label}</span></span><span className="dim">made {when(k.createdAt)} · last used {when(k.lastUsedAt)}</span></div>)}
        <span className="dim">never shown; minted by you</span><br />
        <span className="btn gh" data-guide="mint" style={{ fontSize: 11 }} onClick={(e) => { e.stopPropagation(); setMint({ service: svc.find((s) => s.kind === 'model')?.id ?? '', caller: '', shown: '' }); setOv('mint'); }}>＋ Mint a key…</span></>;
      case 'pipe': return <ProductPipeline id={p} full={full} paused={!!st?.paused} />;
      case 'gal': return <ProductGallery key={p} id={p} name={P.n} full={full} paused={!!st?.paused} />;
      case 'rec': return <ProductRecipes id={p} name={P.n} linked={st?.settings?.recipes ?? []} paused={!!st?.paused} onChanged={() => void load()} />;
      default: return null;
    }
  };
  const head = (m: string, extra?: ReactNode) => <h4 style={{ color: M[m][1] }}>{M[m][0]}{extra}</h4>;

  // ---------- view: Mondrian mosaic; a clicked module grows, the rest shrink to a column on the right
  const mosaic = () => {
    const ms = tiles.map((t) => t.m);
    if (big && ms.includes(big)) {
      const rest = ms.filter((m) => m !== big);
      return (
        <div className="pm" style={{ gridTemplateColumns: '2.2fr 1fr', gridTemplateRows: `repeat(${rest.length},1fr)` }}>
          <div className="md big" style={{ gridRow: '1/-1', borderTopColor: M[big][1], overflow: 'auto' }}>
            {head(big, <span className="lk2" data-guide="shrink" style={{ cursor: 'pointer' }} onClick={() => setBig(null)}>✕ shrink</span>)}
            <div style={{ fontSize: 14 }}>{body(big, true)}</div>
          </div>
          {rest.map((m) => <div key={m} className="md" data-guide={`md-${m}`} style={{ borderTopColor: M[m][1] }} onClick={() => setBig(m)}>{head(m)}</div>)}
        </div>
      );
    }
    return (
      <div className="pm" style={{ gridTemplateColumns: `repeat(${COLS},1fr)`, gridTemplateRows: `repeat(${ROWS},1fr)` }}>
        {tiles.map((t) => (
          <div key={t.m} className="md" data-guide={`md-${t.m}`} style={{ gridColumn: `${t.x + 1} / span ${t.w}`, gridRow: `${t.y + 1} / span ${t.h}`, borderTopColor: M[t.m][1] }} onClick={() => setBig(t.m)}>
            {head(t.m, <span className="lk2">⤢</span>)}{body(t.m, false)}
          </div>
        ))}
      </div>
    );
  };

  // ---------- edit: PT2 free grid. Drag a module to move it, its corner to resize, a palette item to add it.
  const grid = () => document.querySelector('.m-product .cv');
  const cellAt = (cx: number, cy: number) => {
    const r = grid()!.getBoundingClientRect();
    return { x: Math.floor(((cx - r.left) / r.width) * COLS), y: Math.floor(((cy - r.top) / r.height) * ROWS), cw: r.width / COLS, ch: r.height / ROWS, inside: cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom };
  };
  const start = (e: RPointerEvent, m: string, mode: Drag['mode']) => {
    if (!edit) return;
    e.preventDefault(); e.stopPropagation();
    const g: Drag = { m, mode, sx: e.clientX, sy: e.clientY, orig: edit.find((t) => t.m === m) ?? null, moved: false };
    const move = (ev: PointerEvent) => {
      if (!grid()) return;
      if (Math.abs(ev.clientX - g.sx) + Math.abs(ev.clientY - g.sy) > 4) g.moved = true;
      if (!g.orig || g.mode === 'add') return;
      const c = cellAt(ev.clientX, ev.clientY), dx = Math.round((ev.clientX - g.sx) / c.cw), dy = Math.round((ev.clientY - g.sy) / c.ch), o = g.orig;
      const next = g.mode === 'move'
        ? { ...o, x: Math.min(Math.max(0, o.x + dx), COLS - o.w), y: Math.min(Math.max(0, o.y + dy), ROWS - o.h) }
        : { ...o, w: Math.min(Math.max(1, o.w + dx), COLS - o.x), h: Math.min(Math.max(1, o.h + dy), ROWS - o.y) };
      setEdit((cur) => cur && cur.map((t) => (t.m === g.m ? next : t)));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (g.mode === 'add' && grid()) {
        const c = cellAt(ev.clientX, ev.clientY);
        if (g.moved && c.inside) place(g.m, Math.min(c.x, COLS - 1), Math.min(c.y, ROWS - 1));
      }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  /** Adds a module at a cell (dropped there) or at the first free spot (clicked), shrinking it until it fits. */
  const place = (m: string, at?: number, row?: number) => {
    if (!edit || edit.some((t) => t.m === m)) return;
    for (const [w, h] of [[3, 2], [2, 2], [2, 1], [1, 1]]) {
      const spots = at === undefined ? Array.from({ length: COLS * ROWS }, (_, i) => [i % COLS, Math.floor(i / COLS)]) : [[Math.min(at, COLS - w), Math.min(row!, ROWS - h)]];
      for (const [x, y] of spots) {
        const t = { m, x, y, w, h };
        if (x + w <= COLS && y + h <= ROWS && !clash(t, edit)) { setEdit([...edit, t]); setNote(''); return; }
      }
    }
    setNote(`No free space for ${M[m][0].toLowerCase()}${at === undefined ? '' : ' there'}: remove or shrink a module first.`);
  };
  const overlap = (edit ?? []).filter((t) => clash(t, edit ?? [])).map((t) => M[t.m][0].toLowerCase());
  const save = async () => {
    if (!edit) return;
    if (overlap.length) return void setNote('Modules overlap (red outline): move one to a free spot before saving.');
    if (JSON.stringify(edit) === JSON.stringify(tiles)) return void flash('Nothing changed, so no new version was saved.');
    try { await productsApi.saveLayout(p, edit); setNote(''); flash(`✓ Template saved · only ${P.n} changed · the old one is kept for undo`); }
    catch (e) { setNote(`Not saved: ${e instanceof Error ? e.message : e}`); }
    await load();
  };
  const undo = async () => {
    try { const r = await productsApi.undoLayout(p); setEdit(r.tiles ?? fromAreas(START[p] ?? START.ashbound)); setNote(''); flash(`↶ ${P.n} is back on its previous template`); }
    catch (e) { setNote(`Not undone: ${e instanceof Error ? e.message : e}`); }
    await load();
  };
  const editor = (draft: Tile[]) => (
    <div style={{ display: 'grid', gridTemplateColumns: '210px minmax(0,1fr) 300px', height: '100%' }}>
      <div style={{ padding: 10, borderRight: '1px solid var(--ln)', overflow: 'hidden' }}>
        <div className="dim" style={{ fontSize: 10, letterSpacing: '.1em', marginBottom: 6 }}>MODULES · drag onto the grid, or click</div>
        <div className="pal">{Object.entries(M).map(([k, v]) => {
          const on = draft.some((t) => t.m === k);
          return <div key={k} data-guide={`pal-${k}`} title={v[2]} style={{ borderLeftColor: v[1], opacity: on ? 0.4 : 1, cursor: on ? 'default' : 'grab', touchAction: 'none' }}
            onPointerDown={on ? undefined : (e) => start(e, k, 'add')} onClick={on ? undefined : () => place(k)}>{v[0].toLowerCase()}{CORE.includes(k) ? <span className="dim"> · core</span> : ''}</div>;
        })}</div>
      </div>
      <div style={{ minWidth: 0, minHeight: 0 }}>
        <div className="cv" style={{ gridTemplateRows: `repeat(${ROWS},1fr)`, backgroundSize: `calc(100%/${COLS}) calc(100%/${ROWS})` }}>
          {draft.map((t) => (
            <div key={t.m} className={`md${clash(t, draft) ? ' bad' : ''}`} style={{ gridColumn: `${t.x + 1} / span ${t.w}`, gridRow: `${t.y + 1} / span ${t.h}`, borderTopColor: M[t.m][1], cursor: 'move', touchAction: 'none', userSelect: 'none' }}
              onPointerDown={(e) => start(e, t.m, 'move')}>
              {head(t.m, CORE.includes(t.m) ? <span className="lk2">core</span>
                : <span className="lk2" data-guide={`x-${t.m}`} style={{ cursor: 'pointer' }} title="Remove" onPointerDown={(e) => e.stopPropagation()} onClick={() => setEdit(draft.filter((x) => x.m !== t.m))}>✕</span>)}
              <span className="rs" title="Drag to resize" onPointerDown={(e) => start(e, t.m, 'size')} />
            </div>
          ))}
        </div>
      </div>
      <div style={{ padding: 12, borderLeft: '1px solid var(--ln)', overflow: 'hidden', fontSize: 12 }}>
        <div className="fr" style={{ gridTemplateColumns: '90px 1fr' }}><b>AIs</b><div>{deps.length ? [...new Set(deps.map((x) => label(x.primary?.model)))].map((l) => `⌂ ${l}`).join(' · ') : '—'}</div></div>
        <div className="fr" style={{ gridTemplateColumns: '90px 1fr' }}><b>Toolbelt</b><div>— <NotBuilt what="product toolbelt" /></div></div>
        <div className="fr" style={{ gridTemplateColumns: '90px 1fr' }}><b>Recipes</b><div>— <NotBuilt what="product recipes" /></div></div>
        <div className="fr" style={{ gridTemplateColumns: '90px 1fr' }}><b>Rules</b><div>{rules.length ? rules.join(' · ') : '—'}</div></div>
        <div style={{ marginTop: 10 }}><span className="go" data-guide="save" style={{ cursor: 'pointer' }} onClick={save}>Save template ▸</span></div>
        <div className="dim" style={{ marginTop: 6 }}>Saving updates only {P.n}'s workspace</div>
        <div style={{ marginTop: 10 }}>
          {lay?.versions.length ? <span className="btn gh" data-guide="undo" style={{ fontSize: 11 }} onClick={undo}>↶ Undo last save</span> : dimBtn('↶ Undo last save')}
          <span className="dim" style={{ marginLeft: 6 }}>{lay?.versions.length ? `${lay.versions.length} saved version${lay.versions.length === 1 ? '' : 's'} kept` : 'nothing saved yet'}</span>
        </div>
        {(note || overlap.length > 0) && <div style={{ marginTop: 10, color: 'var(--am)' }}>{note || `${overlap.join(' and ')} overlap: move one to a free spot.`}</div>}
        <div className="dim" style={{ marginTop: 10 }}>Core modules can be moved, not removed. Modules snap to the 12-column grid; resize from the corner ⤡.</div>
      </div>
    </div>
  );

  return (
    <div className="m-product" style={{ display: 'contents' }}>
      <Top>
        <span style={{ color: P.c }}>■</span><b>{P.n}</b><span className="chip">product{edit ? ' · editing template' : ''}</span>
        {st?.locked && <span className="chip" data-guide="pr-locked" style={{ color: '#5affc0', borderColor: '#5affc0' }} title="Every project here stays inside NexusHub: only local models, and the switch can't be turned off.">🔒 Stays inside NexusHub</span>}
        {st?.paused && <span className="chip" data-guide="pr-paused" style={{ color: '#ffd15a', borderColor: '#ffd15a' }} title="Read-only: its projects, runs and exams stay; nothing new starts.">⏸ Paused · read-only</span>}
        {st?.pausable && (sure ? <span className="chip">{st.paused ? `Resume ${P.n}? New projects and runs open again.` : `Pause ${P.n}? It becomes read-only.`} <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => void productsApi.setPaused(p, !st.paused).then(() => { setSure(false); return load(); }, (e) => flash(String(e instanceof Error ? e.message : e)))}>✓ Confirm</span> <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => setSure(false)}>Cancel</span></span>
          : <span className="chip mv" style={{ cursor: 'pointer' }} data-guide="pr-resume" onClick={() => setSure(true)}>{st.paused ? '▶ Resume…' : '⏸ Pause…'}</span>)}
        {P.custom && <UndoMade key={p} product={p} name={P.n} onUndone={() => void load().then(() => nav('/products/cineforge'))} />}
        <span style={{ flex: 1 }} />
        {edit
          ? <span className="chip" data-guide="leave" style={{ cursor: 'pointer' }} onClick={() => { setEdit(null); setNote(''); }}>{JSON.stringify(edit) === JSON.stringify(tiles) ? '✓ Done' : <>Leave editing <span className="dim">(unsaved changes are dropped)</span></>}</span>
          : <span className="chip" data-guide="edit" style={{ cursor: 'pointer' }} onClick={() => { setOv(null); setBig(null); setEdit(tiles.map((t) => ({ ...t }))); }}>✎ Edit template</span>}
      </Top>
      <div className="body" style={{ minHeight: 0, position: 'relative', gridTemplateColumns: '250px minmax(0,1fr)' }}>
        <div className="tree">
          <h4>PRODUCTS <span data-guide="p-new" title="Make a product" style={{ float: 'right', color: 'var(--cy)', cursor: 'pointer' }} onClick={() => setOv('new')}>＋</span></h4>
          {IDS.map((k) => (
            <div key={k} className={`it ${k === p ? 'on' : ''}`} data-guide={`p-${k}`} aria-current={k === p ? 'page' : undefined} style={{ cursor: 'pointer' }} onClick={() => pick(k)}>
              <span style={{ color: PR[k].c }}>■</span> {PR[k].n}
            </div>
          ))}
          {d.err && <div className="dim" style={{ fontSize: 11, marginTop: 12, color: 'var(--am)' }}>{d.err}</div>}
        </div>
        <div style={{ minHeight: 0, minWidth: 0 }}>{edit ? editor(edit) : mosaic()}</div>
        {ov && overlay()}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );

  function overlay() {
    const close = () => { setOv(null); setMint({ service: '', caller: '', shown: '' }); };
    const X = <span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span>;
    const inp = { background: '#03050a', border: '1px solid var(--ln)', color: 'var(--tx)', padding: '5px 7px', font: 'inherit' } as const;
    if (ov === 'mint') {
      const models = svc.filter((s) => s.kind === 'model');
      return (<div className="ov dr">{X}<h3>Mint a service key · {P.n}</h3>
        {mint.shown ? <>
          <div className="gt"><span>⚠</span><span>Copy it now. NexusHub keeps only a scrambled (hashed) copy and can never show this key again.</span></div>
          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, border: '1px solid var(--am)', padding: 8, wordBreak: 'break-all', userSelect: 'all', marginTop: 8 }}>{mint.shown}</div>
        </> : <>
          <div className="kv" style={{ gridTemplateColumns: '90px 1fr', borderTop: 0 }}>
            <div>Service</div><div><select style={inp} value={mint.service} onChange={(e) => setMint({ ...mint, service: e.target.value })}>{models.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
            <div>Who uses it</div><div><input style={{ ...inp, width: '100%' }} placeholder={`e.g. ${p}`} value={mint.caller} onChange={(e) => setMint({ ...mint, caller: e.target.value })} /></div>
          </div>
          <div className="gt"><span>🔒</span><span>The key is shown once, here, right after you mint it. Only its hash is stored.</span></div>
          <div style={{ marginTop: 12 }}>
            <button className="btn pri" data-guide="mint-ok" disabled={!mint.caller.trim() || !mint.service} style={{ fontSize: 12, marginRight: 6, opacity: mint.caller.trim() ? 1 : 0.5 }} onClick={async () => {
              try { const r = await productsApi.mintKey(mint.service, mint.caller.trim()); setMint({ ...mint, shown: r.apiKey }); } catch (e) { flash(`Not minted: ${e instanceof Error ? e.message : e}`); }
              await load();
            }}>Mint key</button>
            <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Cancel</span>
          </div>
        </>}
      </div>);
    }
    return (<div className="ov dlg" style={{ width: 920, top: 60, maxHeight: 'calc(100% - 80px)', overflow: 'auto' }}>{X}<NewProduct project={new URLSearchParams(search).get('project')} onClose={() => { setOv(null); if (search) nav(pathname, { replace: true }); }} onMade={(id) => { setOv(null); setBig(null); void load().then(() => nav(`/products/${id}`, { replace: true })); }} /></div>);
  }
}
