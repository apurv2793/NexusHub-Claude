import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Recipe } from '../../../../../shared/engine.ts';
import { req } from '@/lib/api';
import { blocksApi, dockApi, errText, type DockRow, type StartBody } from '../../api/blocks';
import type { ChatSummary, Project } from '../../api/workspace';
import type { AI } from './shared';
import '../../mockup-css/chat-redesign.css';

// Chat redesign phase 6 (owner-approved parts 1–5, 5 Dec): one start screen instead of three. Recipe cards (built-in
// row + yours), the question with bring-in chips and the recipe's own fields, the who line (status dots: green free,
// amber busy elsewhere, grey off), a quiet line of settings chips (amber when changed, ⚙ all for the rest), then
// 👁 Preview turns (editable), ☆ Save as my recipe, Start ▸. The dock stays folded here.
type Props = { ais: AI[]; chats: ChatSummary[]; project?: Project; initialQ?: string; onStarted: (id: string) => void };
const DEFAULT_WHO: Record<string, string[]> = { single: ['qwen'], duel: ['qwen', 'claude-code'], debate: ['qwen', 'agy'], standoff: ['qwen', 'agy', 'claude-code'], 'ask-all': ['qwen', 'agy', 'claude-code'] };
const ROLES = ['everyone', 'drafters', 'drafter', 'others', 'judge', 'owner'];
type Tw = NonNullable<StartBody['tweaks']>;

