import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { checkRecipe, type Block, type BlockKind, type Recipe } from '../../../../../shared/engine.ts';
import { dryRun, extrasWords, KINDS, readBack, ROLE_WORDS, SEES_WORDS, seesWords, whoWords } from '../../../../../shared/recipeWords.ts';
import type { ProviderCard } from '../../../../../shared/dock.ts';
import { blocksApi, dockApi, errText } from '../../api/blocks';
import type { AI } from './shared';
import '../../mockup-css/chat-redesign.css';

// Chat redesign phase 8 (owner-approved parts 16–19, 5 Dec): the recipe builder. Start from blank, a built-in, one of
// yours, or your own words; ⊕ adds a step between steps, ⋮⋮ drags one; each step reads as one sentence whose parts you
// click to change (More ▾ for the extras). The recipe helper (a local model) changes the steps from your words — you
// Keep or Undo each change — and the read-back is always written from the steps themselves. ⟲ Test run first, then
// Save as a new version; old versions stay, chats keep the version they ran, roll back any time.
const blank = (): Recipe => ({ id: '', name: 'New recipe', version: 0, blocks: [] });
const nextId = (r: Recipe, base: string) => { let i = 1, id = base; while (r.blocks.some((b) => b.id === id)) id = `${base}-${++i}`; return id; };
const ENDINGS = [['', 'no required ending'], ['ready', 'READY / NOT YET'], ['vote', 'VOTE line'], ['sign', 'SIGN line'], ['yesno', 'YES or NO']];
type Change = { said: string; by: string; before: Recipe; lines: string[] };

