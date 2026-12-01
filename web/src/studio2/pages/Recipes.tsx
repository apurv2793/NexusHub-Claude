import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { answerLayout, ARROWS, BLANKS, CHAT_FIELDS, checkRecipe, defaultPrompt, fillPrompt, hasPrompt, tidy, unknownBlanks, usesAi, versionLabel, type BlockKind, type CheckLine, type Link, type RecipeAi, type RecipeBody, type Stage } from '../../../../shared/recipes.ts';
import { useNavigate } from 'react-router';
import { compareVersions, flagsText, scoreAvg, starsAvg, tokensPerRun, versionsOf, versionStats, type TrackRun } from '../../../../shared/trackRecord.ts';
import { starsText, timeText } from '../../../../shared/history.ts';
import { NotBuilt, Top } from '../frame';
import { ws } from '../api/workspace';
import { AskBar, RuleCheck } from './RecipeAsk';
import { recipesApi, type Asked, type FullRecipe, type RecipeRow, type Run } from '../api/recipes';
import { req } from '@/lib/api';
import { BUILTIN_TOOLS, type AddonState } from '../../../../shared/toolbelt.ts';

// Recipe studio (spec: "Recipe studio" FINAL + features, 19 Nov; mockups recipe-studio-guide.html and
// models-machines-settings-recipes.html: rframe, startv, rc2, rc3, canvas2, testv, side). Same markup and classes.
// Describe, Stages and Canvas edit one recipe. ✓ Check runs live (shared/recipes.ts); the server re-checks at Publish.

const LC = '#5affc0', NW = 170, NH = 64;
const IN: CSSProperties = { color: 'var(--tx)', font: 'inherit', width: '100%' };
const EMPTY: RecipeBody = { title: 'New recipe', stages: [], links: [], chatView: { turn: '', view: '', result: '', terminal: '' } };
const SUGGEST: Record<string, string> = { turn: 'one stage = one block', view: 'Stages', result: 'the last stage card' };
const KIND: Record<BlockKind, string> = { ai: 'AI step', you: 'Decide', tool: 'Tool step', merge: 'Merge', decision: 'Decision', note: 'Note' };
const PAL: Array<[string, string, BlockKind | 'par']> = [['pal-ai', '✦ AI step', 'ai'], ['pal-you', '👤 You (judge)', 'you'], ['pal-par', '⇉ Side by side', 'par'], ['pal-mer', '⊕ Merge', 'merge'], ['pal-dec', '◆ Decision', 'decision'], ['pal-tool', '🧰 Tool step', 'tool'], ['pal-note', '📝 Note', 'note']];
const SUB_C: Record<string, string> = { 'cloud:claude': '#ff9a5a', 'cloud:alibaba': '#ffd15a', 'cloud:gemini': '#6fb6ff', 'cloud:kimi': '#3fe0d0' };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const nid = () => crypto.randomUUID().slice(0, 8);
const bodyOf = (r: RecipeBody): RecipeBody => ({ title: r.title, stages: r.stages, links: r.links, chatView: r.chatView });
const lbl = (t: string) => <div style={{ color: 'var(--cy)', fontSize: 10, letterSpacing: '.12em', margin: '12px 0 3px' }}>{t}</div>;
const pop: CSSProperties = { position: 'absolute', right: 12, top: 12, width: 290, background: '#06141c', border: '1px solid var(--cy)', boxShadow: '0 8px 30px #000', padding: '10px 12px', fontSize: 12, lineHeight: 1.5, zIndex: 3 };
const opt: CSSProperties = { cursor: 'pointer', padding: '1px 0' };
type Mode = 'start' | 'describe' | 'stages' | 'canvas' | 'test' | 'track';

