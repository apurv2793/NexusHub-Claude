import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Recipe } from '../../../../../shared/engine.ts';
import { req } from '@/lib/api';
import type { ProviderCard } from '../../../../../shared/dock.ts';
import { blocksApi, dockApi, errText, type StartBody } from '../../api/blocks';
import type { ChatSummary, Project } from '../../api/workspace';
import type { AI } from './shared';
import { useFrame } from '../../frameCtx';
import '../../mockup-css/chat-redesign.css';

// Chat redesign phase 6 (owner-approved parts 1–5, 5 Dec): one start screen instead of three. Recipe cards (built-in
// row + yours), the question with bring-in chips and the recipe's own fields, the who line (status dots: green free,
// grey off), a quiet line of settings chips (amber when changed, ⚙ all for the rest), then
// 👁 Preview turns (editable), ☆ Save as my recipe, Start ▸. The dock stays folded here.
type Props = { ais: AI[]; chats: ChatSummary[]; project?: Project; initialQ?: string; initialRecipe?: string | null; onStarted: (id: string) => void };
const DEFAULT_WHO: Record<string, string[]> = { single: ['qwen'], duel: ['qwen', 'claude-code'], debate: ['qwen', 'agy'], standoff: ['qwen', 'agy', 'claude-code'], 'ask-all': ['qwen', 'agy', 'claude-code'] };
const ROLES = ['everyone', 'drafters', 'drafter', 'others', 'judge', 'owner'];
type Tw = NonNullable<StartBody['tweaks']>;