export function Builder({ ais, initial }: { ais: AI[]; initial?: string | null }) {
  const nav = useNavigate();
  const [lists, setLists] = useState<{ builtIn: Recipe[]; yours: Recipe[] } | null>(null);
  const [dock, setDock] = useState<ProviderCard[]>([]);
  const [r, setR] = useState<Recipe>(blank());
  const [open, setOpen] = useState<string | null>(null); // `${blockId}:${part}`
  const [addAt, setAddAt] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [chat, setChat] = useState<Array<{ who: 'you' | 'helper'; text: string }>>([]);
  const [msg, setMsg] = useState('');
  const [change, setChange] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ key: string; ok: boolean; trail: string[]; problems: string[] } | null>(null);
  const [versions, setVersions] = useState<Recipe[] | null>(null);
  const [note, setNote] = useState('');
  const [local, setLocal] = useState('');

  useEffect(() => {
    void blocksApi.recipes().then((l) => {
      setLists(l);
      const from = initial ? [...l.builtIn, ...l.yours].find((x) => x.id === initial) : undefined;
      if (from) setR(from.builtIn ? { ...from, id: '', name: `My ${from.name}`, builtIn: false } : from);
    }, (e) => setNote(errText(e)));
    void dockApi.list().then((d) => setDock(d.providers), () => undefined);
  }, [initial]);
  const names = useMemo(() => ({ ...Object.fromEntries(dock.map((d) => [d.id, d.name])), ...Object.fromEntries(ais.filter((a) => a.k === 'local').map((a) => [a.key, a.n])) }), [dock, ais]);
  const key = JSON.stringify(r.blocks) + JSON.stringify(r.fields ?? []);
  const tested = test?.key === key && test.ok;
  const invalid = r.blocks.length ? checkRecipe(r) : 'Add at least one step.';
  const setBlock = (i: number, v: Partial<Block>) => setR((x) => ({ ...x, blocks: x.blocks.map((b, k) => (k === i ? clean({ ...b, ...v }) : b)) }));
  const clean = (b: Block): Block => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as Block;
  const add = (i: number, kind: BlockKind) => {
    const k = KINDS.find((x) => x.kind === kind)!, id = nextId(r, kind === 'askMany' ? 'many' : kind);
    const prevId = r.blocks[i - 1]?.id;
    const b: Block = kind === 'check' ? { id, kind, title: 'Check', rule: 'owner', ...(prevId ? { back: r.blocks[Math.max(0, i - 1)].id, max: 3 } : {}) } : kind === 'verdict' ? { id, kind, title: 'Verdict', by: 'owner' } : kind === 'tally' ? { id, kind, title: 'Tally', of: prevId } : { id, kind, title: k.name, ...(i > 0 && kind !== 'pause' ? { sees: ['last'] } : {}) };
    setR((x) => ({ ...x, blocks: [...x.blocks.slice(0, i), clean(b), ...x.blocks.slice(i)] }));
    setAddAt(null);
  };
  const move = (from: number, to: number) => setR((x) => { const bs = [...x.blocks]; const [b] = bs.splice(from, 1); bs.splice(to, 0, b); return { ...x, blocks: bs }; });
  const remove = (i: number) => setR((x) => ({ ...x, blocks: x.blocks.filter((_, k) => k !== i).map((b) => (b.back === x.blocks[i].id ? clean({ ...b, back: undefined, max: undefined }) : b)) }));
  const toggle = (xs: string[] | undefined, v: string) => ((xs ?? []).includes(v) ? (xs ?? []).filter((x) => x !== v) : [...(xs ?? []), v]);
  const run = async (f: () => Promise<void>) => { setBusy(true); setNote(''); try { await f(); } catch (e) { setNote(errText(e)); } finally { setBusy(false); } };

  // ---- the helper ----
  const ask = () => run(async () => {
    const said = msg.trim();
    if (!said) return;
    setChat((c) => [...c, { who: 'you', text: said }]);
    setMsg('');
    const before = r, out = await blocksApi.helper(r, said);
    const lines = diff(before, out.recipe);
    setR({ ...out.recipe, id: before.id, version: before.version, name: out.recipe.name || before.name });
    setChange({ said: out.said, by: out.by, before, lines });
    setChat((c) => [...c, { who: 'helper', text: `${out.said}${lines.length ? '' : ' (nothing changed)'}` }]);
  });
  const save = () => run(async () => {
    const out = await blocksApi.saveRecipe({ ...r, builtIn: false, id: r.id || '' });
    setR(out.recipe);
    setLists(await blocksApi.recipes());
    setNote(`Saved "${out.recipe.name}" as version ${out.recipe.version}. Chats that ran an older version keep it.`);
    setVersions(null);
  });
  const showVersions = () => run(async () => { setVersions(r.id ? (await blocksApi.versions(r.id)).versions : []); });
  const rollBack = (v: Recipe) => run(async () => { const out = await blocksApi.saveRecipe(v); setR(out.recipe); setVersions((await blocksApi.versions(out.recipe.id)).versions); setNote(`Rolled back: version ${v.version} is now version ${out.recipe.version}.`); });
  const testLocal = () => run(async () => {
    if (!local) { setNote('Pick a local AI for the test run first.'); return; }
    const sub = (w: string) => (dock.some((d) => d.id === w) || w.startsWith('local:') ? local : w);
    const tr: Recipe = { ...r, id: r.id || 'test', name: `${r.name} (test run)`, blocks: r.blocks.map((b) => clean({ ...b, who: b.who?.map(sub), judge: b.judge ? sub(b.judge) : undefined })) };
    const c = await blocksApi.start({ recipe: tr, question: 'Test run: check that every step hands on what the next one needs.', ais: [local], title: `Test run: ${r.name}` });
    nav(`/chats/c/${c.chat.id}`);
  });

  // ---- one step card ----
  const AIS = [...dock.map((d) => ({ k: d.id, n: d.name })), ...ais.filter((a) => a.k === 'local' && !a.dis).map((a) => ({ k: a.key, n: `${a.n} (local)` }))];
  const part = (b: Block, p: string, text: string) => <button className="q-chip" style={{ display: 'inline', padding: '0 4px', borderStyle: 'dashed' }} onClick={() => setOpen(open === `${b.id}:${p}` ? null : `${b.id}:${p}`)}><b>{text}</b></button>;
  const card = (b: Block, i: number) => {
    const isOpen = (p: string) => open === `${b.id}:${p}`, x = extrasWords(b);
    const who = <>{part(b, 'who', whoWords(b, names))}</>, sees = <>{part(b, 'sees', seesWords(b, r))}</>, task = part(b, 'task', b.task?.trim() ? `"${b.task.trim().slice(0, 90)}${b.task.length > 90 ? '…' : ''}"` : 'say what to do');
    const sentence = b.kind === 'ask' ? <>{who}, seeing {sees}, will {task}</> : b.kind === 'askMany' ? <>{who} each, seeing {sees}, will {task}</> : b.kind === 'round' ? <>{who} reply to each other, seeing {sees}: {task}</>
      : b.kind === 'check' ? <>{part(b, 'rule', b.rule === 'owner' ? 'You decide' : b.rule === 'ai' ? `${names[b.judge ?? ''] ?? 'An AI'} decides` : b.rule === 'sign' ? 'Everyone signs' : 'Everyone ends READY')}: {task}{b.back ? <> · if not, back to {part(b, 'loop', `"${r.blocks.find((y) => y.id === b.back)?.title}" (max ${b.max ?? 5})`)}</> : <> · {part(b, 'loop', 'no going back')}</>}</>
      : b.kind === 'pause' ? <>Pause for your note: {task}</> : b.kind === 'tally' ? <>Count the points accepted by the others{part(b, 'drafts', b.drafts ? ` · ${b.drafts.threshold}+ points draft (${b.drafts.min}–${b.drafts.max})` : ' · no drafts')}</>
      : <>{part(b, 'by', b.by === 'vote' ? 'Everyone votes' : b.by === 'judge' ? `${names[b.judge ?? ''] ?? 'A judge'} judges` : b.by === 'accept' ? 'You accept or edit' : 'You pick')}{b.by !== 'accept' && b.by !== 'vote' ? <> the best answer</> : ''}</>;
    return (
      <div key={b.id} className="q-card" draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null && drag !== i) move(drag, i); setDrag(null); }} style={{ opacity: drag === i ? 0.5 : 1 }} data-guide={`b-${b.id}`}>
        <div className="q-row"><span title="Drag to move" style={{ cursor: 'grab' }}>⋮⋮</span><button title="Move up" aria-label="Move up" disabled={i === 0} style={{ padding: '0 5px' }} onClick={() => move(i, i - 1)}>↑</button><button title="Move down" aria-label="Move down" disabled={i === r.blocks.length - 1} style={{ padding: '0 5px' }} onClick={() => move(i, i + 1)}>↓</button><span className="q-k">{i + 1}</span>
          <input style={{ width: 160 }} value={b.title} onChange={(e) => setBlock(i, { title: e.target.value.slice(0, 60) })} />
          <select value={b.kind} onChange={(e) => setBlock(i, { kind: e.target.value as BlockKind })}>{KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.name}</option>)}</select>
          <span style={{ flex: 1 }} /><button onClick={() => setOpen(isOpen('more') ? null : `${b.id}:more`)}>More ▾</button><button className="q-bad" title="Remove this step" onClick={() => remove(i)}>🗑</button></div>
        <div style={{ marginTop: 6, lineHeight: 1.9 }}>{sentence}{x.length ? <span className="q-dim"> ({x.join(', ')})</span> : null}</div>
        {isOpen('who') && <div className="q-row" style={{ marginTop: 4 }}>{[...AIS, ...Object.keys(ROLE_WORDS).filter((w) => w !== 'owner').map((w) => ({ k: w, n: ROLE_WORDS[w] }))].map((o) => <button key={o.k} className={(b.who ?? []).includes(o.k) ? 'q-on' : ''} onClick={() => setBlock(i, { who: b.kind === 'ask' ? [o.k] : toggle(b.who, o.k) })}>{o.n}</button>)}</div>}
        {isOpen('sees') && <div className="q-row" style={{ marginTop: 4 }}>{Object.keys(SEES_WORDS).map((s) => <button key={s} className={(b.sees ?? ['question']).includes(s as never) ? 'q-on' : ''} onClick={() => setBlock(i, { sees: toggle(b.sees ?? ['question'], s) as Block['sees'] })}>{SEES_WORDS[s]}</button>)}
          <input placeholder="+ a file by name, e.g. spec.md" onKeyDown={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (e.key === 'Enter' && /^[\w .-]{1,80}$/.test(v)) { setBlock(i, { sees: [...(b.sees ?? ['question']), `file:${v}`] as Block['sees'] }); (e.target as HTMLInputElement).value = ''; } }} /></div>}
        {isOpen('task') && <textarea autoFocus style={{ marginTop: 4, minHeight: 70 }} value={b.task ?? ''} placeholder="What this step does, in plain words" onChange={(e) => setBlock(i, { task: e.target.value.slice(0, 4000) })} />}
        {isOpen('rule') && <div className="q-row" style={{ marginTop: 4 }}><select value={b.rule ?? 'ready'} onChange={(e) => setBlock(i, { rule: e.target.value as Block['rule'] })}><option value="ready">every AI ends READY</option><option value="owner">you decide</option><option value="ai">one AI decides</option><option value="sign">everyone signs</option></select>
          {b.rule === 'ai' && <select value={b.judge ?? ''} onChange={(e) => setBlock(i, { judge: e.target.value })}><option value="">judge…</option>{AIS.map((o) => <option key={o.k} value={o.k}>{o.n}</option>)}</select>}
          {(b.rule ?? 'ready') === 'ready' && <select value={b.of ?? ''} onChange={(e) => setBlock(i, { of: e.target.value || undefined })}><option value="">checks the step before</option>{r.blocks.slice(0, i).map((y) => <option key={y.id} value={y.id}>checks "{y.title}"</option>)}</select>}</div>}
        {isOpen('loop') && <div className="q-row" style={{ marginTop: 4 }}><span>if not, back to</span><select value={b.back ?? ''} onChange={(e) => setBlock(i, { back: e.target.value || undefined, max: e.target.value ? b.max ?? 3 : undefined })}><option value="">— go on anyway</option>{r.blocks.slice(0, i).map((y) => <option key={y.id} value={y.id}>{y.title}</option>)}</select>
          {b.back && <label>at most <input type="number" min={1} max={20} style={{ width: 60 }} value={b.max ?? 3} onChange={(e) => setBlock(i, { max: Number(e.target.value) })} /> rounds</label>}</div>}
        {isOpen('by') && <div className="q-row" style={{ marginTop: 4 }}><select value={b.by ?? 'owner'} onChange={(e) => setBlock(i, { by: e.target.value as Block['by'] })}><option value="owner">you pick</option><option value="judge">a judge AI</option><option value="vote">everyone votes</option><option value="accept">you accept or edit</option></select>
          {b.by === 'judge' && <select value={b.judge ?? ''} onChange={(e) => setBlock(i, { judge: e.target.value })}><option value="">judge…</option>{AIS.map((o) => <option key={o.k} value={o.k}>{o.n}</option>)}</select>}</div>}
        {isOpen('drafts') && <div className="q-row" style={{ marginTop: 4 }}>{(['threshold', 'min', 'max'] as const).map((k) => <label key={k}>{k} <input type="number" min={0} max={10} style={{ width: 50 }} value={(b.drafts ?? { threshold: 3, min: 2, max: 3 })[k]} onChange={(e) => setBlock(i, { drafts: { ...(b.drafts ?? { threshold: 3, min: 2, max: 3 }), [k]: Number(e.target.value) } })} /></label>)}
          {b.drafts && <button onClick={() => setBlock(i, { drafts: undefined })}>no drafts</button>}</div>}
        {isOpen('more') && <div style={{ marginTop: 6, display: 'grid', gap: 4 }}>
          <label className="q-row">Word limit <input type="number" min={20} max={5000} style={{ width: 90 }} value={b.words ?? ''} placeholder="none" onChange={(e) => setBlock(i, { words: e.target.value ? Number(e.target.value) : undefined })} /></label>
          <label className="q-row">Required ending <select value={ENDINGS.some(([v]) => v === (b.ending ?? '')) ? b.ending ?? '' : 'custom'} onChange={(e) => setBlock(i, { ending: e.target.value === 'custom' ? 'DONE' : e.target.value || undefined })}>{ENDINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="custom">your own words…</option></select>
            {b.ending && !ENDINGS.some(([v]) => v === b.ending) && <input value={b.ending} onChange={(e) => setBlock(i, { ending: e.target.value.slice(0, 80) })} />}</label>
          <label className="q-row">Ask me before start <input placeholder='e.g. "Which repo?"' onKeyDown={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (e.key === 'Enter' && v) { setR((x) => ({ ...x, fields: [...(x.fields ?? []), { name: v.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'field', label: v.slice(0, 80) }] })); (e.target as HTMLInputElement).value = ''; } }} /></label>
          <label className="q-row"><input type="checkbox" checked={b.when === 'objections'} onChange={(e) => setBlock(i, { when: e.target.checked ? 'objections' : undefined })} /> only when there are objections</label>
          {b.kind !== 'check' && <div className="q-dim">Repeat: add a Check after it that goes back here (with a round limit).</div>}
        </div>}
      </div>
    );
  };
  const plus = (i: number) => <div style={{ position: 'relative', textAlign: 'center', margin: '4px 0' }}><button onClick={() => setAddAt(addAt === i ? null : i)} title="Add a step here">⊕</button>
    {addAt === i && <div className="q-menu" style={{ left: '50%', transform: 'translateX(-50%)', top: 28, width: 380 }}>{KINDS.map((k) => <button key={k.kind} onClick={() => add(i, k.kind)}><b>{k.name}</b> <span className="q-dim">— {k.means}</span></button>)}</div>}</div>;

  return (
    <div className="cr q-start" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 360px', gap: 16 }} data-guide="builder">
      <div>
        <h1>Build a recipe</h1>
        <div className="q-row" style={{ marginBottom: 8 }}><span className="q-dim">Start from:</span>
          <button onClick={() => { setR(blank()); setTest(null); setChange(null); }}>Blank</button>
          <select value="" onChange={(e) => { const f = lists?.builtIn.find((x) => x.id === e.target.value); if (f) setR({ ...f, id: '', name: `My ${f.name}`, builtIn: false }); }}><option value="">a built-in…</option>{lists?.builtIn.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <select value="" onChange={(e) => { const f = lists?.yours.find((x) => x.id === e.target.value); if (f) setR(f); }}><option value="">one of yours…</option>{lists?.yours.map((x) => <option key={x.id} value={x.id}>{x.name} v{x.version}</option>)}</select>
          <button onClick={() => document.getElementById('helper-box')?.focus()}>✎ Describe in words</button></div>
        <div className="q-row"><input style={{ fontSize: 16, width: 360 }} value={r.name} onChange={(e) => setR((x) => ({ ...x, name: e.target.value.slice(0, 80) }))} />{r.id && <span className="q-dim">{r.id} · v{r.version}</span>}
          {(r.fields ?? []).map((f) => <span key={f.name} className="q-chip">asks: {f.label} <span style={{ cursor: 'pointer' }} onClick={() => setR((x) => ({ ...x, fields: (x.fields ?? []).filter((y) => y.name !== f.name) }))}>×</span></span>)}</div>
        <div style={{ marginTop: 10 }}>{plus(0)}{r.blocks.map((b, i) => <div key={b.id}>{card(b, i)}{plus(i + 1)}</div>)}</div>
        {!r.blocks.length && <div className="q-dim">No steps yet: press ⊕, start from a recipe, or describe it in words on the right.</div>}
        <div className="q-row" style={{ marginTop: 14, position: 'relative' }}>
          <button className="q-pri" disabled={!!invalid || busy} onClick={() => setTest({ key, ...dryRun(r) })}>⟲ Test run</button>
          <select value={local} onChange={(e) => setLocal(e.target.value)}><option value="">test with a local AI…</option>{ais.filter((a) => a.k === 'local' && !a.dis).map((a) => <option key={a.key} value={a.key}>{a.n}</option>)}</select>
          <button disabled={!!invalid || !local || busy} onClick={() => void testLocal()}>Run it ▸</button>
          <span style={{ flex: 1 }} />
          <button disabled={busy} onClick={() => void showVersions()}>Versions ▾</button>
          <button className="q-go" disabled={!!invalid || !tested || busy} title={tested ? '' : 'Run ⟲ Test run first (it must pass for these steps)'} onClick={() => void save()}>Save as new version</button>
          {versions && <div className="q-menu" style={{ bottom: 34, right: 0 }}>{versions.length ? [...versions].reverse().map((v) => <button key={v.version} onClick={() => void rollBack(v)}>v{v.version} · {v.blocks.length} steps{v.version === r.version ? ' (this one)' : ' — roll back to this'}</button>) : <div className="q-dim" style={{ padding: 6 }}>Not saved yet: no versions.</div>}</div>}
        </div>
        {invalid && r.blocks.length > 0 && <div className="q-err">{invalid}</div>}
        {note && <div className={/^(Saved|Rolled)/.test(note) ? 'q-ok' : 'q-err'} style={{ marginTop: 6 }}>{note}</div>}
        {test && <div className="q-card" style={{ marginTop: 10 }} data-guide="test-run">
          <b className={test.ok && test.key === key ? 'q-ok' : 'q-am'}>{test.key !== key ? 'The steps changed since the test run: run it again.' : test.ok ? '✓ Test run passed: every step got what it needs and every loop can end.' : '✗ The test run found problems:'}</b>
          {test.problems.map((p) => <div key={p} className="q-bad">• {p}</div>)}
          <div className="q-dim" style={{ fontSize: 11, marginTop: 4 }}>Trail: {test.trail.slice(0, 40).join(' → ')}{test.trail.length > 40 ? ' …' : ''}</div></div>}
      </div>
      <div style={{ display: 'grid', gridTemplateRows: 'auto auto minmax(0,1fr)', gap: 10, alignContent: 'start' }}>
        <div className="q-card" data-guide="helper"><b>Recipe helper</b> <span className="q-dim">(a local AI · changes the steps; you Keep or Undo)</span>
          <div style={{ maxHeight: 220, overflow: 'auto', margin: '6px 0' }}>{chat.map((c, k) => <div key={k} style={{ margin: '4px 0' }}><b className={c.who === 'you' ? '' : 'q-ok'}>{c.who === 'you' ? 'You' : 'Helper'}:</b> {c.text}</div>)}{!chat.length && <div className="q-dim">e.g. "Qwen writes the fix, Antigravity reviews it, then I decide; if I say no, back to the fix, at most 3 times."</div>}</div>
          <textarea id="helper-box" style={{ minHeight: 60 }} value={msg} placeholder="Describe the recipe or a change…" onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void ask(); }} />
          <div className="q-row" style={{ marginTop: 4 }}><button className="q-pri" disabled={busy || !msg.trim()} onClick={() => void ask()}>{busy ? 'Thinking…' : 'Send ⌘↵'}</button></div></div>
        {change && <div className="q-card" style={{ borderColor: 'var(--am)' }} data-guide="what-changed"><b className="q-am">What changed</b> <span className="q-dim">· {change.by}</span>
          {change.lines.length ? change.lines.map((l) => <div key={l}>• {l}</div>) : <div className="q-dim">Nothing.</div>}
          <div className="q-row" style={{ marginTop: 6 }}><button className="q-go" onClick={() => setChange(null)}>✓ Keep</button><button onClick={() => { setR(change.before); setChange(null); }}>↶ Undo</button></div></div>}
        <div className="q-card" data-guide="read-back"><b>In plain words</b> <span className="q-dim">(written from the steps)</span><pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: '6px 0 0' }}>{r.blocks.length ? readBack(r, names) : '—'}</pre></div>
      </div>
    </div>
  );
}

/** "What changed" between two versions of the steps, in plain words. */
function diff(a: Recipe, b: Recipe): string[] {
  const out: string[] = [];
  if (a.name !== b.name && b.name) out.push(`name → "${b.name}"`);
  for (const x of b.blocks) { const y = a.blocks.find((z) => z.id === x.id); if (!y) out.push(`added "${x.title}"`); else if (JSON.stringify(y) !== JSON.stringify(x)) out.push(`changed "${x.title}"`); }
  for (const y of a.blocks) if (!b.blocks.some((x) => x.id === y.id)) out.push(`removed "${y.title}"`);
  if (a.blocks.map((x) => x.id).filter((id) => b.blocks.some((y) => y.id === id)).join() !== b.blocks.map((x) => x.id).filter((id) => a.blocks.some((y) => y.id === id)).join()) out.push('moved steps around');
  return out;
}
