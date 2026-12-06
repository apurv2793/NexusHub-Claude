import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { readyOf, signOf } from '../../../../../shared/blocks.ts';
import type { ProviderCard } from '../../../../../shared/dock.ts';
import type { Block, Recipe, Step } from '../../../../../shared/engine.ts';
import { sentenceOf } from '../../../../../shared/recipeWords.ts';
import { blocksApi, dockApi, errText, type DockWin, type Run } from '../../api/blocks';
import { req } from '@/lib/api';
import { ws } from '../../api/workspace';
import type { AI } from './shared';
import '../../mockup-css/chat-redesign.css';

// Chat redesign phase 5 (owner-approved parts 6–11, 5 Dec): one running page for every recipe. Two slim top rows;
// steps on the left (loops fold into one group); a one-line digest, summary cards (a local AI writes two lines each;
// click for the full text), a layout that follows the block; the box at the bottom for the note between steps, the
// countdown with ✋ Hold, the verdict and the follow-up with ⛓ Run a recipe.
type Props = { chatId: string; title: string; ais: AI[]; chatTitles?: Record<string, string>; onMove: () => void; reload: () => void };
const sideBy = (r: Recipe) => r.id === 'debate';

export function RunView({ chatId, title, ais, onMove, reload }: Props) {
  const nav = useNavigate();
  const [run, setRun] = useState<Run | null>(null);
  const [dock, setDock] = useState<ProviderCard[]>([]);
  const [wins, setWins] = useState<DockWin[]>([]);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [board, setBoard] = useState(false);
  const [pop, setPop] = useState<null | 'settings' | 'files' | 'more' | 'chain' | 'swap'>(null);
  const [note, setNote] = useState('');
  const [fu, setFu] = useState({ to: 'everyone', text: '' });
  const [stars, setStars] = useState(0);
  const [edit, setEdit] = useState<string | null>(null);
  const [files, setFiles] = useState<{ list: Array<{ path: string; name: string }>; text: string; name: string } | null>(null);
  const [lessons, setLessons] = useState('');
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [nx, setNx] = useState<{ r: Recipe; ais: string[]; note: string } | null>(null); // ⛓ the next recipe, tweaked before it runs
  const [now, setNow] = useState(0);
  const [wait, setWait] = useState('');
  const load = useCallback(async () => {
    try { const [r, d] = await Promise.all([blocksApi.run(chatId), dockApi.list()]); setRun(r.run); setDock(d.providers); setWins(d.windows.filter((x) => x.chat === chatId)); setErr((x) => (x.startsWith('Saved') ? x : '')); } catch (e) { setErr(errText(e)); }
    // Summaries, digests and lessons wait in a machine's line: say so when that line is parked (e.g. the machine is out).
    try {
      const l = await req<{ lanes: Array<{ machine: string; parked: { reason: string } | null; waiting: Array<{ chatId: string }>; running: { chatId: string } | null }> }>('/api/v1/system/lineup');
      const lane = l.lanes.find((x) => x.parked && (x.waiting.some((w) => w.chatId === chatId) || x.running?.chatId === chatId));
      setWait(lane ? `Summaries wait for ${lane.machine}: ${lane.parked!.reason}` : '');
    } catch { setWait(''); }
  }, [chatId]);
  useEffect(() => { const t = setTimeout(load, 0), i = setInterval(load, 1500), c = setInterval(() => setNow(Date.now()), 500); return () => { clearTimeout(t); clearInterval(i); clearInterval(c); }; }, [load]);
  const done = run?.status === 'done';
  useEffect(() => { if (!done && run?.waiting?.what !== 'verdict' && run?.waiting?.what !== 'accept') return; void req<{ text: string }>(`/api/v1/workspace/chats/${chatId}/files/read?path=lessons.md`).then((r) => setLessons(r.text), () => setLessons('')); }, [done, run?.waiting?.what, chatId, run?.updatedAt]);

  const act = async (f: () => Promise<{ run: Run } | unknown>) => { setErr(''); try { const r = await f(); if (r && typeof r === 'object' && 'run' in r) setRun((r as { run: Run }).run); setPop(null); await load(); } catch (e) { setErr(errText(e)); } };
  const color = (id: string) => dock.find((d) => d.id === id)?.color ?? ais.find((a) => a.key === id)?.c ?? '#5affc0';
  const name = (id: string) => run?.ctx.names[id] ?? id;

  // Loops: a check that goes back folds the steps it repeats into one group.
  if (!run) return <div className="cr q-runpage" style={{ placeItems: 'center', display: 'grid' }}><span className="q-dim">{err || 'Opening the run…'}</span></div>;
  const loops = run.recipe.blocks.flatMap((b, i) => (b.kind === 'check' && b.back ? [{ from: run.recipe.blocks.findIndex((x) => x.id === b.back), to: i, max: b.max ?? 5 }] : []));
  const R = run.recipe, cur = [...run.steps].reverse().find((s) => !s.done) ?? run.steps[run.steps.length - 1];
  const shownKey = sel ?? cur?.key, shown = run.steps.find((s) => s.key === shownKey) ?? cur;
  const blockOf = (s: Step) => R.blocks[s.index];
  const latestOf = (bi: number) => [...run.steps].reverse().find((s) => s.index === bi);
  const tallyAt = R.blocks.findIndex((b, i) => b.kind === 'tally' && i > (cur?.index ?? 0)); // the Standoff running now (a chat can run on with a second one)
  const part = (i: number) => /^p\d+-/.exec(R.blocks[i]?.id ?? '')?.[0] ?? '', partStart = cur ? R.blocks.findIndex((b, i) => part(i) === part(cur.index)) : 0;
  const inStandoff = tallyAt > 0 && cur && !cur.done && cur.index > partStart && part(tallyAt) === part(cur.index);
  const free = dock.filter((d) => !run.ctx.ais.includes(d.id) && (d.id !== 'kimi' || run.kimiOn));
  const locals = ais.filter((a) => a.k === 'local' && !a.dis && !run.ctx.ais.includes(a.key));

  // ⛓ Next recipe (owner, 6 Dec): change the AIs and the steps, then run it here (same chat, same windows) or in a new chat.
  const nm = (id: string) => run.ctx.names[id] ?? dock.find((d) => d.id === id)?.name ?? ais.find((a) => a.key === id)?.n ?? id;
  const nextPanel = (x: { r: Recipe; ais: string[]; note: string }) => {
    const setB = (i: number, b: Partial<Block> | null) => setNx({ ...x, r: { ...x.r, blocks: b ? x.r.blocks.map((y, j) => (j === i ? { ...y, ...b } : y)) : x.r.blocks.filter((_, j) => j !== i) } });
    const addable = [...dock.filter((d) => !x.ais.includes(d.id) && (d.id !== 'kimi' || run.kimiOn)).map((d) => [d.id, d.name]), ...ais.filter((a) => a.k === 'local' && !a.dis && !x.ais.includes(a.key)).map((a) => [a.key, `${a.n} (local)`])];
    return <div data-guide="next-recipe" style={{ width: '100%', marginTop: 8, borderTop: '1px solid rgba(0,255,240,.2)', paddingTop: 8 }}>
      <div className="q-row"><b>Next: {x.r.name}</b><span className="q-dim">change it for this run only (your saved recipe stays as it is)</span><span style={{ flex: 1 }} /><button onClick={() => setNx(null)}>✕</button></div>
      <div className="q-row" style={{ marginTop: 6, flexWrap: 'wrap' }}><span>AIs:</span>{x.ais.map((a) => <span key={a} className="q-chip">{nm(a)} <button aria-label={`Remove ${nm(a)}`} style={{ border: 0, padding: '0 2px' }} onClick={() => setNx({ ...x, ais: x.ais.filter((y) => y !== a) })}>✕</button></span>)}
        {addable.length > 0 && <select value="" onChange={(e) => e.target.value && setNx({ ...x, ais: [...x.ais, e.target.value] })}><option value="">+ add</option>{addable.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}</div>
      {x.r.blocks.map((b, i) => <div key={b.id} className="q-row" style={{ marginTop: 4 }}><span style={{ minWidth: 150 }}>{i + 1}. {b.title}</span>
        <input style={{ flex: 1 }} value={b.task ?? ''} placeholder={sentenceOf(b, run.ctx.names, x.r)} onChange={(e) => setB(i, { task: e.target.value })} />
        {x.r.blocks.length > 1 && <button aria-label={`Remove step ${b.title}`} onClick={() => setB(i, null)}>✕</button>}</div>)}
      <textarea style={{ marginTop: 6 }} placeholder="Note for the first step (optional)…" value={x.note} onChange={(e) => setNx({ ...x, note: e.target.value })} />
      <div className="q-row" style={{ marginTop: 6 }}><span style={{ flex: 1 }} />
        <button disabled={!x.ais.length} title="A separate chat that reads this one; its AIs open fresh windows" onClick={() => void act(async () => { const c = await blocksApi.chain(chatId, { recipe: x.r, ais: x.ais, ...(x.note.trim() ? { question: x.note } : {}) }); setNx(null); reload(); nav(`/chats/c/${c.chat.id}`); return c; })}>New chat ▸</button>
        <button className="q-go" disabled={!x.ais.length} title="Runs on in this chat: same AI windows, which remember everything" onClick={() => void act(async () => { const o = await blocksApi.continueHere(chatId, { recipe: x.r, ais: x.ais, note: x.note }); setNx(null); return o; })}>Continue here ▸</button></div></div>;
  };

  // ---- one answer card (or where its turn stands) ----
  const card = (st: Step, ai: string) => {
    const b = blockOf(st), text = st.answers[ai], sum = run.summaries?.[st.key]?.[ai], key = `${st.key}:${ai}`, big = open[key] || b.kind === 'ask';
    const wd = wins.find((x) => x.provider === ai), mine = wd?.current?.label === st.key, next = !!wd?.queue.some((q) => q.label === st.key);
    const ending = text ? (b.ending === 'ready' ? readyOf(text) : null) : null;
    return (
      <div key={key} className="q-card q-acard" style={{ ['--c' as string]: color(ai) }} data-guide={`card-${ai}`}>
        <div className="q-row"><span className="q-who">{name(ai)}</span>{ending && <span className={`q-badge ${ending.ready ? 'q-ok' : 'q-am'}`}>{ending.ready ? 'READY' : 'NOT YET'}</span>}<span style={{ flex: 1 }} />
          {text && <button onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}>{big ? 'Summary' : 'Full text'}</button>}</div>
        {text ? (big ? <pre>{text}</pre> : <div style={{ marginTop: 4 }}>{sum ? sum.text.split('\n').filter((l) => l.trim()).map((l, i) => { const m = l.match(/^(Main point|Vs others):\s*(.*)$/i); return <div key={i}>{m ? <><span className="q-dim" style={{ fontSize: 10, textTransform: 'uppercase' }}>{m[1]} </span>{m[2]}</> : l}</div>; }) : <span>{text.slice(0, 220)}{text.length > 220 ? '…' : ''}</span>}{sum && <div className="q-dim" style={{ fontSize: 10, marginTop: 2 }}>summary by {sum.by}</div>}</div>)
          : st.done ? <div className="q-dim">No answer (left when the run moved on).</div>
          : ai.startsWith('local:') ? <div className="q-dim">Thinking on its machine…</div>
          : mine ? <div className="q-am" style={{ marginTop: 6 }}>{wd!.current!.typed ? 'Typed in its window in the dock · press Enter ↵' : `Start ${name(ai)} in its window in the dock`}</div>
          : next ? <div className="q-dim">Next in its window, after its turn now.</div>
          : <div className="q-dim">Waiting…</div>}
      </div>
    );
  };

  // ---- the answers area for one step, laid out by its block ----
  const stepView = (st: Step) => {
    const b = blockOf(st), from = b.sees?.find((x) => x === 'last' || x === 'others-last' || x === 'all');
    const prev = run.steps.filter((x) => x.done && Object.keys(x.answers).length && run.steps.indexOf(x) < run.steps.indexOf(st)).pop();
    return (
      <div>
        {wait && !run.digests?.[st.key] && <div className="q-dim" style={{ fontSize: 11, marginBottom: 6 }}>⏳ {wait}. Cards show each answer's first lines until then.</div>}
        {run.digests?.[st.key] && <div className="q-digest" data-guide="digest">{run.digests[st.key].text} <span className="q-dim" style={{ fontSize: 10 }}>· {run.digests[st.key].by}</span></div>}
        {from && prev && <div className="q-handoff">handed in from step {prev.index + 1} ({R.blocks[prev.index].title}{prev.round > 1 ? `, round ${prev.round}` : ''}){from === 'others-last' ? ' · each sees the others only' : ''}</div>}
        {st.outcome && <div className="q-digest" style={{ borderLeftColor: 'var(--am)' }}>{b.title}: {st.outcome}</div>}
        {b.kind === 'check' && b.rule === 'ready' && checkBadges(st, b)}
        {b.kind === 'check' && b.rule === 'sign' && Object.keys(st.answers).length > 0 && <div className="q-row" style={{ marginBottom: 8 }}>{Object.entries(st.answers).map(([ai, t]) => { const s = signOf(t); return <span key={ai} className={`q-badge ${s?.sign === 'yes' ? 'q-ok' : s?.sign === 'objection' ? 'q-am' : 'q-bad'}`}>{name(ai)}: {s ? (s.sign === 'objection' ? `yes, objecting: ${s.objection}` : s.sign) : 'no SIGN line (counts as no)'}</span>; })}</div>}
        {b.kind === 'tally' && run.tally && <div className="q-card" style={{ marginBottom: 8 }}><b>Points accepted by the others</b>{Object.entries(run.tally.points).map(([ai, ps]) => <div key={ai} style={{ marginTop: 4 }}><span style={{ color: color(ai) }}>{name(ai)} · {ps.length}</span>{run.drafters?.includes(ai) && <span className="q-badge q-ok" style={{ marginLeft: 6 }}>drafts</span>}{ps.map((p) => <div key={p.point} className="q-dim">— {p.point} (by {p.by.map(name).join(', ')})</div>)}</div>)}</div>}
        {b.who?.includes('drafters') && run.kept && <div className="q-row" style={{ marginBottom: 8 }}>{Object.entries(run.kept).map(([ai, k]) => <span key={ai} className={`q-badge ${k.kept === k.of ? 'q-ok' : 'q-am'}`}>{name(ai)}: {k.kept} of {k.of} points kept</span>)}</div>}
        {st.who.length > 0 && <div className="q-grid" style={{ gridTemplateColumns: b.kind === 'ask' || st.who.length === 1 ? '1fr' : sideBy(R) ? `repeat(${st.who.length}, minmax(0,1fr))` : 'repeat(auto-fill, minmax(320px, 1fr))' }}>{st.who.map((ai) => card(st, ai))}</div>}
      </div>
    );
  };
  const checkBadges = (st: Step, b: Block) => {
    const of = [...run.steps].reverse().find((x) => x.block === (b.of ?? R.blocks[st.index - 1]?.id) && x.done && run.steps.indexOf(x) < run.steps.indexOf(st));
    return <div className="q-row" style={{ marginBottom: 8 }}>{Object.entries(of?.answers ?? {}).map(([ai, t]) => { const r = readyOf(t); return <span key={ai} className={`q-badge ${r?.ready ? 'q-ok' : 'q-am'}`} title={r?.why}>{name(ai)}: {r ? (r.ready ? 'READY' : 'NOT YET') : 'no ending'}{r?.why ? ` — ${r.why}` : ''}</span>; })}</div>;
  };

  // ---- steps list (loops folded) ----
  const stepRow = (bi: number) => {
    const b = R.blocks[bi], st = latestOf(bi), isCur = cur?.index === bi && !cur.done;
    const n = st ? Object.keys(st.answers).length : 0;
    return <div key={bi} className={`q-st${isCur ? ' q-cur' : ''}${st && st.key === shown?.key ? ' q-sel' : ''}`} onClick={() => st && setSel(st.key)} data-guide={`step-${b.id}`}>
      {st?.done ? '✓' : isCur ? <span className="q-am">●</span> : '○'} {b.title}{st && st.who.length ? <span className="q-dim"> · {n} of {st.who.length}</span> : ''}
      <div className="q-dim" style={{ fontSize: 10 }}>{b.kind === 'askMany' ? 'Ask many' : b.kind === 'ask' ? 'Ask' : b.kind}{st?.outcome ? ` · ${st.outcome.slice(0, 60)}` : ''}</div>
    </div>;
  };
  const listed: React.ReactNode[] = [];
  for (let i = 0; i < R.blocks.length; i++) {
    const lp = loops.find((l) => l.from === i);
    if (lp) {
      const round = run.rounds[lp.from] ?? 1, rounds = [...new Set(run.steps.filter((s) => s.index === lp.from).map((s) => s.round))];
      listed.push(<div key={`loop${i}`} className="q-loop"><div className="q-dim" style={{ fontSize: 11, marginBottom: 4 }}>↻ {R.blocks[lp.from].title} → {R.blocks[lp.to].title} · round {round} of max {lp.max}</div>
        {rounds.length > 1 && <div className="q-row" style={{ marginBottom: 4 }}>{rounds.map((r) => <button key={r} style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => setSel(run.steps.find((s) => s.index === lp.from && s.round === r)?.key ?? null)}>r{r}</button>)}</div>}
        {Array.from({ length: lp.to - lp.from + 1 }, (_, k) => stepRow(lp.from + k))}</div>);
      i = lp.to;
    } else listed.push(stepRow(i));
  }

  // ---- bottom box ----
  const w = run.waiting, secs = run.autoAt ? Math.max(0, Math.ceil((run.autoAt - now) / 1000)) : 0;
  const pickAi = (k: string) => setFu((f) => ({ ...f, to: k }));
  const bottom = run.status === 'stopped' ? <span className="q-dim">Stopped.</span>
    : w?.what === 'continue' && w.auto ? <><span>{w.says} <b className="q-am">in {secs}s</b></span><span style={{ flex: 1 }} /><button className="q-warn" onClick={() => void act(() => blocksApi.owner(chatId, { act: 'hold' }))}>✋ Hold</button><button onClick={() => void act(() => blocksApi.owner(chatId, { act: 'continue' }))}>Go now ▸</button></>
    : w?.what === 'continue' || w?.what === 'pause' ? <><textarea placeholder={`Note for the next step (optional)… e.g. "judge on cost, not speed"`} value={note} onChange={(e) => setNote(e.target.value)} />
        <div style={{ position: 'relative' }}><button onClick={() => setPop(pop === 'swap' ? null : 'swap')}>⇄ Swap</button>{pop === 'swap' && <div className="q-menu" style={{ bottom: 34, right: 0 }}>{run.ctx.ais.flatMap((a) => [...free.map((f) => ({ k: f.id, n: f.name })), ...locals.map((l) => ({ k: l.key, n: `${l.n} (local)` }))].map((o) => <button key={a + o.k} onClick={() => void act(() => blocksApi.swap(chatId, a, o.k))}>{name(a)} → {o.n}</button>))}</div>}</div>
        <button className="q-go" onClick={() => void act(async () => { const r = await blocksApi.owner(chatId, { act: 'continue', note }); setNote(''); return r; })}>Continue ▸</button></>
    : w?.what === 'check' ? <><span>{w.says}</span><span style={{ flex: 1 }} /><button className="q-go" onClick={() => void act(() => blocksApi.owner(chatId, { act: 'yes' }))}>Yes, go on</button><button onClick={() => void act(() => blocksApi.owner(chatId, { act: 'no' }))}>No, go back</button></>
    : w?.what === 'verdict' || w?.what === 'tie' ? <div style={{ width: '100%' }} data-guide="verdict">
        <div className="q-row"><b>{w.what === 'tie' ? 'Tie: pick the winning draft' : 'Verdict'}</b>{w.picked && <span className="q-am">judge picked {name(w.picked)}</span>}<span style={{ flex: 1 }} />
          {w.what === 'verdict' && <span>{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'q-on' : ''} style={{ padding: '2px 6px' }} onClick={() => setStars(n)}>★</button>)}</span>}</div>
        <div className="q-row" style={{ marginTop: 6 }}><input style={{ flex: 1 }} placeholder="Why (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          {(w.options ?? []).map((o) => <button key={o} className={o === w.picked ? 'q-go' : 'q-pri'} onClick={() => void act(() => blocksApi.owner(chatId, { act: 'pick', pick: o, note: [stars ? `Rating: ${'★'.repeat(stars)} (${stars}/5)` : '', note].filter(Boolean).join('\n') }))}>{w.what === 'tie' ? `Draft ${String.fromCharCode(65 + Object.keys(run.drafts ?? {}).indexOf(o))} · ` : ''}{name(o)} wins</button>)}</div></div>
    : w?.what === 'accept' ? <div style={{ width: '100%' }} data-guide="accept">
        <div className="q-row"><b>The treaty is ready.</b><span className="q-dim">Accept it as it is, or edit it first.</span>{run.objections && <span className="q-am">Objections are attached.</span>}<span style={{ flex: 1 }} />
          <button onClick={() => setEdit(edit === null ? run.final ?? '' : null)}>{edit === null ? '✎ Edit' : 'Cancel edit'}</button>
          <button className="q-go" onClick={() => void act(() => blocksApi.owner(chatId, { act: 'pick', pick: 'accept', ...(edit !== null ? { note: edit } : {}) }))}>{edit === null ? 'Accept ▸' : 'Accept with my edits ▸'}</button></div>
        {edit !== null && <textarea style={{ marginTop: 6, minHeight: 160 }} value={edit} onChange={(e) => setEdit(e.target.value)} />}</div>
    : done ? <div style={{ width: '100%' }} data-guide="followup"><div className="q-row">
        <span>To:</span><select value={fu.to} onChange={(e) => pickAi(e.target.value)}><option value="everyone">everyone</option>{run.ctx.ais.map((a) => <option key={a} value={a}>{name(a)}</option>)}{ais.filter((a) => a.k === 'local' && !a.dis && !run.ctx.ais.includes(a.key)).map((a) => <option key={a.key} value={a.key}>{a.n} (local)</option>)}</select>
        <input style={{ flex: 1 }} placeholder="Follow-up question…" value={fu.text} onChange={(e) => setFu((f) => ({ ...f, text: e.target.value }))} />
        <button className="q-go" disabled={!fu.text.trim()} onClick={() => void act(async () => { const r = await blocksApi.followUp(chatId, fu.text, fu.to); setFu({ to: fu.to, text: '' }); return r; })}>Send</button>
        <div style={{ position: 'relative' }}><button onClick={() => { setPop(pop === 'chain' ? null : 'chain'); void blocksApi.recipes().then((r) => setRecipes([...r.builtIn, ...r.yours])); }}>⛓ Run a recipe ▸</button>
          {pop === 'chain' && <div className="q-menu" style={{ bottom: 34, right: 0 }}>{recipes.map((r) => <button key={r.id} onClick={() => { setPop(null); setNx({ r: structuredClone(r), ais: [...run.ctx.ais], note: '' }); }}>{r.name} <span className="q-dim">{r.blurb ?? ''}</span></button>)}</div>}</div>
      </div>{nx && nextPanel(nx)}</div>
    : <><span className="q-dim">{cur && !cur.done ? `Waiting for ${cur.who.filter((a) => !(a in cur.answers)).map(name).join(', ') || '…'}` : 'Working…'}</span><span style={{ flex: 1 }} />
        {inStandoff && <button className="q-warn" onClick={() => void act(() => blocksApi.owner(chatId, { act: 'jump', to: R.blocks[tallyAt].id }))}>Draft treaty now</button>}</>;

  // ---- top rows ----
  const more = async (what: string) => {
    setPop(null);
    if (what === 'rename') { const t = window.prompt('New title', title); if (t?.trim()) await act(async () => { await ws.rename(chatId, t.trim()); reload(); }); }
    if (what === 'move') onMove();
    if (what === 'save') { const n = window.prompt('Name for your recipe', R.name); if (n?.trim()) await act(async () => { const r = await blocksApi.saveRecipe({ ...R, id: '', name: n.trim(), builtIn: false, blocks: R.blocks.filter((b) => !b.id.startsWith('followup-')) }); setErr(`Saved as "${r.recipe.name}" v${r.recipe.version}.`); }); }
    if (what === 'dup') await act(async () => { const c = await blocksApi.start({ recipe: { ...R, blocks: R.blocks.filter((b) => !b.id.startsWith('followup-')) }, question: run.ctx.question, fields: run.ctx.fields, files: run.ctx.files, ais: run.ctx.ais, kimiOn: run.kimiOn, pauseBetween: run.ctx.pauseBetween, countdown: run.ctx.countdown, title: `${title} (copy)` }); reload(); nav(`/chats/c/${c.chat.id}`); });
    if (what === 'stop' && window.confirm('Stop this run? Its AI windows stay open until you close the chat; a typed turn stays in its window.')) await act(() => blocksApi.owner(chatId, { act: 'stop' }));
    if (what === 'close' && window.confirm('Close this chat? Its AI windows in the dock end (the tools in them stop). The answers and the run stay; a later turn opens fresh windows.')) await act(async () => { if (!done && run.status !== 'stopped') await blocksApi.owner(chatId, { act: 'stop' }); await dockApi.closeChat(chatId); });
    if (what === 'trash' && window.confirm('Move this chat and its folder to the Trash? You can put it back from Settings › Trash.')) await act(async () => { await blocksApi.trash(chatId); reload(); nav('/chats/new'); });
  };
  const showFiles = async () => { setPop(pop === 'files' ? null : 'files'); try { const r = await req<{ files: Array<{ path: string; name: string }> }>(`/api/v1/workspace/chats/${chatId}/files`); setFiles({ list: r.files, text: '', name: '' }); } catch (e) { setErr(errText(e)); } };
  const readFile = async (p: string) => { try { const r = await req<{ text: string }>(`/api/v1/workspace/chats/${chatId}/files/read?path=${encodeURIComponent(p)}`); setFiles((f) => f && { ...f, text: r.text, name: p }); } catch (e) { setErr(errText(e)); } };
  const answered = run.steps.filter((s) => Object.keys(s.answers).length);

  return (
    <div className="cr q-runpage" data-guide="runpage">
      <div className="q-top1"><span className="q-t">{title}</span><span className="q-chip" title={R.blurb}>{R.name} · v{R.version}</span>{run.kimiOn && <span className="q-chip">Kimi on</span>}<span className="q-dim">{run.status === 'done' ? 'finished' : run.status === 'stopped' ? 'stopped' : run.status === 'owner' ? 'waiting for you' : 'running'}</span></div>
      <div className="q-top2">
        <button className={pop === 'settings' ? 'q-on' : ''} onClick={() => setPop(pop === 'settings' ? null : 'settings')}>⚙ Settings</button>
        <button className={board ? 'q-on' : ''} onClick={() => setBoard(!board)}>📖 Read all</button>
        <button className={pop === 'files' ? 'q-on' : ''} onClick={() => void showFiles()}>📁 Files</button>
        <button data-guide="run-more" onClick={() => setPop(pop === 'more' ? null : 'more')}>⋯</button>
        {err && <span className={err.startsWith('Saved') ? 'q-ok' : 'q-err'} style={{ alignSelf: 'center' }}>{err}</span>}
        {pop === 'more' && <div className="q-menu" style={{ left: 180, top: 34 }}>{[['rename', 'Rename'], ['move', 'Move…'], ['save', 'Save as my recipe'], ['dup', 'Duplicate'], ['stop', 'Stop'], ['close', 'Close chat…'], ['trash', 'Move to Trash…']].map(([k, t]) => <button key={k} disabled={(k === 'stop' && (done || run.status === 'stopped')) || (k === 'close' && !wins.length)} onClick={() => void more(k)}>{t}</button>)}
          {!done && run.status !== 'stopped' && run.ctx.ais.length > 2 && run.ctx.ais.map((a) => <button key={`drop-${a}`} data-guide="run-drop" onClick={() => { setPop(null); if (confirm(`Drop ${name(a)} from this chat? The run goes on without it; its answers so far stay.`)) void act(() => blocksApi.drop(chatId, a)); }}>✕ Drop {name(a)}</button>)}</div>}
        {pop === 'settings' && <div className="q-pop" style={{ left: 14, top: 34, width: 420 }}>
          <div><b>AIs:</b> {run.ctx.ais.map(name).join(', ')}</div>
          <div><b>Between steps:</b> {run.ctx.pauseBetween ? 'wait for you' : run.ctx.countdown ? `${run.ctx.countdown}s countdown with ✋ Hold` : 'straight on'}</div>
          <div><b>Kimi:</b> {run.kimiOn ? 'on for this chat' : 'off'}</div>
          {R.blocks.filter((b) => b.max || b.words || b.drafts).map((b) => <div key={b.id}><b>{b.title}:</b> {[b.max && `round limit ${b.max}`, b.words && `under ${b.words} words`, b.drafts && `drafters ≥${b.drafts.threshold} points, ${b.drafts.min}–${b.drafts.max}`].filter(Boolean).join(' · ')}</div>)}
          <div className="q-dim" style={{ marginTop: 6 }}>Settings are chosen on the start screen; Duplicate to run again with others.</div></div>}
        {pop === 'files' && files && <div className="q-pop" style={{ left: 200, top: 34, width: 640, maxHeight: 460, display: 'grid', gridTemplateColumns: '200px 1fr', gap: 8 }}>
          <div style={{ overflow: 'auto', maxHeight: 430 }}>{files.list.map((f) => <div key={f.path} style={{ cursor: 'pointer', color: f.path === files.name ? 'var(--cy)' : undefined }} onClick={() => void readFile(f.path)}>{f.path}</div>)}</div>
          <pre style={{ whiteSpace: 'pre-wrap', overflow: 'auto', maxHeight: 430, margin: 0 }}>{files.text || 'Pick a file.'}</pre></div>}
      </div>
      <div className="q-body">
        <div className="q-steps"><div className="q-lab">Steps</div>{listed}<div className="q-dim" style={{ fontSize: 11, marginTop: 10 }}>Click a step to see its answers. 📖 Read all = every step side by side.</div></div>
        <div className="q-answers">
          {board ? <div className="q-board" style={{ gridTemplateColumns: `140px repeat(${answered.length}, minmax(240px,1fr))` }} data-guide="board">
              <div />{answered.map((s) => <b key={s.key}>{R.blocks[s.index].title}{s.round > 1 ? ` r${s.round}` : ''}</b>)}
              {[...new Set(answered.flatMap((s) => Object.keys(s.answers)))].map((ai) => [<b key={ai} style={{ color: color(ai) }}>{name(ai)}</b>, ...answered.map((s) => <div key={s.key + ai} className="q-cell">{s.answers[ai] ?? '—'}</div>)])}
            </div>
            : shown ? stepView(shown) : <div className="q-dim">Nothing yet.</div>}
          {(w?.what === 'verdict' || w?.what === 'accept' || done) && !board && <div className="q-card" style={{ marginTop: 12 }} data-guide="sheet">
            <b>Full sheet</b>{run.final && <><div className="q-lab">Treaty</div><pre style={{ whiteSpace: 'pre-wrap' }}>{run.final}</pre></>}
            {!run.final && answered.length > 0 && (() => { const last = answered[answered.length - 1]; return <><div className="q-lab">Side by side · {R.blocks[last.index].title}{last.round > 1 ? ` (round ${last.round})` : ''}</div>
              <div className="q-grid" style={{ gridTemplateColumns: `repeat(${Object.keys(last.answers).length}, minmax(0,1fr))` }}>{Object.entries(last.answers).map(([ai, t]) => <div key={ai} className="q-card q-acard" style={{ ['--c' as string]: color(ai) }}><span className="q-who">{name(ai)}</span><pre>{t}</pre></div>)}</div></>; })()}
            {lessons && <><div className="q-lab">Lessons (local AI)</div><pre style={{ whiteSpace: 'pre-wrap' }}>{lessons}</pre></>}
            {!lessons && <div className="q-dim" style={{ marginTop: 4 }}>Lessons appear here once a local AI has drafted them.</div>}</div>}
        </div>
      </div>
      <div className="q-bottom">{bottom}</div>
    </div>
  );
}