export function Start({ ais, chats, project, initialQ, initialRecipe, onStarted }: Props) {
  const nav = useNavigate();
  const [lists, setLists] = useState<{ builtIn: Recipe[]; yours: Recipe[] } | null>(null);
  const [dock, setDock] = useState<ProviderCard[]>([]);
  const [rid, setRid] = useState(initialRecipe || 'debate'); // ?recipe= (Recipes › Run with checks, Test-run)
  const [allYours, setAllYours] = useState(false);
  const [q, setQ] = useState(initialQ ?? '');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, string>>({});
  const [who, setWho] = useState<string[] | null>(null);
  const [kimiOn, setKimiOn] = useState(false);
  const [between, setBetween] = useState<'countdown' | 'wait' | 'straight'>('countdown');
  const [earlier, setEarlier] = useState<'full' | 'summary'>('full');
  const [tweaks, setTweaks] = useState<Tw>({});
  const [km, setKm] = useState({ code: '', map: '' });
  const [pop, setPop] = useState<null | 'all' | 'bring' | 'chat' | 'pfiles' | 'link' | 'km' | `who:${string}` | 'add' | 'preview'>(null);
  const [preview, setPreview] = useState<Array<{ ai: string; input: string }> | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pf, setPf] = useState<{ dir: string; rows: Array<{ name: string; dir?: boolean; path?: string }> } | null>(null);
  const [link, setLink] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);

  useEffect(() => { void blocksApi.recipes().then(setLists, (e) => setErr(errText(e))); const load = () => void dockApi.list().then((r) => setDock(r.providers), () => undefined); load(); const i = setInterval(load, 3000); return () => clearInterval(i); }, []);
  const all = useMemo(() => [...(lists?.builtIn ?? []), ...(lists?.yours ?? [])], [lists]);
  const recipe = all.find((r) => r.id === rid);
  const named = recipe ? [...new Set(recipe.blocks.flatMap((b) => [...(b.who ?? []), ...(b.judge ? [b.judge] : [])]).filter((w) => !ROLES.includes(w)))] : [];
  const kimiOk = (a: string) => a !== 'kimi' || kimiOn;
  const team = (who ?? (named.length ? named : DEFAULT_WHO[rid] ?? ['qwen', 'agy'])).filter(kimiOk);
  const local = ais.filter((a) => a.k === 'local' && !a.dis);
  const nameOf = (k: string) => dock.find((d) => d.id === k)?.name ?? local.find((a) => a.key === k)?.n ?? ais.find((a) => a.key === k)?.n ?? k;
  const colorOf = (k: string) => dock.find((d) => d.id === k)?.color ?? local.find((a) => a.key === k)?.c ?? '#5affc0';
  const status = (k: string) => { if (k.startsWith('local:')) return 'free'; if (k === 'kimi' && !kimiOn) return 'off'; return dock.some((x) => x.id === k) ? 'free' : 'off'; };
  const say = { free: 'gets its own window for this chat', off: 'off' };
  const loops = recipe?.blocks.filter((b) => b.kind === 'check' && b.back) ?? [];
  const tally = recipe?.blocks.find((b) => b.drafts);
  const onlyLocal = !!project?.staysInside;
  const pick = (r: Recipe) => { setRid(r.id); setWho(null); setTweaks({}); setPreview(null); setEdits({}); setFields(Object.fromEntries((r.fields ?? []).map((f) => [f.name, r.id === 'debate' && f.name === 'sides' ? '' : f.value ?? '']))); };
  // Debate: what each side argues is pre-filled from the question and the who line until you type your own.
  const fallback = (n: string) => (rid === 'debate' && n === 'sides' && q.trim() ? `${nameOf(team[0])}: for · ${nameOf(team[1] ?? '')}: against (on "${q.trim().slice(0, 80)}")` : '');
  const fieldsNow = Object.fromEntries((recipe?.fields ?? []).map((f) => [f.name, fields[f.name] || fallback(f.name)]));

  const body = (): StartBody => ({ recipeId: rid, question: q, fields: fieldsNow, files, ais: team, kimiOn, pauseBetween: between === 'wait', countdown: between === 'countdown' ? 10 : 0, earlier, projectId: project?.id ?? null, ...(Object.keys(tweaks).length ? { tweaks } : {}) });
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const start = () => run(async () => { const r = await blocksApi.start({ ...body(), firstInputs: edits }); onStarted(r.chat.id); });
  const showPreview = () => run(async () => { const r = await blocksApi.preview(body()); setPreview(r.turns); setPop('preview'); });
  const save = () => run(async () => {
    if (!recipe) return;
    const n = window.prompt('Name for your recipe', recipe.builtIn ? `My ${recipe.name}` : recipe.name);
    if (!n?.trim()) return;
    const blocks = recipe.blocks.map((b) => ({ ...b, ...(tweaks[b.id]?.max ? { max: tweaks[b.id].max } : {}), ...(tweaks[b.id]?.words ? { words: tweaks[b.id].words! } : {}), ...(tweaks[b.id]?.drafts ? { drafts: tweaks[b.id].drafts } : {}) }));
    const r = await blocksApi.saveRecipe({ ...recipe, id: '', name: n.trim(), builtIn: false, blocks });
    setLists(await blocksApi.recipes());
    setRid(r.recipe.id);
    setErr(`Saved "${r.recipe.name}" (v${r.recipe.version}) under Yours.`);
  });
  const addFiles = async (list: FileList | null) => {
    for (const f of Array.from(list ?? [])) {
      if (f.size > 200_000) { setErr(`${f.name} is over 200 KB; bring in a shorter text.`); continue; }
      setFiles((x) => ({ ...x, [f.name.replace(/[^\w .-]/g, '_').slice(0, 80)]: '' }));
      const t = await f.text();
      setFiles((x) => ({ ...x, [f.name.replace(/[^\w .-]/g, '_').slice(0, 80)]: t }));
    }
  };
  const bringChat = (c: ChatSummary) => run(async () => {
    let text: string;
    if (c.mode === 'blocks') text = (await req<{ text: string }>(`/api/v1/blocks/chats/${c.id}/results`)).text;
    else { const r = await req<{ chat: { title: string; entries: Array<{ q: string; answers: Array<{ label: string; text: string | null }> }> } }>(`/api/v1/workspace/chats/${c.id}`); text = `# Earlier chat: ${r.chat.title}\n\n${r.chat.entries.map((e) => `## ${e.q}\n\n${e.answers.filter((a) => a.text).map((a) => `### ${a.label}\n\n${a.text}`).join('\n\n')}`).join('\n\n')}`; }
    setFiles((x) => ({ ...x, [`chat-${c.title.replace(/[^\w .-]/g, '_').slice(0, 40)}.md`]: text.slice(0, 190_000) }));
    setPop(null);
  });
  const openDir = (dir: string) => run(async () => { const r = await req<{ rows: Array<{ name: string; dir?: boolean; path?: string; kind?: string }> }>(`/api/v1/workspace/projects/${project!.id}/files?dir=${encodeURIComponent(dir)}`); setPf({ dir, rows: r.rows.map((x) => ({ name: x.name, dir: x.dir ?? x.kind === 'dir', path: x.path ?? (dir ? `${dir}/${x.name}` : x.name) })) }); });
  const bringPf = (p: string) => run(async () => { const r = await req<{ text: string }>(`/api/v1/workspace/projects/${project!.id}/files/text?path=${encodeURIComponent(p)}`); setFiles((x) => ({ ...x, [p.split('/').pop()!.replace(/[^\w .-]/g, '_')]: r.text.slice(0, 200_000) })); });
  const tw = (id: string, v: Tw[string]) => setTweaks((t) => ({ ...t, [id]: { ...t[id], ...v } }));
  const chip = (label: string, changed: boolean, onClick: () => void, g?: string) => <button className={`q-chip${changed ? ' q-changed' : ''}`} onClick={onClick} data-guide={g}>{label}</button>;
  const cycle = <T,>(xs: T[], x: T) => xs[(xs.indexOf(x) + 1) % xs.length];
  const yours = lists?.yours ?? [];
  const g = useFrame();

  return (
    <div className="cr q-start" data-guide="start">
      {/* The start screen has no top bar, so its guide buttons sit by the title (walkthrough, 16 Dec). */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <h1 style={{ marginRight: 'auto' }}>What do you want to run?</h1>
        <button className="chip" data-guide="guide" disabled={!g.has} onClick={() => g.open('guide')} style={{ borderColor: 'var(--mg)', color: '#ff9cf7' }}>? Guide</button>
        <button className="chip" data-guide="show-me" disabled={!g.has} onClick={() => g.open('show')} style={{ borderColor: 'var(--mg)', color: '#ff9cf7' }}>✦ Show me</button>
      </div>
      <div className="q-dim">Pick a recipe, ask your question, start. Speakers come from the recipe.{project ? ` · in ${project.name}` : ''}</div>
      <div className="q-lab">Built in</div>
      <div className="q-grid q-recipes">{(lists?.builtIn ?? []).map((r) => <div key={r.id} className={`q-card${r.id === rid ? ' q-sel' : ''}`} onClick={() => pick(r)} data-guide={`recipe-${r.id}`}><b>{r.name}</b><div className="q-dim" style={{ fontSize: 12, marginTop: 3 }}>{r.blurb}</div><div className="q-k" style={{ marginTop: 4 }}>{r.blocks.map((b) => b.title).join(' → ').slice(0, 70)}</div></div>)}</div>
      <div className="q-lab">Yours</div>
      <div className="q-grid q-recipes">{(allYours ? yours : yours.slice(0, 4)).map((r) => <div key={r.id} className={`q-card${r.id === rid ? ' q-sel' : ''}`} onClick={() => pick(r)}><b>{r.name}</b> <span className="q-k">v{r.version}</span><div className="q-k" style={{ marginTop: 4 }}>{r.blocks.map((b) => b.title).join(' → ').slice(0, 80)}</div></div>)}
        {yours.length > 4 && <div className="q-card" onClick={() => setAllYours(!allYours)}><b>{allYours ? 'Fewer ▴' : `All ${yours.length} ▾`}</b></div>}
        <div className="q-card" onClick={() => nav('/chats/builder')} data-guide="new-recipe"><b>+ New recipe</b><div className="q-dim" style={{ fontSize: 12 }}>build one from blocks or words</div></div></div>

      <div className="q-lab">Question</div>
      <div className="q-qbox"><textarea autoFocus placeholder="Should a small team ship every week or every month?" value={q} onChange={(e) => setQ(e.target.value)} data-guide="question" /></div>
      <div className="q-row" style={{ marginTop: 6, position: 'relative' }}>
        {Object.keys(files).map((f) => <span key={f} className="q-chip">📎 {f}{files[f] ? '' : ' …'} <span style={{ cursor: 'pointer' }} onClick={() => setFiles(({ [f]: _x, ...rest }) => rest)}>×</span></span>)}
        <button className="q-chip" onClick={() => fileIn.current?.click()}>+ Files</button>
        <input ref={fileIn} type="file" multiple hidden accept=".md,.txt,.json,.csv,.ts,.tsx,.js,.py,.yaml,.yml,.html,.css,text/*" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <button className="q-chip" onClick={() => setPop(pop === 'chat' ? null : 'chat')}>+ Earlier chat</button>
        {project && <button className="q-chip" onClick={() => { setPop(pop === 'pfiles' ? null : 'pfiles'); void openDir(''); }}>+ Project files</button>}
        <button className="q-chip" onClick={() => setPop(pop === 'link' ? null : 'link')}>+ Link</button>
        {project?.folder && <button className="q-chip" onClick={() => setPop(pop === 'km' ? null : 'km')} data-guide="code-map">+ Code &amp; map</button>}
        {pop === 'km' && project && <div className="q-pop" style={{ top: 30, left: 0, width: 460 }}>
          <div className="q-dim" style={{ fontSize: 11, marginBottom: 6 }}>From {project.name}'s folder: the code that matches your words (CodeGraph) and a plain map of a part (graphify). Lines that look like keys are left out.</div>
          <input autoFocus style={{ width: '100%', marginBottom: 4 }} placeholder="Code about… e.g. dock queue deliver" value={km.code} onChange={(e) => setKm((x) => ({ ...x, code: e.target.value }))} />
          <input style={{ width: '100%' }} placeholder="Map of… e.g. enqueue() or deliver()" value={km.map} onChange={(e) => setKm((x) => ({ ...x, map: e.target.value }))} />
          <button style={{ marginTop: 6 }} disabled={busy || (!km.code.trim() && !km.map.trim())} onClick={() => void run(async () => { const r = await req<{ files: Record<string, string> }>('/api/v1/blocks/knowledge', { method: 'POST', body: JSON.stringify({ projectId: project.id, ...(km.code.trim() ? { code: km.code.trim() } : {}), ...(km.map.trim() ? { map: km.map.trim() } : {}) }) }); setFiles((x) => ({ ...x, ...r.files })); setKm({ code: '', map: '' }); setPop(null); })}>{busy ? 'Reading…' : 'Bring in'}</button></div>}
        {pop === 'chat' && <div className="q-menu" style={{ top: 30, left: 0, maxHeight: 300, overflow: 'auto' }}>{chats.slice(0, 40).map((c) => <button key={c.id} onClick={() => void bringChat(c)}>{c.title}</button>)}{!chats.length && <div className="q-dim" style={{ padding: 6 }}>No chats yet.</div>}</div>}
        {pop === 'pfiles' && pf && <div className="q-menu" style={{ top: 30, left: 0, maxHeight: 320, overflow: 'auto', minWidth: 320 }}>
          <div className="q-dim" style={{ padding: 4 }}>{project?.folder}/{pf.dir}</div>{pf.dir && <button onClick={() => void openDir(pf.dir.split('/').slice(0, -1).join('/'))}>.. up</button>}
          {pf.rows.map((r) => <button key={r.path} onClick={() => void (r.dir ? openDir(r.path!) : bringPf(r.path!))}>{r.dir ? '📁' : '📄'} {r.name}</button>)}</div>}
        {pop === 'link' && <div className="q-pop" style={{ top: 30, left: 0, width: 420 }}><input autoFocus style={{ width: '100%' }} placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          <div className="q-dim" style={{ fontSize: 11, margin: '4px 0' }}>NexusHub does not open the link; the AIs get the address and decide whether to read it.</div>
          <button disabled={!/^https?:\/\/\S+$/.test(link)} onClick={() => { setFiles((x) => ({ ...x, 'links.md': `${x['links.md'] ?? '# Links\n'}\n- ${link}` })); setLink(''); setPop(null); }}>Add link</button></div>}
      </div>
      {(recipe?.fields ?? []).map((f) => <div key={f.name} className="q-row" style={{ marginTop: 6 }}><span className="q-dim" style={{ width: 160 }}>{f.label}</span><input style={{ flex: 1 }} value={fields[f.name] || fallback(f.name)} onChange={(e) => setFields((x) => ({ ...x, [f.name]: e.target.value }))} /></div>)}

      <div className="q-lab">Who</div>
      <div className="q-row" style={{ position: 'relative' }} data-guide="who">
        {team.map((k, i) => <span key={k} style={{ position: 'relative' }}><button className="q-chip" style={{ borderColor: colorOf(k) }} onClick={() => setPop(pop === `who:${k}` ? null : `who:${k}`)} title={say[status(k) as 'free']}>
          <span className={`q-dot q-${status(k)}`} />{nameOf(k)}{rid === 'debate' ? <span className="q-dim"> · side {i + 1}</span> : ''}</button>
          {pop === `who:${k}` && <div className="q-menu" style={{ top: 28, left: 0 }}>
            <div className="q-dim" style={{ padding: 4, fontSize: 11 }}>{k.startsWith('local:') ? 'runs on its machine' : say[status(k) as 'free']}</div>
            {[...dock.filter((d) => !team.includes(d.id) && kimiOk(d.id) && !onlyLocal).map((d) => ({ k: d.id, n: d.name })), ...local.filter((a) => !team.includes(a.key)).map((a) => ({ k: a.key, n: `${a.n} (local)` }))].map((o) => <button key={o.k} onClick={() => { setWho(team.map((x) => (x === k ? o.k : x))); setPop(null); }}>⇄ Swap for {o.n}</button>)}
            {i > 0 && <button onClick={() => { const t = [...team]; [t[i - 1], t[i]] = [t[i], t[i - 1]]; setWho(t); setPop(null); }}>◀ Move {rid === 'debate' ? 'side' : 'earlier'}</button>}
            {i < team.length - 1 && <button onClick={() => { const t = [...team]; [t[i + 1], t[i]] = [t[i], t[i + 1]]; setWho(t); setPop(null); }}>Move {rid === 'debate' ? 'side' : 'later'} ▶</button>}
            <button className="q-bad" disabled={team.length < 2} onClick={() => { setWho(team.filter((x) => x !== k)); setPop(null); }}>Remove</button>
          </div>}</span>)}
        <span style={{ position: 'relative' }}><button className="q-chip" onClick={() => setPop(pop === 'add' ? null : 'add')}>+ add</button>
          {pop === 'add' && <div className="q-menu" style={{ top: 28, left: 0 }}>{[...dock.filter((d) => !team.includes(d.id) && kimiOk(d.id) && !onlyLocal).map((d) => ({ k: d.id, n: d.name, s: status(d.id) })), ...local.filter((a) => !team.includes(a.key)).map((a) => ({ k: a.key, n: `${a.n} (local)${a.away ? ` · ${a.away}` : ''}`, s: a.away ? 'busy' : 'free' }))].map((o) => <button key={o.k} onClick={() => { setWho([...team, o.k]); setPop(null); }}><span className={`q-dot q-${o.s}`} /> {o.n}</button>)}</div>}</span>
        <button className={`q-chip${kimiOn ? ' q-changed' : ''}`} onClick={() => setKimiOn(!kimiOn)} data-guide="kimi">{kimiOn ? 'Kimi: on for this chat' : 'Kimi: off · switch on for this chat'}</button>
        {onlyLocal && <span className="q-dim">This project keeps its work on this Mac: local AIs only.</span>}
      </div>

      <div className="q-lab">Settings</div>
      <div className="q-row" data-guide="settings">
        {chip(`Between steps: ${between === 'countdown' ? '10 s countdown, ✋ Hold' : between === 'wait' ? 'wait for me' : 'straight on'}`, between !== 'countdown', () => setBetween(cycle(['countdown', 'wait', 'straight'], between)))}
        {chip(`Earlier answers: ${earlier === 'full' ? 'full text' : 'summaries'}`, earlier !== 'full', () => setEarlier(earlier === 'full' ? 'summary' : 'full'))}
        {loops.map((b) => chip(`${b.title} round cap: ${tweaks[b.id]?.max ?? b.max}`, tweaks[b.id]?.max !== undefined && tweaks[b.id]?.max !== b.max, () => tw(b.id, { max: ((tweaks[b.id]?.max ?? b.max ?? 5) % 8) + 1 })))}
        <span style={{ position: 'relative' }}><button className="q-chip" onClick={() => setPop(pop === 'all' ? null : 'all')}>⚙ all</button>
          {pop === 'all' && recipe && <div className="q-pop" style={{ bottom: 30, left: 0, width: 520, maxHeight: '60vh', overflow: 'auto' }}>
            {recipe.blocks.map((b) => <div key={b.id} className="q-row" style={{ marginBottom: 6 }}><b style={{ width: 130 }}>{b.title}</b>
              {(b.kind === 'ask' || b.kind === 'askMany' || b.kind === 'round') && <label>words ≤ <input type="number" min={20} max={5000} style={{ width: 80 }} value={tweaks[b.id]?.words ?? b.words ?? ''} placeholder="no limit" onChange={(e) => tw(b.id, { words: e.target.value ? Number(e.target.value) : null })} /></label>}
              {b.kind === 'check' && b.back && <label>round cap <input type="number" min={1} max={20} style={{ width: 60 }} value={tweaks[b.id]?.max ?? b.max} onChange={(e) => tw(b.id, { max: Number(e.target.value) })} /></label>}
              {b.drafts && ['threshold', 'min', 'max'].map((k) => <label key={k}>{k} <input type="number" min={0} max={10} style={{ width: 50 }} value={(tweaks[b.id]?.drafts ?? b.drafts!)[k as 'min']} onChange={(e) => tw(b.id, { drafts: { ...(tweaks[b.id]?.drafts ?? b.drafts!), [k]: Number(e.target.value) } })} /></label>)}
            </div>)}
            {tally && <div className="q-dim" style={{ fontSize: 11 }}>Drafters: every AI with at least "threshold" accepted points drafts, never fewer than min, never more than max.</div>}
            <button onClick={() => setTweaks({})}>Back to the recipe's own values</button></div>}</span>
      </div>

      <div className="q-row" style={{ marginTop: 16, position: 'relative' }}>
        <button disabled={!q.trim() || busy} onClick={() => void showPreview()} data-guide="preview">👁 Preview turns</button>
        <button disabled={!recipe || busy} onClick={() => void save()}>☆ Save as my recipe</button>
        <span style={{ flex: 1 }} />
        {err && <span className={err.startsWith('Saved') ? 'q-ok' : 'q-err'}>{err}</span>}
        <button className="q-go" disabled={!q.trim() || !team.length || busy} onClick={() => void start()} data-guide="start-btn">{busy ? 'Starting…' : 'Start ▸'}</button>
        {pop === 'preview' && preview && <div className="q-pop" style={{ bottom: 40, left: 0, width: 'min(1100px, 92vw)', maxHeight: '70vh', overflow: 'auto' }}>
          <div className="q-row"><b>What each AI gets first</b><span className="q-dim">Edit any of them; your words go to that AI instead.</span><span style={{ flex: 1 }} /><button onClick={() => setPop(null)}>Close</button></div>
          {preview.length === 0 && <div className="q-dim">This recipe starts with a step for you (no AI turn first).</div>}
          <div className="q-grid" style={{ gridTemplateColumns: `repeat(${Math.min(preview.length, 3) || 1}, minmax(0,1fr))`, marginTop: 8 }}>
            {preview.map((t) => <div key={t.ai} className="q-card q-acard" style={{ ['--c' as string]: colorOf(t.ai) }}><span className="q-who">{nameOf(t.ai)}</span>{edits[t.ai] !== undefined && <span className="q-badge q-am" style={{ marginLeft: 6 }}>edited</span>}
              <textarea style={{ minHeight: 240, marginTop: 6, fontSize: 12 }} value={edits[t.ai] ?? t.input} onChange={(e) => setEdits((x) => ({ ...x, [t.ai]: e.target.value }))} /></div>)}
          </div></div>}
      </div>
    </div>
  );
}
