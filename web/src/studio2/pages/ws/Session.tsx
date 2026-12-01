import { useState } from 'react';
import { useNavigate } from 'react-router';
import { plan as api } from '../../api/projectPlan';
import type { Chat, Slot } from '../../api/workspace';
import { circle, type PlanCard } from '../../../../../shared/projectPlan.ts';
import { mergerOf, proposalsOf, readPlan, teamFor, type Proposed, type ReadPlan } from '../../../../../shared/planSession.ts';
import { CardFields, type Fields } from './Plan';
import { icn, MODES, OWNER_DRIVEN, sessionTeam, slotOf, teamChoice, type AI, type Project } from './shared';

// Project extras step 3 (owner-approved design 30 Nov, §7): the planning session. The AIs propose; the owner keeps, edits or
// drops each thread and presses Add to project. Nothing is created before that.
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** In the Threads block: start thread 0, or Re-plan. Says first who is asked, who can't run, and what leaves this Mac. */
export function SessionStart({ project, ais, onChanged }: { project: Project; ais: AI[]; onChanged?: () => void | Promise<void> }) {
  const nav = useNavigate(), [open, setOpen] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const s = sessionTeam(project, ais), again = !!project.plan?.length, word = again ? '↻ Re-plan' : '✦ Planning session';
  const cloud = s.team.filter((t) => t.kind === 'cloud'), mine = cloud.filter((t) => OWNER_DRIVEN[t.key]), claude = cloud.some((t) => t.key === 'cloud:claude');
  const go = async () => { setBusy(true); setErr(''); try { const { chat } = await api.session(project.id, { team: s.team, left: s.left, modes: s.modes }); await onChanged?.(); nav(`/chats/c/${chat.id}`); } catch (e) { setErr(say(e)); setBusy(false); } };
  return <span onClick={(e) => e.stopPropagation()}>
    <button data-guide="pl-session" style={{ marginLeft: 8 }} aria-expanded={open} onClick={() => setOpen(!open)}>{word}</button>
    {open && <div style={{ border: '1px solid var(--cy)', padding: 10, marginTop: 8, lineHeight: 1.6, whiteSpace: 'normal' }}>
      <div>{s.team.length ? <>Asks <b>{s.team.map((t) => `${icn(t.kind)} ${t.label}`).join(', ')}</b> to {again ? 'propose additions and changes to the threads that have not started' : 'propose the threads this project needs'}.{project.team.length ? '' : ' (The project has no team, so local AIs.)'}</> : 'None of this project\'s AIs can run right now.'}</div>
      {s.left.length > 0 && <div className="warn">Can't run right now, so left out: {s.left.join(', ')}.</div>}
      {cloud.length > 0 && <div className="warn">☁ The brief, the file names, kept summaries{again ? ' and the plan' : ''} go to {cloud.map((t) => t.label).join(', ')}.</div>}
      {(claude || mine.length > 0) && <div className="dim">{[claude ? 'Claude waits for your ▶ Send (or your Ready check)' : '', mine.length ? `${mine.map((t) => OWNER_DRIVEN[t.key]).join(' and ')}: you press Enter` : ''].filter(Boolean).join(' · ')}.</div>}
      <div className="dim">Nothing is added to the plan until you press Add to project.</div>
      {err && <div className="warn" role="alert">⚠ {err}</div>}
      <button data-guide="pl-session-go" disabled={busy || !s.team.length} style={{ borderColor: 'var(--cy)', color: 'var(--cy)' }} onClick={() => void go()}>{busy ? 'Starting…' : '▶ Ask them'}</button> <button onClick={() => setOpen(false)}>Cancel</button>
    </div>}
  </span>;
}

type Edit = { on: boolean; open: boolean; f: Fields };
/** Above the answers of a planning session: merge, then Keep, Edit or Drop each thread, then Add to project. */
export function SessionReview({ project, chat, ais, onChat, onChanged }: { project: Project; chat: Chat; ais: AI[]; onChat: (c: Chat) => void; onChanged: () => void | Promise<void> }) {
  const nav = useNavigate(), pl = chat.planning!, first = chat.entries[0];
  const [src, setSrc] = useState(''), [ed, setEd] = useState<Record<string, Edit>>({}), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!first) return null;
  if (pl.projectId !== project.id) return <div className="q warn">This planning session belongs to another project, so its plan can't be added here.</div>;
  const answers = first.answers, props = proposalsOf(answers, pl), open = answers.filter((a) => a.state !== 'done' && a.state !== 'error');
  const merges = chat.entries.slice(1).filter((e) => e.merge), last = merges.at(-1), ma = last?.answers[0], of = last?.passed?.length ?? 0;
  const merged = ma?.state === 'done' ? readPlan(ma.text, pl, of) : null;
  const off = answers.filter((a) => a.state === 'done' && !props.some((p) => answers[p.i] === a));
  // What is being looked at: the owner's pick, else the merged plan, else the only proposal there is.
  const choices: Array<{ k: string; label: string; plan: ReadPlan }> = [...(merged && ma ? [{ k: `m${merges.length}`, label: `the merged plan, by ${ma.label}`, plan: merged }] : []), ...props.map((p) => ({ k: `p${p.i}:${answers[p.i].text?.length}`, label: `${p.label}'s proposal`, plan: p.plan }))];
  const cur = choices.find((c) => c.k === src) ?? (merged ? choices[0] : props.length === 1 && !open.length ? choices[0] : undefined);
  const pick = teamChoice(project, ais), drafted = (c: Proposed) => ed[`${cur?.k}:${c.no}`];
  // A changed thread keeps its team while that fits its run type; otherwise one is suggested.
  const start = (c: Proposed): Edit => { const kept = c.change ? project.plan?.find((x) => x.id === pl.base[c.no - 1].id)?.team : undefined; return { on: true, open: false, f: { name: c.name, goal: c.goal, mode: c.mode ?? '', team: (kept && (!c.mode || (kept.length >= MODES[c.mode].min && kept.length <= MODES[c.mode].max)) ? kept : teamFor(c.mode, chat.slots)).map((t) => t.key), needs: c.needs.map(String) } }; };
  const of_ = (c: Proposed) => drafted(c) ?? start(c), set = (c: Proposed, x: Partial<Edit>) => setEd((o) => ({ ...o, [`${cur?.k}:${c.no}`]: { ...of_(c), ...x } }));
  const list = cur?.plan.cards ?? [], on = list.filter((c) => of_(c).on), inPlan = (no: number) => no <= pl.base.length;
  // A need on a thread that was dropped here goes with it; the card says so.
  const needsOf = (c: Proposed) => of_(c).f.needs.filter((n) => inPlan(Number(n)) || on.some((x) => String(x.no) === n)), lost = (c: Proposed) => of_(c).f.needs.filter((n) => !needsOf(c).includes(n));
  const titleOf = (no: number) => (list.find((x) => x.no === no) ? of_(list.find((x) => x.no === no)!).f.name : pl.base[no - 1]?.name) ?? String(no);
  const slotFor = (k: string): Slot[] => { const was = chat.slots.find((s) => s.key === k) ?? project.plan?.flatMap((c) => c.team).find((t) => t.key === k), a = pick.find((x) => x.key === k); return was ? [{ role: 'AI', key: was.key, label: was.label, kind: was.kind, ...(was.model ? { model: was.model } : {}) }] : a ? [slotOf(a, 'AI')] : []; };
  const doing = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(say(e)); } setBusy(false); };
  const merge = () => void doing(async () => { setSrc(''); onChat((await api.merge(chat.id, sessionTeam(project, ais).local)).chat); });
  const add = () => void doing(async () => {
    const ref = (n: string) => (inPlan(Number(n)) ? pl.base[Number(n) - 1].id : `new:${on.findIndex((x) => String(x.no) === n)}`);
    const cards = on.map((c) => { const { f } = of_(c); return { ...(c.change ? { change: pl.base[c.no - 1].id } : {}), name: f.name.trim() || f.goal.trim().slice(0, 80), goal: f.goal, mode: f.mode || null, team: f.team.flatMap(slotFor), needs: needsOf(c).map(ref) }; });
    onChat((await api.addAll(project.id, { chatId: chat.id, cards })).chat);
    await onChanged();
  });
  const by = mergerOf(chat.slots, answers) ?? sessionTeam(project, ais).local, mergeCloud = by?.kind === 'cloud' && props.some((p) => p.kind === 'local');
  if (pl.added) return <div className="q" role="status" data-guide="ps-added" style={{ border: '1px solid #5affc0', padding: '8px 12px', color: 'var(--tx)' }}><b style={{ color: '#5affc0' }}>✓ Added to the project</b>{pl.added.names.length > 0 && <> · new: {pl.added.names.join(', ')}</>}{pl.added.changed.length > 0 && <> · changed: {pl.added.changed.join(', ')}</>}. <button onClick={() => nav(`/chats/p/${project.id}`)}>Open the project</button></div>;
  return <div className="q" data-guide="ps-review" style={{ border: '1px solid var(--mg)', padding: '8px 12px', color: 'var(--tx)', fontSize: 12.5, display: 'grid', gap: 6, gridTemplateColumns: 'minmax(0,1fr)' }}>
    <b style={{ color: '#ff9cf7' }}>PROPOSED THREAD PLAN</b>
    {pl.left.length > 0 && <div className="warn">Not asked, because it can't run: {pl.left.join(', ')}.</div>}
    {open.length > 0 && <div className="dim">⧗ Still to answer: {open.map((a) => a.label).join(', ')}. You can go on without {open.length === 1 ? 'it' : 'them'}.</div>}
    {off.length > 0 && <div className="warn">⚑ Doesn't fit the shape, so it is left out (shown as text below; ✎ Fix capture to correct it, ↻ Redo to ask again): {off.map((a) => a.label).join(', ')}.</div>}
    {props.length > 1 && !(ma && (ma.state === 'running' || ma.state === 'pending' || ma.state === 'paste')) && <div><button data-guide="ps-merge" disabled={busy || !by} style={{ borderColor: 'var(--mg)', color: '#ff9cf7' }} onClick={merge}>{last ? '⇢ Merge again' : '⇢ Merge into one plan'} ({props.length} proposals)</button> <span className={mergeCloud ? 'warn' : 'dim'}>{by ? `by ${by.label}` : 'no AI that runs by itself is available'}{mergeCloud ? ' · ☁ proposals made by local AIs go to it' : ''}</span></div>}
    {ma && !merged && <div className={ma.state === 'done' || ma.state === 'error' ? 'warn' : 'dim'}>{ma.state === 'done' ? `⚑ ${ma.label}'s merge doesn't fit the shape, so it is shown as text only. Redo it, or use one proposal below.` : ma.state === 'error' ? `The merge failed: ${ma.error}` : `⧗ ${ma.label} is to merge them${ma.state === 'paste' ? ': it waits for your ▶ Send below' : ''}.`}</div>}
    {(choices.length > 1 || (!cur && choices.length > 0)) && <div>Look at: {choices.map((c) => <button key={c.k} className="mix" aria-pressed={cur?.k === c.k} style={cur?.k === c.k ? { borderColor: 'var(--cy)', color: 'var(--cy)' } : undefined} onClick={() => setSrc(c.k)}>{c.label}</button>)}</div>}
    {cur && <>
      {cur.plan.disagreed && cur.plan.disagreed.toLowerCase() !== 'none' && <div><b>Where they disagreed</b> <span className="dim">(as {ma?.label} says)</span>: {cur.plan.disagreed}</div>}
      {cur === choices[0] && merged && <div className="dim" style={{ fontSize: 11.5 }}>{last?.passed?.map((x, k) => `Proposal ${k + 1} = ${x.label}`).join(' · ')}. “From” is as {ma?.label} says; it did not see whose proposal was whose.</div>}
      {cur.plan.refused.map((x) => <div key={x} className="dim">{x}</div>)}
      {!list.length && <div>No changes proposed.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: 8 }}>{list.map((c) => {
        const e = of_(c), from = c.from.map((x) => last?.passed?.[x - 1]?.label).filter(Boolean), was = c.change ? project.plan?.find((x) => x.id === pl.base[c.no - 1].id) : undefined;
        const graph = list.map((x) => ({ id: String(x.no), needs: of_(x).f.needs }) as PlanCard);
        return <div key={c.no} data-guide={c === list[0] ? 'ps-card' : undefined} style={{ border: `1px solid ${e.on ? 'var(--cy)' : 'var(--ln)'}`, padding: '8px 10px', background: '#0d2230', opacity: e.on ? 1 : 0.55, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, gridColumn: e.open ? '1 / -1' : undefined }}>
          <span className="dim" style={{ fontSize: 11 }}>THREAD {c.no} · {c.change ? 'changes a thread that has not started' : 'new'}{from.length ? ` · from ${[...new Set(from)].join(', ')}` : ''}</span>
          {was && was.name !== e.f.name && <span className="dim" style={{ textDecoration: 'line-through' }}>{was.name}</span>}
          <b style={{ overflowWrap: 'anywhere' }}>{e.f.name || '—'}</b>
          {was && was.goal !== e.f.goal && <span className="dim" style={{ textDecoration: 'line-through', overflowWrap: 'anywhere' }}>{was.goal}</span>}
          <span style={{ overflowWrap: 'anywhere' }}>{e.f.goal}</span>
          <span className="dim">{e.f.mode ? MODES[e.f.mode].l : `the project's run type (${MODES[project.runType].l})`} · {e.f.team.length ? e.f.team.map((k) => slotFor(k)[0]?.label ?? k).join(', ') : 'the project\'s team'}</span>
          <span className="dim">{needsOf(c).length ? `needs ${needsOf(c).map((n) => `${n} ${titleOf(Number(n))}`).join(', ')}` : 'needs nothing first'}</span>
          {e.on && lost(c).length > 0 && <span className="warn">No longer needs {lost(c).map((n) => titleOf(Number(n))).join(', ')}: dropped here.</span>}
          {e.open && <div style={{ display: 'grid', gap: 6 }}><CardFields f={e.f} set={(x) => set(c, { f: { ...e.f, ...x } })} project={project} pick={pick} others={[...pl.base.map((b, k) => ({ id: String(k + 1), label: `${k + 1} ${b.name}`, round: String(k + 1) === String(c.no) || circle(graph, String(c.no), [String(k + 1)]) })), ...list.filter((x) => !x.change && x !== c).map((x) => ({ id: String(x.no), label: `${x.no} ${of_(x).f.name}`, round: circle(graph, String(c.no), [String(x.no)]) }))]} /></div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
            <button aria-pressed={e.on} onClick={() => set(c, { on: !e.on })}>{e.on ? '✕ Drop' : '✓ Keep'}</button>
            {e.on && <button aria-expanded={e.open} onClick={() => set(c, { open: !e.open })}>{e.open ? '✓ Done' : '✎ Edit'}</button>}</div>
        </div>;
      })}</div>
      {err && <div className="warn" role="alert">⚠ {err}</div>}
      {list.length > 0 && <div><button data-guide="ps-add" disabled={busy || !on.length || on.some((c) => !of_(c).f.goal.trim())} style={{ borderColor: 'var(--mg)', color: '#ff9cf7' }} onClick={add}>＋ Add to project ({on.length} of {list.length})</button> <span className="dim">Nothing is created until you press it.</span></div>}
    </>}
    {!cur && err && <div className="warn" role="alert">⚠ {err}</div>}
  </div>;
}