export function Recipes() {
  const nav = useNavigate();
  // Phase 6a (RC-4): ⚡ Run now asks only the question; ▶ Run with checks opens the New chat launcher pre-filled.
  const [runQ, setRunQ] = useState<string | null>(null), [giveRun, setGiveRun] = useState(false);
  const [d, setD] = useState<{ rows: RecipeRow[]; ais: RecipeAi[]; err: string }>({ rows: [], ais: [], err: '' });
  const [selId, setSelId] = useState<string | null>(null); // '' = a new recipe, not saved yet
  const [cur, setCur] = useState<FullRecipe | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [draft, setDraft] = useState<RecipeBody>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [hist, setHist] = useState<{ undo: RecipeBody[]; redo: RecipeBody[] }>({ undo: [], redo: [] });
  const [mode, setMode] = useState<Mode>('stages');
  const [side, setSide] = useState<'' | 'check' | 'chatview' | 'publish'>('');
  const [chk, setChk] = useState<CheckLine[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(''); // grown stage
  const [hl, setHl] = useState(''); // where a fix ▸ jumped to: `${stage}:${field}` or 'name'
  const [ov, setOv] = useState<'' | 'menu' | 'runs' | 'retire'>('');
  const [toast, setToast] = useState('');
  const [said, setSaid] = useState('');
  const [sample, setSample] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState('');
  // canvas
  const [sel, setSel] = useState('');
  const [arrow, setArrow] = useState<number | null>(null);
  const [dot, setDot] = useState('');
  const [linking, setLinking] = useState('');
  const [zoom, setZoom] = useState(1);
  const [prev, setPrev] = useState(false);
  // stage prompt editor (phase 6b): one editor is open at a time (a grown Stages card or the Canvas side panel)
  const pr = useRef<HTMLTextAreaElement>(null);
  const [drafting, setDrafting] = useState('');
  const [draftBy, setDraftBy] = useState<Record<string, string>>({});
  // Area 4: what the local model changed on the canvas, until it is kept, undone or edited; and what is being waited for.
  const [asked, setAsked] = useState<(Asked & { after: RecipeBody }) | null>(null);
  const [waiting, setWaiting] = useState<'' | 'draft' | 'ask'>('');
  const [askErr, setAskErr] = useState('');
  const now = useRef<{ draft: RecipeBody; selId: string | null; token: number; stop: AbortController | null }>({ draft: EMPTY, selId: null, token: 0, stop: null });
  // track record (phase 6c, RC-3): the chats that ran this recipe; chips pick a version, ⇄ compares two
  const [track, setTrack] = useState<{ id: string; runs: TrackRun[]; err: string } | null>(null);
  const [ver, setVer] = useState(''); // '' = all versions
  const [cmp, setCmp] = useState<string[] | null>(null); // null = not comparing
  const [showRuns, setShowRuns] = useState(false);
  const first = useRef(true);
  const drag = useRef<{ id: string; x0: number; y0: number; sx: number; sy: number; moved: boolean } | null>(null);
  const cv = useRef<HTMLDivElement>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? '' : x)), 9000); };

  const show = useCallback((r: FullRecipe, rs?: Run[], keep = false) => {
    setSelId(r.id); setCur(r); setDraft(bodyOf(r)); setDirty(false); setChk(null); setHist({ undo: [], redo: [] }); setWarn('');
    if (!keep) { setOpen(''); setSel(''); setArrow(null); setDot(''); setChecked(false); setOv(''); }
    if (rs) setRuns(rs);
  }, []);
  const openId = useCallback(async (id: string) => {
    try { const r = await recipesApi.get(id); show(r.recipe, r.runs); } catch (e) { setToast(`Could not open it: ${msg(e)}`); }
  }, [show]);
  const load = useCallback(async () => {
    try {
      const r = await recipesApi.list();
      setD({ rows: r.recipes, ais: r.ais, err: '' });
      // A link from a product's Recipes box opens that recipe (?id=…).
      const want = new URLSearchParams(location.search).get('id'), pick = want && r.recipes.some((x) => x.id === want) ? want : r.recipes[0]?.id;
      if (first.current && pick) { first.current = false; await openId(pick); }
    } catch (e) { setD((p) => ({ ...p, err: `Recipes could not be read: ${msg(e)}` })); }
  }, [openId]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  useEffect(() => {
    if (mode !== 'track' || !selId) return;
    let live = true;
    recipesApi.track(selId).then((r) => { if (live) setTrack({ id: selId, runs: r.runs, err: '' }); }, (e) => { if (live) setTrack({ id: selId, runs: [], err: msg(e) }); });
    return () => { live = false; };
  }, [mode, selId]);
  const { ais } = d;
  // Toolbelt step 4 (design §7.3): stage tools are picked from the Library; the live check knows which are ready.
  const [lib, setLib] = useState<Array<AddonState & { permission: string }>>([]);
  useEffect(() => { let live = true; req<{ addons: Array<{ id: string; name: string; state: string; kind: string | null; permission: string; launch?: unknown; keyPresent: boolean | null; health: { light: string; why: string | null } }> }>('/api/v1/toolbelt').then((r) => {
    if (live) setLib(r.addons.filter((a) => a.state === 'library' && (!a.kind || a.kind === 'connector')).map((a) => {
      const why = a.keyPresent === false ? 'key file missing' : !a.launch ? 'no start command' : a.health.light !== 'green' ? a.health.why ?? 'not checked yet' : null;
      return { id: a.id, name: a.name, ready: why === null, why, permission: a.permission };
    }));
  }, () => undefined); return () => { live = false; }; }, []);
  const lines = useMemo(() => checkRecipe(draft, ais, lib), [draft, ais, lib]);
  // "Ask me" add-ons the recipe's stages use: Run now asks once, for that run only (design §7.3).
  const askRun = lib.filter((a) => a.permission === 'ask' && a.ready && draft.stages.some((s) => s.tools?.includes(a.id)));
  const shown = chk ?? lines, nFix = shown.filter((l) => l.s === 'n').length;
  const issues = useMemo(() => { const m: Record<string, CheckLine[]> = {}; for (const l of lines) if (l.s === 'n' && l.fix?.stage) (m[l.fix.stage] ??= []).push(l); return m; }, [lines]);
  const label = selId === '' ? 'not saved yet' : cur ? versionLabel(cur) + (dirty ? ' · unsaved' : '') : '—';
  const last = cur?.tests.at(-1);
  const rated = !!cur && !dirty && last?.label === versionLabel(cur) && last.rating === 'good';
  const cvDone = CHAT_FIELDS.every(([k]) => draft.chatView[k].trim());
  const st = draft.stages.filter((s) => s.kind !== 'note');
  const ai = (s: Stage) => ais.find((a) => a.key === s.ai);
  const color = (s: Stage) => ({ you: '#ff9cf7', decision: '#ff3df2', merge: '#9be7ff', tool: '#9be7ff', note: '#7fa9b2', ai: '' }[s.kind] || (!ai(s) ? '#7fa9b2' : ai(s)!.kind === 'local' ? LC : ai(s)!.kind === 'paid' ? '#ff5a7a' : SUB_C[s.ai] ?? LC));
  const aiText = (s: Stage) => (s.kind === 'ai' ? ai(s)?.label ?? (s.ai || 'pick an AI ▾') : s.kind === 'you' ? 'You (judge)' : `${s.kind === 'decision' ? 'decision' : KIND[s.kind]}${usesAi(s) ? ` · ${ai(s)?.label ?? s.ai}` : s.kind === 'decision' ? ' · you' : s.kind === 'merge' ? ' · pick an AI' : ''}`);
  const pasteIdx = st.findIndex((s) => s.kind === 'ai' && ai(s)?.paste);
  const term = pasteIdx >= 0 ? `inline in Stage ${draft.stages.indexOf(st[pasteIdx]) + 1}` : 'none';

  // ---------- editing (every change can be undone)
  const edit = (fn: (b: RecipeBody) => RecipeBody) => { setHist((h) => ({ undo: [...h.undo.slice(-49), draft], redo: [] })); setDraft(fn(draft)); setDirty(true); setChk(null); };
  const setStage = (id: string, p: Partial<Stage>) => edit((b) => ({ ...b, stages: b.stages.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const setLink = (i: number, p: Partial<Link>) => edit((b) => ({ ...b, links: b.links.map((l, n) => (n === i ? { ...l, ...p } : l)) }));
  const undo = () => { const u = hist.undo.at(-1); if (!u) return; setHist({ undo: hist.undo.slice(0, -1), redo: [...hist.redo, draft] }); setDraft(u); setDirty(true); };
  const redo = () => { const r = hist.redo.at(-1); if (!r) return; setHist({ undo: [...hist.undo, draft], redo: hist.redo.slice(0, -1) }); setDraft(r); setDirty(true); };
  const block = (k: BlockKind, x: number, y: number, after?: Stage, name?: string): Stage =>
    ({ id: nid(), kind: k, name: name ?? KIND[k], ai: k === 'you' ? 'you' : '', role: k === 'you' ? 'judge: pick or send back' : '', gets: after?.name ?? 'your question', handsOn: '', tools: k === 'ai' || k === 'tool' ? null : [], timeLimitMin: 10, x, y });
  /** Palette / ＋ Add stage: the new block follows the selected one (or the last), linked by an arrow you then name. */
  const add = (k: BlockKind | 'par', at?: { x: number; y: number }, kind = '') => {
    const after = draft.stages.find((s) => s.id === sel) ?? st.at(-1);
    const p = at ?? { x: after?.x ?? 220, y: after ? after.y + 120 : 20 };
    if (k === 'par') {
      const a = block('ai', Math.max(0, p.x - 110), p.y, after, 'Side A'), b = block('ai', p.x + 110, p.y, after, 'Side B'), m = block('merge', p.x, p.y + 120, a, 'Merge');
      const ln = after ? [{ from: after.id, to: a.id, kind: 'hands on' }, { from: after.id, to: b.id, kind: 'hands on' }] : [];
      edit((x) => ({ ...x, stages: [...x.stages, a, b, m], links: [...x.links, ...ln, { from: a.id, to: m.id, kind: 'merges' }, { from: b.id, to: m.id, kind: 'merges' }] }));
      setSel(a.id); setOpen(a.id); return;
    }
    const n = block(k, p.x, p.y, after);
    const link = after && k !== 'note' ? [{ from: after.id, to: n.id, kind }] : [];
    edit((x) => ({ ...x, stages: [...x.stages, n], links: [...x.links, ...link] }));
    setSel(n.id); setOpen(n.id); setDot('');
    setArrow(link.length && !kind ? draft.links.length : null);
  };
  const connect = (a: string, b: string) => {
    setLinking('');
    if (a === b || draft.links.some((l) => l.from === a && l.to === b)) return;
    edit((x) => ({ ...x, links: [...x.links, { from: a, to: b, kind: '' }] }));
    setArrow(draft.links.length); setDot('');
  };
  const remove = (id: string) => { edit((b) => ({ ...b, stages: b.stages.filter((s) => s.id !== id), links: b.links.filter((l) => l.from !== id && l.to !== id) })); setSel(''); setOpen(''); setArrow(null); };
  const dup = (s: Stage) => { const n = { ...s, id: nid(), name: `${s.name} (copy)`, x: s.x + 30, y: s.y + 30 }; edit((b) => ({ ...b, stages: [...b.stages, n] })); setSel(n.id); };

  // ---------- recipe actions
  const guard = (key: string) => { if (!dirty || warn === key) return true; setWarn(key); flash('Unsaved changes: click Save draft first, or click again to drop them.'); return false; };
  const startNew = () => {
    if (!guard('new')) return;
    setSelId(''); setCur(null); setDraft(EMPTY); setDirty(false); setChk(null); setChecked(false); setHist({ undo: [], redo: [] }); setRuns([]);
    setMode('start'); setSide(''); setOv(''); setOpen(''); setSel(''); setArrow(null); setWarn('');
  };
  const pick = (id: string) => { if (!guard(id)) return; void openId(id); setMode((m) => (m === 'start' || m === 'describe' ? 'stages' : m)); };
  const save = async () => {
    if (draft.links.some((l) => l.kind === 'send back' && !(Number(l.maxRounds) >= 1))) return flash('Not saved: a loop needs max rounds first, so a run can never loop forever.');
    setBusy(true);
    try {
      const r = selId ? await recipesApi.save(selId, draft) : await recipesApi.create(draft);
      show(r.recipe, undefined, true);
      flash(`✓ Saved as ${versionLabel(r.recipe)}. A draft never shows in New chat → Recipe.`);
      await load();
    } catch (e) { flash(`Not saved: ${msg(e)}`); } finally { setBusy(false); }
  };
  const runCheck = async () => {
    setSide('check'); setOv(''); setChecked(true);
    try { setChk((await recipesApi.check(draft)).lines); } catch (e) { flash(`Check could not run on the server: ${msg(e)}`); }
  };
  const fix = (f: CheckLine['fix']) => {
    if (!f) return;
    if (f.chatview) return setSide('chatview');
    if (f.name) { setMode('stages'); setHl('name'); return; }
    if (f.link !== undefined) { setMode('canvas'); setArrow(f.link); setDot(''); return; }
    if (f.stage) { setHl(`${f.stage}:${f.field ?? ''}`); setSel(f.stage); setOpen(f.stage); if (mode === 'canvas') setSide(''); else setMode('stages'); }
  };
  /** A local model's answer is used only if the recipe on screen is still the one it was asked about. */
  const fromLocal = async <T,>(what: 'draft' | 'ask', call: (s: AbortSignal) => Promise<T>, take: (x: T) => void) => {
    const was = { ...now.current, token: ++now.current.token };
    const stop = new AbortController();
    now.current.stop = stop;
    setWaiting(what); setAskErr('');
    try {
      const x = await call(stop.signal);
      if (now.current.token !== was.token) return;
      if (now.current.draft !== was.draft || now.current.selId !== was.selId) return setAskErr('The recipe on screen changed while the local model was working, so its answer was not used. Ask again.');
      take(x);
    } catch (e) { if (now.current.token === was.token) setAskErr(msg(e)); } finally { if (now.current.token === was.token) setWaiting(''); }
  };
  const stopWaiting = () => { now.current.token++; now.current.stop?.abort(); setWaiting(''); };
  useEffect(() => () => now.current.stop?.abort(), []); // the page closed
  const noAi = (u: string[]) => (u.length ? ` It named ${u.join(', ')}, which a stage can't use: pick an AI there.` : '');
  const describe = () => {
    if (!said.trim()) return setAskErr('Type what you want first, in plain words.');
    if (!guard('describe')) return;
    void fromLocal('draft', (s) => recipesApi.draft(said, s), (r) => {
      setSelId(''); setCur(null); setDraft(r.recipe); setDirty(true); setChk(null); setChecked(false); setHist({ undo: [EMPTY], redo: [] }); setRuns([]); setOpen(''); setSel(''); setArrow(null); setDot(''); setAsked(null); setWarn('');
      setMode('stages');
      flash(`✦ ${r.by} (local) drafted ${r.recipe.stages.length} stages. Read them, set the tools, then Save draft.${noAi(r.unknown)}`);
    });
  };
  const askChange = (say: string, done: () => void) => void fromLocal('ask', (s) => recipesApi.ask(draft, say, s), (r) => {
    edit(() => r.recipe); setAsked({ ...r, after: r.recipe }); setArrow(null); setDot(''); setSel(''); done();
    if (r.unknown.length) setAskErr(noAi(r.unknown).trim());
  });
  const describeByRules = async () => {
    if (!said.trim()) return setAskErr('Type what you want first, in plain words.');
    if (!guard('describe')) return;
    setBusy(true);
    try {
      const t = await recipesApi.draftFrom(said);
      const r = await recipesApi.get(t.template.id);
      show(r.recipe, r.runs); setMode('stages'); setSaid('');
      flash(`✦ Drafted ${r.recipe.stages.length} stages from your words, by fixed rules, with no AI. Adjust them here.`);
      await load();
    } catch (e) { flash(`No draft: ${msg(e)}`); } finally { setBusy(false); }
  };
  const rate = async (r: 'good' | 'sendback') => {
    if (!selId || dirty) return flash('Save the draft first: the rating is kept with a saved version.');
    try {
      const x = await recipesApi.rate(selId, r, note);
      show(x.recipe, undefined, true); setNote('');
      if (r === 'sendback') { setMode('stages'); flash('↩ Sent back with your note. Change a stage, save, and test again.'); } else flash('★ Rated good: Publish is unlocked for this draft (once Check has nothing to fix).');
      await load();
    } catch (e) { flash(`Not rated: ${msg(e)}`); }
  };
  const canPub = !!selId && !dirty && !!cur && cur.draft > 0 && nFix === 0 && rated;
  const publish = async () => {
    if (!canPub) return flash(`Not yet: ${[!selId || dirty ? 'save the draft' : '', cur && !dirty && cur.draft === 0 ? 'nothing new since the last publish' : '', nFix ? `fix ${nFix} ✗ in ✓ Check` : '', !rated ? 'rate a test run ★' : ''].filter(Boolean).join(', ')}.`);
    try {
      const r = await recipesApi.publish(selId);
      show(r.recipe, undefined, true); setSide('');
      flash(`✓ Published ${versionLabel(r.recipe)}. It now shows in New chat → Recipe; old runs keep their version.`);
      await load();
    } catch (e) { flash(`Not published: ${msg(e)}`); }
  };
  const copy = async () => {
    if (!selId) return;
    try { const r = await recipesApi.create({ copyOf: selId }); show(r.recipe, []); flash(`⧉ Copied as "${r.recipe.title}" (draft).`); await load(); } catch (e) { flash(`Not copied: ${msg(e)}`); }
  };
  const retire = async () => {
    if (!selId) return;
    try { await recipesApi.retire(selId); first.current = true; flash(`🗑 Retired "${draft.title}": a copy is in the Trash, nothing was deleted.`); setOv(''); setSelId(null); setCur(null); await load(); } catch (e) { flash(`Not retired: ${msg(e)}`); }
  };
  const fit = () => {
    const w = cv.current?.clientWidth ?? 700, h = cv.current?.clientHeight ?? 600;
    const mx = Math.max(400, ...draft.stages.map((s) => s.x + NW + 80)), my = Math.max(300, ...draft.stages.map((s) => s.y + NH + 40));
    const z = Math.round(Math.max(0.3, Math.min(1.5, w / mx, h / my)) * 20) / 20;
    setZoom(z); flash(`⤢ Fitted: ${Math.round(z * 100)}%`);
  };
  const order = useMemo(() => {
    const o: Record<string, number> = {}, s0 = draft.stages.find((s) => s.kind !== 'note');
    if (s0) o[s0.id] = 1;
    for (let p = 0; p < draft.stages.length; p++) for (const l of draft.links) if (l.kind !== 'send back' && o[l.from] && (o[l.to] ?? 0) < o[l.from] + 1 && o[l.from] < draft.stages.length) o[l.to] = o[l.from] + 1;
    return o;
  }, [draft]);

  useEffect(() => { now.current.draft = draft; now.current.selId = selId; }, [draft, selId]);
  const change = asked && asked.after === draft ? asked : null;

  // ---------- pieces
  const hs = (s: Stage, f: string): CSSProperties => (hl === `${s.id}:${f}` ? { ...IN, outline: '2px solid var(--mg)' } : IN);
  const row = (t: string, c: ReactNode) => <div className="fr" key={t} style={{ gridTemplateColumns: '80px 1fr', padding: '5px 0' }}><b>{t}</b><div>{c}</div></div>;
  const choices = (s: Stage) => ais.filter((a) => (a.kind === 'local' && a.status === 'live') || a.kind === 'subscription' || a.key === s.ai);
  const editor = (s: Stage) => <>
    {row(s.kind === 'note' ? 'Note' : 'Name', <input className="inp" style={hs(s, 'name')} value={s.name} onChange={(e) => setStage(s.id, { name: e.target.value })} />)}
    {(s.kind === 'ai' || s.kind === 'merge' || s.kind === 'decision') && row('AI', <select className="inp" style={hs(s, 'ai')} value={s.ai} onChange={(e) => setStage(s.id, { ai: e.target.value })}>
      <option value="">{s.kind === 'decision' ? 'you decide' : 'pick an AI ▾'}</option>{choices(s).map((a) => <option key={a.key} value={a.key}>{a.label}{a.status !== 'live' ? ` (${a.status})` : ''}</option>)}</select>)}
    {s.kind !== 'note' && row('Role', <input className="inp" style={hs(s, 'role')} value={s.role} onChange={(e) => setStage(s.id, { role: e.target.value })} />)}
    {s.kind !== 'note' && row('Gets', <input className="inp" style={IN} value={s.gets} onChange={(e) => setStage(s.id, { gets: e.target.value })} />)}
    {s.kind !== 'note' && row('Hands on', <input className="inp" style={IN} value={s.handsOn} onChange={(e) => setStage(s.id, { handsOn: e.target.value })} />)}
    {(s.kind === 'ai' || s.kind === 'tool') && row('Tools', <>
      <div style={{ ...hs(s, 'tools'), display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }} data-guide="rc-tools">
        {[...BUILTIN_TOOLS.map((t) => ({ id: t, name: t, ready: true, why: null })), ...(s.kind === 'ai' && s.ai !== 'cloud:claude' ? [] : lib)].map((t) => {
          const on = s.tools?.includes(t.id) ?? false;
          return <span key={t.id} className="tbtn" role="button" aria-pressed={on} title={t.ready ? undefined : t.why ?? ''} style={{ fontSize: 11, ...(on ? { borderColor: 'var(--cy)', color: 'var(--cy)' } : {}), ...(t.ready ? {} : { opacity: 0.5 }) }}
            onClick={() => setStage(s.id, { tools: on ? (s.tools ?? []).filter((x) => x !== t.id) : [...(s.tools ?? []), t.id] })}>{on ? '✓ ' : '＋ '}{t.name}{t.ready ? '' : ` ● ${t.why}`}</span>;
        })}
        {s.tools?.filter((x) => !BUILTIN_TOOLS.includes(x) && !lib.some((t) => t.id === x)).map((x) => <span key={x} className="tbtn" style={{ fontSize: 11, color: '#ff5a7a', borderColor: '#ff5a7a' }} title="Not in your Toolbelt Library" onClick={() => setStage(s.id, { tools: (s.tools ?? []).filter((y) => y !== x) })}>✕ {x} (not in the Library)</span>)}
        <span className="tbtn" style={{ fontSize: 11 }} onClick={() => setStage(s.id, { tools: [] })}>No tools needed</span>
      </div>
      {s.kind === 'ai' && s.ai && s.ai !== 'cloud:claude' && <div style={{ fontSize: 11, opacity: 0.6 }}>{!s.ai.startsWith('cloud:') ? 'Local models take no add-ons: built-in tools only.' : 'Only Claude takes add-ons for now: built-in tools only.'}</div>}
      <div style={{ fontSize: 11, opacity: 0.6 }}>{s.tools === null ? 'Not set yet.' : s.tools.length ? '' : 'No tools needed.'} A recipe runs on its own, so "Ask me" add-ons are asked once when you press Run.</div></>)}
    {s.kind === 'decision' && row('Rule', <><input className="inp" style={hs(s, 'rule')} value={s.rule ?? ''} placeholder="If … then yes" onChange={(e) => setStage(s.id, { rule: e.target.value })} /><RuleCheck key={`${s.id}:${s.rule ?? ''}`} rule={s.rule ?? ''} gets={s.gets} /></>)}
    {hasPrompt(s) && promptBox(s)}
    {s.kind !== 'note' && row('Time limit', <><input type="number" min={1} className="inp" style={{ ...IN, width: 70 }} value={s.timeLimitMin} onChange={(e) => setStage(s.id, { timeLimitMin: Number(e.target.value) || 1 })} /> min</>)}
  </>;
  /** Phase 6b (RC-1): the prompt box, blank chips, "Draft it for me" (local) and what the model sees. */
  const putBlank = (s: Stage, k: string) => {
    const t = pr.current, v = s.prompt ?? '', a = t?.selectionStart ?? v.length, b = t?.selectionEnd ?? v.length;
    setStage(s.id, { prompt: `${v.slice(0, a)}{${k}}${v.slice(b)}` });
    requestAnimationFrame(() => { if (t) { t.focus(); t.selectionStart = t.selectionEnd = a + k.length + 2; } });
  };
  const draftIt = async (s: Stage) => {
    setDrafting(s.id);
    try {
      const r = await recipesApi.draftPrompt(draft, s.id);
      setStage(s.id, { prompt: r.prompt }); setDraftBy((m) => ({ ...m, [s.id]: r.by }));
      flash(`✦ Drafted by ${r.by} (local). Read it before you save; ↶ undoes it.${r.unknown.length ? ` It used ${r.unknown.map((k) => `{${k}}`).join(' ')}, which NexusHub doesn't fill: fix that first.` : ''}`);
    } catch (e) { flash(`No draft: ${msg(e)}`); } finally { setDrafting(''); }
  };
  const seen = (s: Stage) => {
    const into = draft.links.find((l) => l.to === s.id && l.kind !== 'send back'), from = draft.stages.find((x) => x.id === into?.from);
    const prevText = () => (!from || into?.sees === 'none' ? '' : `The ${from.name} stage wrote${into?.sees === 'summary' ? ' (as a short summary)' : ''}:\n‹its answer›`);
    return fillPrompt(s, { question: () => sample.trim() || '‹your question›', brief: () => '‹the project background, when the chat is in a project›', previous: prevText, opponent: prevText, summary: () => '‹short summaries of the earlier answers›', steer: () => '', lessons: () => '' });
  };
  const promptBox = (s: Stage) => { const bad = unknownBlanks(s.prompt), layout = answerLayout(draft, s).trim(); return <div style={{ padding: '5px 0' }} data-guide="stage-prompt">
    <b>Prompt</b> <span className="dim" style={{ fontSize: 11 }}>{s.prompt?.trim() ? 'your own' : 'empty: NexusHub builds one from the name, role, gets and hands on'}</span>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, margin: '4px 0' }}>{Object.entries(BLANKS).map(([k, t]) =>
      <span key={k} className="tbtn" style={{ fontSize: 11, padding: '0 6px' }} title={t} onMouseDown={(e) => e.preventDefault()} onClick={() => putBlank(s, k)}>{`{${k}}`}</span>)}</div>
    <textarea ref={pr} className="inp" rows={5} aria-label="Stage prompt" style={{ ...hs(s, 'prompt'), resize: 'vertical', fontFamily: 'inherit' }} value={s.prompt ?? ''} placeholder={defaultPrompt(s)} onChange={(e) => setStage(s.id, { prompt: e.target.value.slice(0, 4000) })} />
    {bad.length > 0 && <div className="n" style={{ fontSize: 11 }}>✗ NexusHub doesn't fill {bad.map((k) => `{${k}}`).join(' ')}: use a blank from the chips.</div>}
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }}>
      <span className="tbtn" data-guide="draft-prompt" onClick={drafting ? undefined : () => draftIt(s)}>{drafting === s.id ? 'Drafting… (waits its turn on the machine)' : '✦ Draft it for me'}</span>
      {!s.prompt?.trim() && <span className="tbtn" onClick={() => setStage(s.id, { prompt: defaultPrompt(s) })}>✎ Start from the default</span>}
      {s.prompt?.trim() && <span className="tbtn" onClick={() => setStage(s.id, { prompt: '' })}>Use the default</span>}
      <span className="dim" style={{ fontSize: 11 }}>{draftBy[s.id] ? `drafted by ${draftBy[s.id]} (local)` : 'drafts with a local model'}</span></div>
    <div style={{ color: 'var(--cy)', fontSize: 10, letterSpacing: '.12em', margin: '8px 0 3px' }}>WHAT THE MODEL SEES{sample.trim() ? '' : ' · blanks shown as ‹…›'}</div>
    <pre data-guide="prompt-preview" style={{ whiteSpace: 'pre-wrap', margin: 0, padding: '6px 8px', background: '#03050a', border: '1px solid var(--ln)', fontSize: 11, maxHeight: 200, overflow: 'auto' }}>{seen(s)}
      {layout && <span className="dim">{'\n'}{layout}{'\n'}↑ added by NexusHub</span>}</pre>
  </div>; };
  const loops = (s: Stage) => draft.links.filter((l) => l.from === s.id && l.kind === 'send back').map((l) => <div key={l.to} style={{ color: '#ff9cf7' }}>↺ back to {draft.stages.findIndex((x) => x.id === l.to) + 1}, max {l.maxRounds ?? '?'}</div>);

  const startv = <div style={{ alignSelf: 'start' }}>
    <div style={{ textAlign: 'center', marginTop: 26, color: 'var(--cy)', fontFamily: 'Unbounded', fontWeight: 300, fontSize: 18 }}>How do you want to build it? Pick one.</div>
    <div className="stc">{([['✦ Describe it', '#ff9a5a', 'Say what you want in plain words. A local model drafts the stages, AIs and arrows. Opens in Stages.', 'describe'], ['▤ Build stages', '#00fff0', 'Start blank with linked stage blocks. Best for most recipes.', 'stages'], ['◇ Draw on canvas', '#ffd15a', 'Start blank with nodes and arrows. Best when it branches or loops.', 'canvas']] as const).map(([t, c, dsc, m]) =>
      <div key={m} data-guide={`st-${m}`} style={{ borderTopColor: c, cursor: 'pointer' }} onClick={() => setMode(m)}><b style={{ color: c }}>{t}</b><p className="dim" style={{ marginTop: 8 }}>{dsc}</p></div>)}</div>
    <div className="dim" style={{ textAlign: 'center' }}>Pick one. Whichever you pick, it is the same recipe underneath, so you can still switch later with the chips on top.</div>
  </div>;

  const describev = <div style={{ padding: '30px 60px', alignSelf: 'start' }}>
    <textarea className="big" data-guide="describe-box" style={{ ...IN, display: 'block', resize: 'vertical' }} value={said} onChange={(e) => setSaid(e.target.value)}
      placeholder="Every time we pick a seed count I want a draft from a local model, Claude to check it against the brief, Alibaba to find gaps, then me to decide." />
    <div style={{ marginTop: 12 }}><span className="go" data-guide="draft-go" style={{ cursor: 'pointer' }} onClick={waiting ? undefined : describe}>{waiting === 'draft' ? '⧗ a local model is drafting…' : '✦ Draft recipe (local) ▸'}</span>
      {waiting === 'draft' ? <span className="tbtn" style={{ marginLeft: 8 }} onClick={stopWaiting}>■ Stop</span> : <span className="tbtn" data-guide="draft-rules" style={{ marginLeft: 8 }} title="One stage per debate seat, chosen by words in your text. Saved as a new recipe at once." onClick={busy ? undefined : describeByRules}>{busy ? 'Drafting…' : 'By fixed rules, no AI'}</span>}</div>
    {askErr && <div className="warn" role="alert" style={{ marginTop: 10 }}>⚠ {askErr}</div>}
    <div className="cardx" style={{ marginTop: 16 }}>Your words go to a model on your own machines, nowhere else. It can take a minute or more. The draft becomes a new recipe in ▤ Stages and is not saved until you press Save draft. Its stages may use your live local models, Claude, Alibaba and Antigravity: never YUGA, never Kimi, never a paid API.</div>
  </div>;

  const stagesv = <div style={{ padding: '14px 18px', overflow: 'auto', minHeight: 0 }}>
    <div className="fr"><b>Recipe name *</b><input className="inp" style={hl === 'name' ? { ...IN, outline: '2px solid var(--mg)' } : IN} value={draft.title} onChange={(e) => edit((b) => ({ ...b, title: e.target.value }))} /></div>
    <div style={{ color: 'var(--cy)', fontSize: 11, letterSpacing: '.1em', margin: '10px 0 6px' }}>STAGES · linked in order · click one to grow and edit</div>
    {draft.stages.length ? <div className="stg2" style={{ gridTemplateColumns: draft.stages.map((s) => (s.id === open ? '2.2fr' : '1fr')).join(' ') }}>
      {draft.stages.map((s, i) => { const c = color(s), on = s.id === open; return (
        <div key={s.id} data-guide={`stage-${i + 1}`} style={{ borderTopColor: c, cursor: on ? 'default' : 'pointer', minWidth: 0 }} onClick={on ? undefined : () => { setOpen(s.id); setHl(''); }}>
          <b>{i + 1} · {(s.name || KIND[s.kind]).toUpperCase()}</b>{issues[s.id] && <span className="n" title={issues[s.id].map((l) => l.t).join('; ')}> ●</span>}<br />
          {on ? <>{editor(s)}<div style={{ marginTop: 8, display: 'flex', gap: 6 }}><span className="tbtn" onClick={() => setOpen('')}>▴ Close</span><span className="tbtn" onClick={() => remove(s.id)}>Delete stage</span></div></> : <>
            <span style={{ color: c }}>{aiText(s)}</span><br />{s.role || <span className="dim">no role</span>}<br />
            {(s.kind === 'ai' || s.kind === 'tool') && <><span className="dim">tools: {s.tools === null ? '—' : s.tools.length ? s.tools.join(', ') : 'none needed'}</span><br /></>}
            <span className="dim">gets: {s.gets || '—'}</span>{loops(s)}</>}
        </div>); })}
    </div> : <div className="dim" style={{ padding: '20px 0' }}>No stages yet.</div>}
    <span className="tbtn" style={{ display: 'inline-block', marginTop: 8 }} onClick={() => add('ai', undefined, 'hands on')}>＋ Add stage</span>
    <div className="req">
      <span>{st.length ? '✓' : '✱'} Stages</span>
      <span>{lines.some((l) => l.fix?.field === 'ai' || l.fix?.field === 'role') ? '✱' : '✓'} AIs & roles</span>
      <span>{lines.some((l) => l.fix?.field === 'tools') ? '✱' : '✓'} Tools per stage</span>
      <span className={cvDone ? '' : 'need'} data-guide="chatview" style={{ cursor: 'pointer' }} onClick={() => setSide('chatview')}>{cvDone ? '✓' : '✱'} Chat view: one turn is · default view · result · terminal placement</span>
      <span className={rated ? '' : 'need'} style={{ cursor: 'pointer' }} onClick={() => setMode('test')}>{rated ? '✓' : '✱'} Test run on a sample question</span>
      <span>Publish → shows in the launcher's Recipe list</span>
    </div>
  </div>;

  // Paste steps run in the real test chat (▶ Test-run in a new chat): ChatView shows the prompt with ⧉ Copy / ⤓ Type it in
  // and a box to paste the answer back; saving it continues the run. This sandbox preview only points there.
  const terminal = <div className="dim" data-guide="paste-terminal" style={{ marginTop: 6, fontSize: 12 }}>{pasteIdx >= 0
    ? '⌨ Paste step: in ▶ Test-run in a new chat you get this stage\'s prompt with ⧉ Copy and a box to paste the answer back. Save it and the run goes on.'
    : 'No paste steps in this recipe. A "You" stage gets a box for your own answer in the test chat.'}</div>;
  const rating = <div style={{ marginTop: 6 }}>
    <span className="tbtn p" data-guide="rate" onClick={() => rate('good')}>★ Good: keep</span>{' '}
    <input className="inp" style={{ ...IN, width: 220, display: 'inline-block', padding: '2px 8px' }} placeholder="note for send back" value={note} onChange={(e) => setNote(e.target.value)} />{' '}
    <span className="tbtn" onClick={() => rate('sendback')}>↩ Send back with a note</span>
    <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>Your verdict on this saved draft. There are no sandbox answers to read yet.</div></div>;
  const judge = st.map((s) => s.kind).lastIndexOf('you');
  const testv = <div style={{ padding: '14px 18px', overflow: 'auto', minHeight: 0 }}>
    {selId && <div className="cardx" data-guide="rc-test-chat" style={{ margin: '0 0 10px', borderColor: 'var(--cy)' }}><b style={{ color: 'var(--cy)' }}>TEST RUN IN A CHAT</b> · runs this saved draft for real in a new chat (its turns, loops and your own stages), then come back here to rate it ★.{' '}
      {dirty ? <span className="w">Save the draft first.</span> : <span className="tbtn p" onClick={() => nav(`/chats/new?recipe=${selId}&draft=1`)}>▶ Test-run in a new chat</span>}</div>}
    <div className="cardx" style={{ margin: '0 0 10px', borderColor: 'var(--am)' }}><b style={{ color: 'var(--am)' }}>SANDBOX TEST RUN</b> · sample question:{' '}
      <input className="inp" style={{ ...IN, width: 260, display: 'inline-block', padding: '2px 8px' }} placeholder="e.g. How many seeds for Stage 2?" value={sample} onChange={(e) => setSample(e.target.value)} /> · no product data · paper money only · nothing published <NotBuilt what="running it in the sandbox" /></div>
    {st.map((s, i) => <div className="cell2" key={s.id} style={{ borderLeftColor: color(s) }}>
      <b>{draft.stages.indexOf(s) + 1} · {(s.name || KIND[s.kind]).toUpperCase()}</b> · <span style={{ color: color(s) }}>{aiText(s)}</span> · not run · <span className="dim">time —</span><br /><span className="dim">{s.role || '—'}</span>
      {i === pasteIdx && terminal}{i === judge && rating}</div>)}
    {pasteIdx < 0 && <div className="cell2" style={{ borderLeftColor: 'var(--am)' }}><b>PASTE STEPS</b> · <span className="dim">none: no stage uses a paste-only AI</span>{terminal}</div>}
    {judge < 0 && <div className="cell2" style={{ borderLeftColor: '#ff9cf7' }}><b>DECIDE</b> · <span style={{ color: '#ff9cf7' }}>You (judge)</span>{rating}</div>}
  </div>;

  // ---------- track record (phase 6c)
  const runsOld = runs; // runs from the old engine, before recipes ran in chats (⋯ → Run history)
  const trackv = () => {
    const runs = track?.id === selId ? track.runs : null;
    if (!runs) return <div className="dim" style={{ padding: 20 }}>{track?.err ? `The track record could not be read: ${track.err}` : 'Reading the runs…'}</div>;
    const vs = versionsOf(runs), of = (v: string) => runs.filter((r) => !v || r.version === v), on = vs.includes(ver) ? ver : '';
    const pickChip = (v: string) => { if (!cmp) return setVer(v); if (!v) return; setCmp(cmp.includes(v) ? cmp.filter((x) => x !== v) : [...cmp, v].slice(-2)); };
    const chipOn = (v: string) => (cmp ? cmp.includes(v) : on === v);
    const st2 = versionStats(of(on)), rows = of(on);
    const card: Array<[string, string]> = [['Runs', `${st2.runs}${rows.some((r) => r.test) ? ` (${rows.filter((r) => r.test).length} test run${rows.filter((r) => r.test).length === 1 ? '' : 's'})` : ''}`], ['Your rating', starsAvg(st2)], ['AI score', scoreAvg(st2)], ['Tokens per run', tokensPerRun(st2)], ['Time per run', timeText(st2.ms)], ['Flags', flagsText(st2)]];
    return <div style={{ padding: '14px 18px', overflow: 'auto', minHeight: 0 }} data-guide="track">
      {!runs.length ? <div className="cardx">No runs of this recipe yet. Start one with ▶ Run with checks or ⚡ Run now (published), or test-run the draft from ▶ Test run. Each run shows here with the version it ran.</div> : <>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-guide="track-chips">
          {!cmp && <span className={`tbtn mch ${on === '' ? 'on' : ''}`} onClick={() => setVer('')}>All versions</span>}
          {vs.map((v) => <span key={v} className={`tbtn mch ${chipOn(v) ? 'on' : ''}`} onClick={() => pickChip(v)}>{v}{runs.some((r) => r.version === v && r.test) ? ' · test' : ''} <span className="dim">({of(v).length})</span></span>)}
          {vs.length > 1 && <span className="tbtn" data-guide="track-compare" style={{ marginLeft: 'auto' }} onClick={() => setCmp(cmp ? null : [])}>{cmp ? '✕ Stop comparing' : '⇄ Compare versions'}</span>}
        </div>
        {cmp ? (cmp.length < 2 ? <div className="dim" style={{ marginTop: 10 }}>Pick two version chips to see them side by side.</div> : <table style={{ marginTop: 10, borderCollapse: 'collapse', fontSize: 12, width: '100%' }} data-guide="track-table">
          <thead><tr><th /><th style={{ textAlign: 'left', color: 'var(--cy)' }}>{cmp[0]}</th><th style={{ textAlign: 'left', color: 'var(--cy)' }}>{cmp[1]}</th></tr></thead>
          <tbody>{compareVersions(versionStats(of(cmp[0])), versionStats(of(cmp[1]))).map((r) => <tr key={r.label} style={{ borderTop: '1px solid var(--ln)' }}><td style={{ padding: '4px 8px' }}><b>{r.label}</b></td>
            {(['a', 'b'] as const).map((k) => <td key={k} style={{ padding: '4px 8px', background: r.better === k ? 'rgba(90,255,192,.12)' : undefined }}>{r[k]}</td>)}</tr>)}</tbody></table>)
        : <div className="cardx" style={{ marginTop: 10 }} data-guide="track-card"><b style={{ color: 'var(--cy)' }}>{on || 'ALL VERSIONS'}</b>
          {card.map(([a, b]) => <div className="fr" key={a} style={{ gridTemplateColumns: '120px 1fr', padding: '3px 0' }}><b>{a}</b><div>{b}</div></div>)}
          <div className="dim" style={{ fontSize: 11 }}>Your rating is the ★ you give each question in the chat. AI score is the last "Score: N" a stage wrote (or the judge's). Tokens count only runs where every turn was measured.</div></div>}
        <div style={{ marginTop: 10 }}><span className="tbtn" data-guide="track-runs" onClick={() => setShowRuns(!showRuns)}>{showRuns ? '▾' : '▸'} Runs ({(cmp && cmp.length === 2 ? runs.filter((r) => cmp.includes(r.version)) : rows).length})</span></div>
        {showRuns && (cmp && cmp.length === 2 ? runs.filter((r) => cmp.includes(r.version)) : rows).map((r) => <div className="gt" key={`${r.chatId}:${r.n}`} style={{ cursor: 'pointer' }} title={r.chatId.startsWith('call:') ? "Open the product's Gallery (a product call you rated)" : 'Open the chat'} onClick={() => nav(r.chatId.startsWith('call:') ? `/products/${r.thread.split(' · ')[0]}` : `/chats/c/${r.chatId}`)}>
          <span>{r.test ? '🧪' : '▶'}</span><span>{new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.version} · {r.q.slice(0, 80)} · {starsText(r.rating)} · score {r.score ?? '—'} · {r.tokens === null ? 'tokens —' : `${(r.tokens / 1000).toFixed(1)}k tokens${r.measured < r.turns ? ' (part measured)' : ''}`}{r.flags.length ? ` · ${r.flags.join(', ')}` : ''}</span></div>)}
      </>}
      {selId && <div className="dim" style={{ fontSize: 11, marginTop: 12 }}>{runsOld.length ? `${runsOld.length} older runs from before recipes ran in chats are under ⋯ → Run history.` : ''}</div>}
    </div>;
  };

  // ---------- canvas
  const S = draft.stages.find((s) => s.id === sel);
  const A = arrow !== null ? draft.links[arrow] : undefined;
  const at = (id: string) => draft.stages.find((s) => s.id === id);
  const firstDot = draft.stages.find((s) => issues[s.id])?.id;
  const dotS = draft.stages.find((s) => s.id === dot && issues[s.id]);
  const W = Math.max(400, ...draft.stages.map((s) => s.x + NW + 140)), H = Math.max(400, ...draft.stages.map((s) => s.y + NH + 60));
  const edges = draft.links.map((l, i) => {
    const a = at(l.from), b = at(l.to);
    if (!a || !b) return null;
    const bad = !l.kind || (l.kind === 'send back' && !(Number(l.maxRounds) >= 1));
    if (l.kind === 'send back') {
      const X = Math.max(a.x, b.x) + NW + 40, y = (a.y + b.y) / 2 + NH / 2;
      return <g key={i}><path d={`M${a.x + NW} ${a.y + NH / 2} H${X} V${b.y + NH / 2} H${b.x + NW + 10}`} markerEnd="url(#ah)" stroke="#ff3df2" strokeWidth={arrow === i ? 3 : 1.6} />
        <text x={X - 95} y={y} fill="#ff9cf7" style={{ cursor: 'pointer', pointerEvents: 'auto' }} onClick={() => { setArrow(i); setDot(''); }}>send back</text>
        <text x={X - 95} y={y + 16} fill={bad ? '#ff5a7a' : '#ff9cf7'} style={{ cursor: 'pointer', pointerEvents: 'auto' }} onClick={() => { setArrow(i); setDot(''); }}>max {l.maxRounds ?? '?'} rounds</text></g>;
    }
    const x1 = a.x + NW / 2, y1 = a.y + NH, x2 = b.x + NW / 2, y2 = b.y;
    return <g key={i}><path d={`M${x1} ${y1} C${x1} ${y1 + 40},${x2} ${y2 - 40},${x2} ${y2}`} markerEnd="url(#ah)" strokeDasharray={l.kind === 'challenges' ? '6 4' : undefined} strokeWidth={arrow === i ? 3 : 1.6} />
      <text x={(x1 + x2) / 2 + 6} y={(y1 + y2) / 2} data-guide={draft.links.findIndex((x) => x.kind !== 'send back') === i ? 'arrow-1' : undefined} fill={bad ? '#ff5a7a' : undefined} style={{ cursor: 'pointer', pointerEvents: 'auto' }} onClick={() => { setArrow(i); setDot(''); }}>{l.kind || '? what does it mean'}</text></g>;
  });
  const node = (s: Stage, i: number) => {
    const c = color(s), dec = s.kind === 'decision';
    return <div key={s.id} data-guide={`n-${String.fromCharCode(97 + i)}`} title={s.name}
      onPointerDown={(e) => { if (e.button) return; drag.current = { id: s.id, x0: e.clientX, y0: e.clientY, sx: s.x, sy: s.y, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const g = drag.current; if (!g || g.id !== s.id) return;
        const dx = (e.clientX - g.x0) / zoom, dy = (e.clientY - g.y0) / zoom;
        if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        if (!g.moved) { g.moved = true; setHist((h) => ({ undo: [...h.undo.slice(-49), draft], redo: [] })); setDirty(true); }
        setDraft((b) => ({ ...b, stages: b.stages.map((x) => (x.id === g.id ? { ...x, x: Math.max(0, Math.round(g.sx + dx)), y: Math.max(0, Math.round(g.sy + dy)) } : x)) }));
      }}
      onPointerUp={() => { drag.current = null; if (linking && linking !== s.id) connect(linking, s.id); }}
      onClick={() => { if (linking && linking !== s.id) return connect(linking, s.id); setSel(s.id); setDot(''); setArrow(null); setHl(''); }}
      style={{ position: 'absolute', left: s.x, top: s.y, width: NW, height: NH, background: '#0d2230', borderTop: `4px solid ${c}`, padding: '7px 10px', fontSize: 12, cursor: 'pointer', touchAction: 'none', overflow: 'hidden',
        outline: change?.ids.includes(s.id) ? '2px solid #ff9a5a' : s.id === sel ? '2px solid #e8fffd' : linking && linking !== s.id ? '1px dashed var(--cy)' : undefined, boxShadow: prev ? '0 0 14px rgba(0,255,240,.5)' : undefined,
        ...(dec ? { clipPath: 'polygon(8% 0,92% 0,100% 50%,92% 100%,8% 100%,0 50%)', textAlign: 'center' } : {}) }}>
      <b>{s.name || KIND[s.kind]}</b><br /><span style={{ color: c }}>{aiText(s)}</span>
      {issues[s.id] && <span data-guide={s.id === firstDot ? 'dot' : undefined} title={issues[s.id].map((l) => l.t).join('; ')} onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setDot(dot === s.id ? '' : s.id); setArrow(null); }}
        style={{ position: 'absolute', right: dec ? 20 : 6, top: 6, width: 10, height: 10, borderRadius: '50%', background: '#ff5a7a', cursor: 'pointer' }} />}
      {prev && order[s.id] && <span style={{ position: 'absolute', left: 2, top: 2, background: 'var(--cy)', color: '#000', fontWeight: 600, width: 20, height: 20, borderRadius: '50%', textAlign: 'center', lineHeight: '20px', fontSize: 11 }}>{order[s.id]}</span>}
      {s.kind !== 'note' && <span title="Connect: drag to the next block, or click here then on it" onPointerDown={(e) => { e.stopPropagation(); setLinking(s.id); }} onClick={(e) => e.stopPropagation()}
        style={{ position: 'absolute', left: '50%', bottom: dec ? 1 : 1, width: 9, height: 9, marginLeft: -4, borderRadius: '50%', background: linking === s.id ? 'var(--cy)' : '#03050a', border: '1px solid var(--cy)', cursor: 'crosshair' }} />}
    </div>;
  };
  const arrowPop = A && arrow !== null && (() => {
    const kinds = at(A.from)?.kind === 'decision' ? ['yes', 'no', 'send back'] : ARROWS.filter((k) => k !== 'yes' && k !== 'no');
    const words: Record<string, string> = { 'hands on': 'passes its answer', challenges: 'pushes back', 'agrees in part': '', merges: 'joins answers', yes: 'the rule says yes', no: 'the rule says no', 'send back': 'a loop; needs max rounds' };
    const hasLoop = draft.links.some((l) => l.kind === 'send back' && l.from === A.to && l.to === A.from);
    return <div style={pop}>
      <span className="tbtn" style={{ float: 'right', padding: '0 6px' }} onClick={() => setArrow(null)}>✕</span>
      <b style={{ color: A.kind === 'send back' ? '#ff9cf7' : 'var(--cy)' }}>{A.kind === 'send back' ? 'Send back' : 'What does this arrow mean?'}</b><br /><span className="dim">{at(A.from)?.name} → {at(A.to)?.name}</span>
      {kinds.map((k, n) => <div key={k} data-guide={!A.kind && n === 0 ? 'pop' : undefined} style={opt} onClick={() => setLink(arrow, { kind: k, ...(k === 'send back' ? { maxRounds: A.maxRounds ?? 2 } : {}) })}>{A.kind === k ? '●' : '○'} {k} <span className="dim">{words[k]}</span></div>)}
      {A.kind && A.kind !== 'yes' && A.kind !== 'no' && <div style={{ marginTop: 6 }} data-guide="arrow-when">Goes this way when:{' '}
        <select className="inp" style={{ ...IN, width: 'auto', display: 'inline-block', padding: '1px 6px' }} aria-label="Condition" value={A.when ? A.when.score : 'always'} onChange={(e) => setLink(arrow, { when: e.target.value === 'always' ? undefined : { score: e.target.value as '>=' | '<', n: A.when?.n ?? 80 } })}>
          <option value="always">{A.kind === 'send back' ? 'every time (up to max)' : 'always'}</option><option value=">=">score ≥</option><option value="<">score &lt;</option></select>
        {A.when && <input type="number" min={0} max={100} className="inp" style={{ ...IN, width: 56, display: 'inline-block', padding: '1px 6px', marginLeft: 4 }} aria-label="Score" value={A.when.n} onChange={(e) => setLink(arrow, { when: { score: A.when!.score, n: Math.max(0, Math.min(100, Number(e.target.value) || 0)) } })} />}
        {A.when && <div className="dim" style={{ fontSize: 11 }}>{at(A.from)?.name} is asked to end with "Score: N".</div>}</div>}
      {A.kind && <div style={{ marginTop: 6 }} data-guide="arrow-sees">Next stage sees:{' '}{(['full', 'summary', 'none'] as const).map((k) => <span key={k} style={{ ...opt, marginRight: 8 }} onClick={() => setLink(arrow, { sees: k })}>{(A.sees ?? 'full') === k ? '●' : '○'} {k}</span>)}</div>}
      {A.kind === 'send back' && <div style={{ marginTop: 6 }}>Max rounds <input type="number" min={1} className="inp" style={{ ...IN, width: 60, display: 'inline-block', padding: '1px 8px' }} value={A.maxRounds ?? ''} onChange={(e) => setLink(arrow, { maxRounds: e.target.value ? Number(e.target.value) : undefined })} /> <span className="n">required</span><br />After the last round: <b>it goes on anyway</b><br /><span className="dim">so a run can never loop forever</span></div>}
      {A.kind && A.kind !== 'send back' && !hasLoop && <div style={{ marginTop: 6 }}><span className="tbtn" data-guide="pop" style={{ fontSize: 11 }} onClick={() => { edit((b) => ({ ...b, links: [...b.links, { from: A.to, to: A.from, kind: 'send back', maxRounds: 2 }] })); setArrow(draft.links.length); }}>↺ Loop back: {at(A.to)?.name} → {at(A.from)?.name}, max 2 rounds</span></div>}
      <div style={{ marginTop: 6 }}><span className="tbtn" style={{ fontSize: 11 }} onClick={() => { edit((b) => ({ ...b, links: b.links.filter((_, n) => n !== arrow) })); setArrow(null); }}>Delete arrow</span></div>
    </div>;
  })();
  const dotPop = dotS && <div style={pop}>
    {issues[dotS.id].map((l) => <div key={l.t}><b className="n">● </b>{l.t}</div>)}
    <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {issues[dotS.id].some((l) => l.fix?.field === 'tools') && <span className="tbtn" style={{ fontSize: 11 }} onClick={() => { setStage(dotS.id, { tools: [] }); setDot(''); }}>No tools needed</span>}
      <span className="tbtn p" style={{ fontSize: 11 }} onClick={() => { setSel(dotS.id); setHl(`${dotS.id}:${issues[dotS.id][0].fix?.field ?? ''}`); setDot(''); }}>Fix in the editor ▸</span>
      <span className="tbtn" style={{ fontSize: 11 }} onClick={() => setDot('')}>✕</span></div></div>;
  const mx = Math.max(1, ...draft.stages.map((s) => s.x + NW)), my = Math.max(1, ...draft.stages.map((s) => s.y + NH)), ms = Math.min(110 / mx, 66 / my);
  const tb: Array<[string, string, () => void, boolean?]> = [['tb-out', '−', () => setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 10) / 10))], ['tb-zoom', `${Math.round(zoom * 100)}%`, () => setZoom(1), zoom === 1], ['tb-in', '+', () => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))],
    ['tb-fit', '⤢ Fit', fit], ['tb-tidy', '✦ Tidy', () => { edit((b) => ({ ...b, stages: tidy(b.stages, b.links) })); flash('✦ Tidied: blocks lined up by run order.'); }],
    ['tb-undo', '↶', undo, !hist.undo.length], ['tb-redo', '↷', redo, !hist.redo.length], ['tb-prev', prev ? '▶ Preview path · on' : '▶ Preview path', () => setPrev(!prev)]];
  const canvasv = () => <div style={{ display: 'grid', gridTemplateColumns: `150px minmax(0,1fr) ${side ? 340 : 280}px`, minHeight: 0 }}>
    <div style={{ borderRight: '1px solid var(--ln)', padding: 10, fontSize: 12 }}>{lbl('PALETTE · drag in')}
      {PAL.map(([k, t, kind]) => <div key={k} data-guide={k} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', kind)} onClick={() => add(kind)}
        style={{ border: '1px solid var(--ln)', padding: '7px 8px', marginBottom: 6, background: '#0d2230', cursor: 'pointer' }}>{t}</div>)}
      <div className="dim" style={{ fontSize: 11, marginTop: 10 }}>Click or drag in a block<br />Drag a block to move it<br />Bottom dot → another block = an arrow</div></div>
    <div style={{ display: 'grid', gridTemplateRows: '40px minmax(0,1fr)', minWidth: 0, minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '0 10px', borderBottom: '1px solid var(--ln)', overflow: 'hidden', whiteSpace: 'nowrap' }}>
        {tb.map(([k, t, f, off]) => <button key={k} className="tbtn" data-guide={k} disabled={off} style={{ opacity: off ? 0.6 : 1, background: 'none' }} onClick={f}>{t}</button>)}
      </div>
      <div style={{ position: 'relative', minHeight: 0 }}>
        <div ref={cv} style={{ position: 'absolute', inset: 0, overflow: 'auto', backgroundImage: 'radial-gradient(rgba(0,255,240,.13) 1px,transparent 1px)', backgroundSize: '20px 20px' }}
          onClick={(e) => { if (e.target === e.currentTarget) { setSel(''); setLinking(''); setArrow(null); setDot(''); } }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const k = e.dataTransfer.getData('text/plain') as BlockKind | 'par'; const r = e.currentTarget.getBoundingClientRect();
            if (k) add(k, { x: Math.max(0, Math.round((e.clientX - r.left + e.currentTarget.scrollLeft) / zoom - NW / 2)), y: Math.max(0, Math.round((e.clientY - r.top + e.currentTarget.scrollTop) / zoom - NH / 2)) }); }}>
          <div style={{ position: 'relative', width: W, height: H, transform: `scale(${zoom})`, transformOrigin: '0 0', pointerEvents: 'none' }}>
            <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#00fff0" /></marker></defs>
              <g stroke="#00fff0" fill="none">{edges}</g><style>{'text{fill:#7fa9b2;font-size:11px;stroke:none}'}</style></svg>
            <div style={{ pointerEvents: 'auto' }}>{draft.stages.map(node)}</div>
          </div>
          {!draft.stages.length && <div className="dim" style={{ position: 'absolute', left: 30, top: 30 }}>Empty canvas: click or drag a block in from the palette.</div>}
        </div>
        <AskBar change={change} busy={waiting === 'ask'} err={askErr} onAsk={askChange} onStop={stopWaiting} onKeep={() => setAsked(null)} onUndo={() => { setAsked(null); undo(); }} onErr={setAskErr} />
        {prev && <div style={{ position: 'absolute', left: 12, top: 8, right: 12, border: '1px solid var(--cy)', background: 'rgba(0,255,240,.08)', padding: '6px 10px', fontSize: 12, zIndex: 3 }}>▶ Preview: the order a run will take. Blocks with the same number run at the same time. No AI is called. Loops shown once.</div>}
        {dotPop || arrowPop}
        <div style={{ position: 'absolute', right: 10, bottom: 10, width: 120, height: 80, border: '1px solid var(--ln)', background: 'rgba(0,10,14,.8)' }}><span className="dim" style={{ fontSize: 9, padding: '2px 4px' }}>map</span>
          {draft.stages.map((s) => <div key={s.id} style={{ position: 'absolute', left: 5 + s.x * ms, top: 10 + s.y * ms, width: Math.max(3, NW * ms), height: Math.max(2, NH * ms), background: color(s) }} />)}</div>
      </div>
    </div>
    {side ? sideFor() : <div className="sp" style={{ overflow: 'auto' }}>{S ? <>
      <h3>{S.name || KIND[S.kind]}</h3>{editor(S)}
      <div className="dim" style={{ fontSize: 11, margin: '6px 0' }}>In chat: {draft.chatView.terminal.includes(String(draft.stages.indexOf(S) + 1)) ? 'terminal inline here' : 'one block'}</div>
      <div style={{ display: 'flex', gap: 6 }}><span className="tbtn" onClick={() => dup(S)}>Duplicate</span><span className="tbtn" onClick={() => remove(S.id)}>Delete</span></div>
    </> : <>
      <h3>Recipe</h3><div style={{ fontSize: 12, lineHeight: 1.6 }}>{draft.title}<br /><span className="dim">{draft.stages.length} blocks · {draft.stages.filter((s) => s.kind === 'merge').length} merge · {draft.stages.filter((s) => s.kind === 'decision').length} decision · {draft.links.filter((l) => l.kind === 'send back').length} loop</span></div>
      {lbl('ARROWS')}<div style={{ fontSize: 12, lineHeight: 1.7 }}>→ hands on<br />⇢ challenges<br />→ agrees in part<br />→ merges<br /><span style={{ color: '#ff9cf7' }}>↺ send back (needs max rounds)</span></div>
      {lbl('IN ▤ STAGES THIS SHOWS AS')}<div className="dim" style={{ fontSize: 12 }}>the blocks in order · a loop as "↺ back to N, max R"</div>
      <div className="dim" style={{ fontSize: 11, marginTop: 10 }}>Click any block to edit it.</div></>}</div>}
  </div>;

  // ---------- side panels
  const firstFix = shown.findIndex((l) => l.fix);
  const sideFor = () => side === 'check' ? <div className="sp" style={{ overflow: 'auto' }}><h3>✓ Check · {nFix ? `${nFix} to fix` : 'nothing to fix'}</h3>
    {shown.map((l, i) => <div className="ck" key={i}><span className={l.s}>{l.s === 'y' ? '✓' : l.s === 'n' ? '✗' : '⚠'}</span><span>{l.t}</span>{l.fix ? <a data-guide={i === firstFix ? 'fix' : undefined} style={{ cursor: 'pointer' }} onClick={() => fix(l.fix)}>fix ▸</a> : <span />}</div>)}
    <div className="dim" style={{ fontSize: 11, margin: '8px 0' }}>Click fix and it jumps to the spot. Check runs again by itself as you edit. Publish stays locked until nothing is ✗.</div>
    <span className="tbtn" onClick={() => setSide('')}>Close</span></div>
    : side === 'chatview' ? <div className="sp" style={{ overflow: 'auto' }}><h3>✱ Chat view</h3><p className="dim" style={{ fontSize: 12, marginBottom: 6 }}>How a run of this recipe looks in chat. Required before Publish.</p>
      {CHAT_FIELDS.map(([k, t]) => <div className="fr" key={k} style={{ gridTemplateColumns: '110px 1fr' }}><b>{t}</b><input className="inp" style={IN} value={draft.chatView[k]} placeholder={k === 'terminal' ? term : SUGGEST[k]} onChange={(e) => edit((b) => ({ ...b, chatView: { ...b.chatView, [k]: e.target.value } }))} /></div>)}
      <div className="cardx"><b style={{ color: '#ff9a5a' }}>✦ Suggestion</b> terminal {term}{pasteIdx >= 0 ? ": it's where the first paste-only AI is." : ': no stage needs a paste.'}{' '}
        <span className="tbtn" style={{ fontSize: 11 }} onClick={() => edit((b) => ({ ...b, chatView: { turn: b.chatView.turn || SUGGEST.turn, view: b.chatView.view || SUGGEST.view, result: b.chatView.result || SUGGEST.result, terminal: b.chatView.terminal || term } }))}>Use suggestions</span> <span className="dim">by fixed rules, no AI</span></div>
      <div style={{ marginTop: 10 }}><span className="tbtn" onClick={() => setSide('')}>Close</span></div></div>
    : side === 'publish' ? <div className="sp" style={{ overflow: 'auto' }}><h3>Publish v{(cur?.published ?? 0) + 1}?</h3>
      {([['Name', draft.title], ['Version', `v${(cur?.published ?? 0) + 1} (from ${label})`], ['Shows in', 'New chat → Recipe list, and ▶ Run with checks / ⚡ Run now here'],
        ['Products', lines.some((l) => /Manifold can't/.test(l.t)) ? 'all except Manifold (it has cloud AIs; Manifold stays local)' : 'all'], ['Old runs', 'keep the version they ran']] as Array<[string, ReactNode]>).map(([a, b]) => <div className="fr" key={a} style={{ gridTemplateColumns: '100px 1fr' }}><b>{a}</b><div>{b}</div></div>)}
      {lbl('BEFORE IT CAN GO')}
      <div className="ck"><span className={selId && !dirty ? 'y' : 'n'}>{selId && !dirty ? '✓' : '✗'}</span><span>Saved as a draft</span><span /></div>
      <div className="ck"><span className={nFix ? 'n' : 'y'}>{nFix ? '✗' : '✓'}</span><span>✓ Check: {nFix ? `${nFix} to fix` : 'nothing to fix'}</span>{nFix ? <a style={{ cursor: 'pointer' }} onClick={runCheck}>open ▸</a> : <span />}</div>
      <div className="ck"><span className={rated ? 'y' : 'n'}>{rated ? '✓' : '✗'}</span><span>Test run rated ★</span>{rated ? <span /> : <a style={{ cursor: 'pointer' }} onClick={() => setMode('test')}>open ▸</a>}</div>
      <div style={{ marginTop: 12 }}><span className="go" data-guide="publish-go" style={{ cursor: 'pointer' }} onClick={publish}>{canPub ? '' : '🔒 '}Confirm publish</span> <span className="tbtn" onClick={() => setSide('')}>Cancel</span></div></div>
    : null;

  const chip = (m: Mode, t: string) => <span className={`tbtn mch ${mode === m ? 'on' : ''}`} data-guide={`m-${m}`} aria-current={mode === m ? 'page' : undefined} onClick={() => { setMode(m); setOv(''); }}>{t}</span>;
  const badgeId = d.rows.find((r) => r.needsRecheck)?.id ?? selId;
  const views: Record<Mode, () => ReactNode> = { start: () => startv, describe: () => describev, stages: () => stagesv, canvas: canvasv, test: () => testv, track: trackv };

  return (
    <div style={{ gridRow: 'span 2', display: 'grid', gridTemplateColumns: `230px minmax(0,1fr)${side && mode !== 'canvas' ? ' 360px' : ''}`, minHeight: 0, position: 'relative' }}>
      <div className="rl2" style={{ overflow: 'auto' }}>
        <h4 style={{ display: 'flex', alignItems: 'center' }}>RECIPES<span className="tbtn p" data-guide="new" style={{ marginLeft: 'auto', fontSize: 11, letterSpacing: 0, cursor: 'pointer' }} onClick={startNew}>＋ New</span></h4>
        {selId === '' && <div className="it on" aria-current="true"><b>{draft.title || 'New recipe'}</b><br /><span className="dim" style={{ fontSize: 11 }}>not saved yet</span></div>}
        {d.rows.map((r) => { const on = r.id === selId; return (
          <div key={r.id} className={`it ${on ? 'on' : ''}`} aria-current={on ? 'true' : undefined} style={{ cursor: on ? 'default' : 'pointer', position: 'relative' }} onClick={on ? undefined : () => pick(r.id)}>
            {on && <span className="tbtn" data-guide="rmore" style={{ float: 'right', padding: '0 7px' }} onClick={() => setOv(ov === 'menu' ? '' : 'menu')}>⋯</span>}
            <b>{r.title}</b><br /><span className={r.needsRecheck ? 'w' : 'dim'} data-guide={r.id === badgeId ? 'badge' : undefined} style={{ fontSize: 11 }}>{r.needsRecheck ? '⚠ needs re-check: a model it uses changed' : on ? label : r.label}</span>
            {on && ov === 'menu' && <div className="menu" style={{ left: 0, top: '100%', width: 214, cursor: 'default' }}>
              <div style={{ cursor: 'pointer' }} onClick={() => { setMode('track'); setOv(''); }}>📈 Track record (runs, ratings, versions)</div>
              {runs.length > 0 && <div style={{ cursor: 'pointer' }} onClick={() => setOv('runs')}>🕘 Older runs (before recipes ran in chats)</div>}
              <div style={{ cursor: 'pointer' }} onClick={copy}>⧉ Copy as a new recipe</div>
              {r.builtIn ? <div className="dim">🗑 Retire: built-in recipes stay</div> : <div style={{ cursor: 'pointer' }} onClick={() => setOv('retire')}>🗑 Retire (goes to Trash)</div>}
            </div>}
          </div>); })}
        {d.err && <div className="n" style={{ fontSize: 12 }}>{d.err}</div>}
        {!d.rows.length && !d.err && <div className="dim" style={{ fontSize: 12 }}>—</div>}
      </div>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr) 36px' }}>
        <Top><b style={{ maxWidth: 260, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={draft.title}>Recipes · {mode === 'start' ? 'New recipe' : draft.title || 'New recipe'}</b>
          {chip('describe', '✦ Describe')}{chip('stages', '▤ Stages')}{chip('canvas', '◇ Canvas')}{selId && chip('track', '📈 Track record')}
          <span style={{ flex: 1, display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            {selId && cur && cur.published > 0 && <>
              <span className="tbtn" data-guide="rc-run-checks" title="Opens New chat with this recipe's seats; check them, then Start" onClick={() => nav(`/chats/new?recipe=${selId}`)}>▶ Run with checks</span>
              {runQ === null ? <span className="tbtn" data-guide="rc-run-now" title="Asks only the question, then starts" onClick={() => setRunQ('')}>⚡ Run now</span>
                : <span style={{ display: 'inline-flex', gap: 4 }}><input className="inp" autoFocus style={{ ...IN, width: 220, padding: '1px 8px' }} placeholder="Your question…" aria-label="Question for this recipe" value={runQ} onChange={(e) => setRunQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setRunQ(null); }} />
                  {askRun.length > 0 && <span className="tbtn" data-guide="rc-run-give" aria-pressed={giveRun} title='"Ask me" add-ons this recipe uses: asked once, for this run only' style={giveRun ? { borderColor: 'var(--cy)', color: 'var(--cy)' } : { borderColor: 'var(--am)', color: 'var(--am)' }} onClick={() => setGiveRun(!giveRun)}>{giveRun ? '✓ Given' : '🔧 Give'} {askRun.map((a) => a.name).join(', ')} for this run?</span>}
                  <span className="tbtn p" onClick={async () => { const q = (runQ ?? '').trim(); if (!q) return; try { const c = (await ws.createChat({ title: q.slice(0, 80), mode: 'recipe', recipeId: selId, addons: giveRun ? askRun.map((a) => a.id) : [] })).chat; await ws.ask(c.id, q); nav(`/chats/c/${c.id}`); } catch (e) { flash(`Not started: ${msg(e)}`); } }}>Go ▸</span>
                  <span className="tbtn" onClick={() => setRunQ(null)}>✕</span></span>}</>}
            <span className="tbtn" data-guide="check" onClick={runCheck}>✓ Check</span>
            <span className={`tbtn ${mode === 'test' ? 'mch on' : ''}`} data-guide="test" aria-current={mode === 'test' ? 'page' : undefined} onClick={() => { setMode('test'); setOv(''); }}>▶ Test run</span>
            <span className="tbtn" data-guide="save" onClick={busy ? undefined : save}>{busy ? 'Saving…' : 'Save draft'}</span>
            <span className="tbtn p" data-guide="pub" onClick={() => { setSide('publish'); setOv(''); }}>Publish</span>
          </span></Top>
        <div className="body" style={{ minHeight: 0, overflow: 'hidden' }}>{selId === null ? <div className="dim" style={{ padding: 20 }}>{d.err || 'Loading recipes…'}</div> : views[mode]()}</div>
        <div className="stat"><span>Version: <b>{label}</b></span>
          <span>Check: {checked || chk ? <span className={nFix ? 'w' : 'y'}>{nFix ? `${nFix} to fix` : '✓ nothing to fix'}</span> : <span className="w">not run</span>}</span>
          <span>Test run: {rated ? <span className="y">★ rated</span> : '—'}</span>
          <span className="dim" style={{ marginLeft: 'auto' }}>Describe, Stages and Canvas edit the same recipe</span></div>
      </div>
      {mode !== 'canvas' && sideFor()}
      {ov === 'runs' && <div className="ov dr"><span className="tbtn" style={{ float: 'right' }} onClick={() => setOv('')}>✕</span><h3>🕘 Run history</h3>
        {runs.map((r) => <div className="gt" key={r.id}><span>{r.rating === 'up' ? '★' : r.rating === 'down' ? '↩' : '·'}</span><span>{new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.status} · rating {r.rating ?? '—'} · cost —</span></div>)}
        {!runs.length && <p className="dim">No runs yet.</p>}
        <p className="dim" style={{ marginTop: 10 }}>Start a run with ▶ Run with checks (opens New chat with this recipe's seats) or ⚡ Run now (asks only the question), or pick it in New chat → Recipe. Each run shows here.</p></div>}
      {ov === 'retire' && <><div className="shade" onClick={() => setOv('')} /><div className="ov dlg"><h3>Retire "{draft.title}"?</h3>
        <div className="gt"><span>🗑</span><span>A copy goes to the Trash (~/.nexushub-trash) and it leaves this list. Nothing is deleted.</span></div>
        <div style={{ marginTop: 12 }}><span className="btn pri" style={{ fontSize: 12, marginRight: 6 }} onClick={retire}>Retire</span><span className="btn gh" style={{ fontSize: 12 }} onClick={() => setOv('')}>Cancel</span></div></div></>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