export function Start({ ais, chats, project, initialQ, onStarted }: Props) {
  const nav = useNavigate();
  const [lists, setLists] = useState<{ builtIn: Recipe[]; yours: Recipe[] } | null>(null);
  const [dock, setDock] = useState<DockRow[]>([]);
  const [rid, setRid] = useState('debate');
  const [allYours, setAllYours] = useState(false);
  const [q, setQ] = useState(initialQ ?? '');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, string>>({});
  const [who, setWho] = useState<string[] | null>(null);
  const [kimiOn, setKimiOn] = useState(false);
  const [between, setBetween] = useState<'countdown' | 'wait' | 'straight'>('countdown');
  const [memory, setMemory] = useState<'card' | 'note' | 'resume' | 'both'>('card');
  const [earlier, setEarlier] = useState<'full' | 'summary'>('full');
  const [tweaks, setTweaks] = useState<Tw>({});
  const [pop, setPop] = useState<null | 'all' | 'bring' | 'chat' | 'pfiles' | 'link' | `who:${string}` | 'add' | 'preview'>(null);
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
  const status = (k: string) => { if (k.startsWith('local:')) return 'free'; if (k === 'kimi' && !kimiOn) return 'off'; const d = dock.find((x) => x.id === k); return !d ? 'off' : d.current || d.queue.length ? 'busy' : 'free'; };
  const say = { free: 'free', busy: 'busy in another chat: its turn waits in line', off: 'off' };
  const loops = recipe?.blocks.filter((b) => b.kind === 'check' && b.back) ?? [];
  const tally = recipe?.blocks.find((b) => b.drafts);
  const onlyLocal = !!project?.staysInside;
  const pick = (r: Recipe) => { setRid(r.id); setWho(null); setTweaks({}); setPreview(null); setEdits({}); setFields(Object.fromEntries((r.fields ?? []).map((f) => [f.name, r.id === 'debate' && f.name === 'sides' ? '' : f.value ?? '']))); };
  // Debate: what each side argues is pre-filled from the question and the who line until you type your own.
  const fallback = (n: string) => (rid === 'debate' && n === 'sides' && q.trim() ? `${nameOf(team[0])}: for · ${nameOf(team[1] ?? '')}: against (on "${q.trim().slice(0, 80)}")` : '');
  const fieldsNow = Object.fromEntries((recipe?.fields ?? []).map((f) => [f.name, fields[f.name] || fallback(f.name)]));

  const body = (): StartBody => ({ recipeId: rid, question: q, fields: fieldsNow, files, ais: team, kimiOn, pauseBetween: between === 'wait', countdown: between === 'countdown' ? 10 : 0, memory, earlier, projectId: project?.id ?? null, ...(Object.keys(tweaks).length ? { tweaks } : {}) });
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
  const chip = (label: string, changed: boolean, onClick: () => void, g?: string) => <button className={`chip${changed ? ' changed' : ''}`} onClick={onClick} data-guide={g}>{label}</button>;
  const cycle = <T,>(xs: T[], x: T) => xs[(xs.indexOf(x) + 1) % xs.length];
  const yours = lists?.yours ?? [];

  return (
    <div className="cr start" data-guide="start">
      <h1>What do you want to run?</h1>
      <div className="dim">Pick a recipe, ask your question, start. Speakers come from the recipe.{project ? ` · in ${project.name}` : ''}</div>
      <div className="lab">Built in</div>
      <div className="grid recipes">{(lists?.builtIn ?? []).map((r) => <div key={r.id} className={`card${r.id === rid ? ' sel' : ''}`} onClick={() => pick(r)} data-guide={`recipe-${r.id}`}><b>{r.name}</b><div className="dim" style={{ fontSize: 12, marginTop: 3 }}>{r.blurb}</div><div className="k" style={{ marginTop: 4 }}>{r.blocks.map((b) => b.title).join(' → ').slice(0, 70)}</div></div>)}</div>
      <div className="lab">Yours</div>
      <div className="grid recipes">{(allYours ? yours : yours.slice(0, 4)).map((r) => <div key={r.id} className={`card${r.id === rid ? ' sel' : ''}`} onClick={() => pick(r)}><b>{r.name}</b> <span className="k">v{r.version}</span><div className="k" style={{ marginTop: 4 }}>{r.blocks.map((b) => b.title).join(' → ').slice(0, 80)}</div></div>)}
        {yours.length > 4 && <div className="card" onClick={() => setAllYours(!allYours)}><b>{allYours ? 'Fewer ▴' : `All ${yours.length} ▾`}</b></div>}
        <div className="card" onClick={() => nav('/chats/builder')} data-guide="new-recipe"><b>+ New recipe</b><div className="dim" style={{ fontSize: 12 }}>build one from blocks or words</div></div></div>

      <div className="lab">Question</div>
      <div className="qbox"><textarea autoFocus placeholder="Should a small team ship every week or every month?" value={q} onChange={(e) => setQ(e.target.value)} data-guide="question" /></div>
      <div className="row" style={{ marginTop: 6, position: 'relative' }}>
        {Object.keys(files).map((f) => <span key={f} className="chip">📎 {f}{files[f] ? '' : ' …'} <span style={{ cursor: 'pointer' }} onClick={() => setFiles(({ [f]: _x, ...rest }) => rest)}>×</span></span>)}
        <button className="chip" onClick={() => fileIn.current?.click()}>+ Files</button>
        <input ref={fileIn} type="file" multiple hidden accept=".md,.txt,.json,.csv,.ts,.tsx,.js,.py,.yaml,.yml,.html,.css,text/*" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <button className="chip" onClick={() => setPop(pop === 'chat' ? null : 'chat')}>+ Earlier chat</button>
        {project && <button className="chip" onClick={() => { setPop(pop === 'pfiles' ? null : 'pfiles'); void openDir(''); }}>+ Project files</button>}
        <button className="chip" onClick={() => setPop(pop === 'link' ? null : 'link')}>+ Link</button>
        {pop === 'chat' && <div className="menu" style={{ top: 30, left: 0, maxHeight: 300, overflow: 'auto' }}>{chats.slice(0, 40).map((c) => <button key={c.id} onClick={() => void bringChat(c)}>{c.title}</button>)}{!chats.length && <div className="dim" style={{ padding: 6 }}>No chats yet.</div>}</div>}
        {pop === 'pfiles' && pf && <div className="menu" style={{ top: 30, left: 0, maxHeight: 320, overflow: 'auto', minWidth: 320 }}>
          <div className="dim" style={{ padding: 4 }}>{project?.folder}/{pf.dir}</div>{pf.dir && <button onClick={() => void openDir(pf.dir.split('/').slice(0, -1).join('/'))}>.. up</button>}
          {pf.rows.map((r) => <button key={r.path} onClick={() => void (r.dir ? openDir(r.path!) : bringPf(r.path!))}>{r.dir ? '📁' : '📄'} {r.name}</button>)}</div>}
        {pop === 'link' && <div className="pop" style={{ top: 30, left: 0, width: 420 }}><input style={{ width: '100%' }} placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
          <div className="dim" style={{ fontSize: 11, margin: '4px 0' }}>NexusHub does not open the link; the AIs get the address and decide whether to read it.</div>
          <button disabled={!/^https?:\/\/\S+$/.test(link)} onClick={() => { setFiles((x) => ({ ...x, 'links.md': `${x['links.md'] ?? '# Links\n'}\n- ${link}` })); setLink(''); setPop(null); }}>Add link</button></div>}
      </div>
      {(recipe?.fields ?? []).map((f) => <div key={f.name} className="row" style={{ marginTop: 6 }}><span className="dim" style={{ width: 160 }}>{f.label}</span><input style={{ flex: 1 }} value={fields[f.name] || fallback(f.name)} onChange={(e) => setFields((x) => ({ ...x, [f.name]: e.target.value }))} /></div>)}

      <div className="lab">Who</div>
      <div className="row" style={{ position: 'relative' }} data-guide="who">
        {team.map((k, i) => <span key={k} style={{ position: 'relative' }}><button className="chip" style={{ borderColor: colorOf(k) }} onClick={() => setPop(pop === `who:${k}` ? null : `who:${k}`)} title={say[status(k) as 'free']}>
          <span className={`dot ${status(k)}`} />{nameOf(k)}{rid === 'debate' ? <span className="dim"> · side {i + 1}</span> : ''}</button>
          {pop === `who:${k}` && <div className="menu" style={{ top: 28, left: 0 }}>
            <div className="dim" style={{ padding: 4, fontSize: 11 }}>{say[status(k) as 'free']}{k.startsWith('local:') ? '' : ` · memory: ${dock.find((d) => d.id === k)?.memory ?? 'note'}`}</div>
            {[...dock.filter((d) => !team.includes(d.id) && kimiOk(d.id) && !onlyLocal).map((d) => ({ k: d.id, n: d.name })), ...local.filter((a) => !team.includes(a.key)).map((a) => ({ k: a.key, n: `${a.n} (local)` }))].map((o) => <button key={o.k} onClick={() => { setWho(team.map((x) => (x === k ? o.k : x))); setPop(null); }}>⇄ Swap for {o.n}</button>)}
            {i > 0 && <button onClick={() => { const t = [...team]; [t[i - 1], t[i]] = [t[i], t[i - 1]]; setWho(t); setPop(null); }}>◀ Move {rid === 'debate' ? 'side' : 'earlier'}</button>}
            {i < team.length - 1 && <button onClick={() => { const t = [...team]; [t[i + 1], t[i]] = [t[i], t[i + 1]]; setWho(t); setPop(null); }}>Move {rid === 'debate' ? 'side' : 'later'} ▶</button>}
            <button className="bad" disabled={team.length < 2} onClick={() => { setWho(team.filter((x) => x !== k)); setPop(null); }}>Remove</button>
          </div>}</span>)}
        <span style={{ position: 'relative' }}><button className="chip" onClick={() => setPop(pop === 'add' ? null : 'add')}>+ add</button>
          {pop === 'add' && <div className="menu" style={{ top: 28, left: 0 }}>{[...dock.filter((d) => !team.includes(d.id) && kimiOk(d.id) && !onlyLocal).map((d) => ({ k: d.id, n: d.name, s: status(d.id) })), ...local.filter((a) => !team.includes(a.key)).map((a) => ({ k: a.key, n: `${a.n} (local)`, s: 'free' }))].map((o) => <button key={o.k} onClick={() => { setWho([...team, o.k]); setPop(null); }}><span className={`dot ${o.s}`} /> {o.n}</button>)}</div>}</span>
        <button className={`chip${kimiOn ? ' changed' : ''}`} onClick={() => setKimiOn(!kimiOn)} data-guide="kimi">{kimiOn ? 'Kimi: on for this chat' : 'Kimi: off · switch on for this chat'}</button>
        {onlyLocal && <span className="dim">This project keeps its work on this Mac: local AIs only.</span>}
      </div>

      <div className="lab">Settings</div>
      <div className="row" data-guide="settings">
        {chip(`Between steps: ${between === 'countdown' ? '10 s countdown, ✋ Hold' : between === 'wait' ? 'wait for me' : 'straight on'}`, between !== 'countdown', () => setBetween(cycle(['countdown', 'wait', 'straight'], between)))}
        {chip(`Memory: ${memory === 'card' ? "each AI's own way" : memory}`, memory !== 'card', () => setMemory(cycle(['card', 'note', 'resume', 'both'], memory)))}
        {chip(`Earlier answers: ${earlier === 'full' ? 'full text' : 'summaries'}`, earlier !== 'full', () => setEarlier(earlier === 'full' ? 'summary' : 'full'))}
        {loops.map((b) => chip(`${b.title} round cap: ${tweaks[b.id]?.max ?? b.max}`, tweaks[b.id]?.max !== undefined && tweaks[b.id]?.max !== b.max, () => tw(b.id, { max: ((tweaks[b.id]?.max ?? b.max ?? 5) % 8) + 1 })))}
        <span style={{ position: 'relative' }}><button className="chip" onClick={() => setPop(pop === 'all' ? null : 'all')}>⚙ all</button>
          {pop === 'all' && recipe && <div className="pop" style={{ top: 28, left: 0, width: 480 }}>
            {recipe.blocks.map((b) => <div key={b.id} className="row" style={{ marginBottom: 6 }}><b style={{ width: 130 }}>{b.title}</b>
              {(b.kind === 'ask' || b.kind === 'askMany' || b.kind === 'round') && <label>words ≤ <input type="number" min={20} max={5000} style={{ width: 80 }} value={tweaks[b.id]?.words ?? b.words ?? ''} placeholder="no limit" onChange={(e) => tw(b.id, { words: e.target.value ? Number(e.target.value) : null })} /></label>}
              {b.kind === 'check' && b.back && <label>round cap <input type="number" min={1} max={20} style={{ width: 60 }} value={tweaks[b.id]?.max ?? b.max} onChange={(e) => tw(b.id, { max: Number(e.target.value) })} /></label>}
              {b.drafts && ['threshold', 'min', 'max'].map((k) => <label key={k}>{k} <input type="number" min={0} max={10} style={{ width: 50 }} value={(tweaks[b.id]?.drafts ?? b.drafts!)[k as 'min']} onChange={(e) => tw(b.id, { drafts: { ...(tweaks[b.id]?.drafts ?? b.drafts!), [k]: Number(e.target.value) } })} /></label>)}
            </div>)}
            {tally && <div className="dim" style={{ fontSize: 11 }}>Drafters: every AI with at least "threshold" accepted points drafts, never fewer than min, never more than max.</div>}
            <button onClick={() => setTweaks({})}>Back to the recipe's own values</button></div>}</span>
      </div>

      <div className="row" style={{ marginTop: 16, position: 'relative' }}>
        <button disabled={!q.trim() || busy} onClick={() => void showPreview()} data-guide="preview">👁 Preview turns</button>
        <button disabled={!recipe || busy} onClick={() => void save()}>☆ Save as my recipe</button>
        <span style={{ flex: 1 }} />
        {err && <span className={err.startsWith('Saved') ? 'ok' : 'err'}>{err}</span>}
        <button className="go" disabled={!q.trim() || !team.length || busy} onClick={() => void start()} data-guide="start-btn">{busy ? 'Starting…' : 'Start ▸'}</button>
        {pop === 'preview' && preview && <div className="pop" style={{ bottom: 40, left: 0, width: 'min(1100px, 92vw)', maxHeight: '70vh', overflow: 'auto' }}>
          <div className="row"><b>What each AI gets first</b><span className="dim">Edit any of them; your words go to that AI instead.</span><span style={{ flex: 1 }} /><button onClick={() => setPop(null)}>Close</button></div>
          {preview.length === 0 && <div className="dim">This recipe starts with a step for you (no AI turn first).</div>}
          <div className="grid" style={{ gridTemplateColumns: `repeat(${Math.min(preview.length, 3) || 1}, minmax(0,1fr))`, marginTop: 8 }}>
            {preview.map((t) => <div key={t.ai} className="card acard" style={{ ['--c' as string]: colorOf(t.ai) }}><span className="who">{nameOf(t.ai)}</span>{edits[t.ai] !== undefined && <span className="badge am" style={{ marginLeft: 6 }}>edited</span>}
              <textarea style={{ minHeight: 240, marginTop: 6, fontSize: 12 }} value={edits[t.ai] ?? t.input} onChange={(e) => setEdits((x) => ({ ...x, [t.ai]: e.target.value }))} /></div>)}
          </div></div>}
      </div>
    </div>
  );
}
