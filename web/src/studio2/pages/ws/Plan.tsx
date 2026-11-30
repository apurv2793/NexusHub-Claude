import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { plan as api, type CardBody, type Passing } from '../../api/projectPlan';
import type { Mode } from '../../api/workspace';
import { ATTACH_MAX } from '../../../../../shared/projectFiles.ts';
import { cardState, circle, GOAL_MAX, overBy, sizeOf, type CardState, type Passed, type PlanCard } from '../../../../../shared/projectPlan.ts';
import { icn, MODES, slotOf, teamChoice, threadsOf, type AI, type Listing, type Project } from './shared';

// Project extras step 2 (owner-approved design 30 Nov, §5, 6): the planned threads on the project home, the spin-off form
// in a chat, and what a planned thread is given before it starts. The owner presses Start and Finished, always.
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));
const num = (n: number) => n.toLocaleString('en-GB');
const lnk = { cursor: 'pointer', border: 0, padding: '0 4px', background: 'none', color: 'var(--cy)', font: 'inherit' } as const;
const inp = { width: '100%', boxSizing: 'border-box', color: 'var(--tx)', background: 'transparent', font: 'inherit' } as const;
const LOOK: Record<CardState, [string, string, string]> = { finished: ['✓ finished', '#5affc0', ''], running: ['▶ running', 'var(--cy)', 'run'], ready: ['○ ready', '#ff9cf7', 'next'], planned: ['○ waits', 'var(--dim)', ''] };

export interface Fields { name: string; goal: string; mode: Mode | ''; team: string[]; needs: string[] }
/** The fields of a card: in the card form, and under Edit in a planning session. `others` = the threads it may need. */
export function CardFields({ f, set, project, pick, others, locked, word = 'goal' }: { f: Fields; set: (x: Partial<Fields>) => void; project: Project; pick: AI[]; others: Array<{ id: string; label: string; round: boolean }>; locked?: boolean; word?: string }) {
  const flip = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  return <>
    <label>{word === 'question' ? 'Your question' : 'Goal: what this thread should answer'}<textarea className="inp" rows={2} maxLength={GOAL_MAX} style={inp} aria-label="Goal of the thread" value={f.goal} onChange={(e) => set({ goal: e.target.value })} /></label>
    <label>Name <span className="dim">(empty = the start of the {word})</span><input className="inp" maxLength={80} style={inp} aria-label="Name of the thread" value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
    <div>Run type: {([['', `the project's (${MODES[project.runType].l})`], ...(Object.keys(MODES) as Mode[]).map((m) => [m, MODES[m].l])] as Array<[Mode | '', string]>).map(([m, l]) => <button key={m} className={`opt${f.mode === m ? ' on' : ''}`} aria-pressed={f.mode === m} onClick={() => set({ mode: m })}>{l}</button>)}</div>
    <div>Team: {pick.map((a) => <label key={a.key} style={{ marginRight: 10, whiteSpace: 'nowrap' }}><input type="checkbox" checked={f.team.includes(a.key)} onChange={() => set({ team: flip(f.team, a.key) })} /> <span style={{ color: a.c }}>{icn(a.k)} {a.n}</span></label>)}<span className="dim">{f.team.length ? '' : 'none ticked = the project\'s team'}</span></div>
    {locked ? <div className="dim">What it needs can't change: it has started.</div> : others.length > 0 && <div data-guide="pl-needs">Needs first: {others.map((o) => <label key={o.id} title={o.round ? 'It needs this one, so it would go round in a circle' : undefined} style={{ marginRight: 10, opacity: o.round ? 0.5 : 1 }}><input type="checkbox" disabled={o.round} checked={f.needs.includes(o.id)} onChange={() => set({ needs: flip(f.needs, o.id) })} /> {o.label}</label>)}</div>}
  </>;
}

/** Add a card, edit one, or (with `from`) spin one off an answer. */
export function CardForm({ project, ais, card, from, onDone, onCancel }: { project: Project; ais: AI[]; card?: PlanCard; from?: PlanCard['from']; onDone: (p: Project, card: PlanCard, start: boolean) => void; onCancel: () => void }) {
  const cards = project.plan ?? [];
  const [f, setF] = useState<Fields>({ name: card?.name ?? '', goal: card?.goal ?? '', mode: card?.mode ?? '', team: card?.team.map((t) => t.key) ?? [], needs: card?.needs ?? [] });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // Kimi is switched on per chat, so it is never in a card's team; a project that stays inside has local AIs only.
  const pick = teamChoice(project, ais);
  const save = (start: boolean) => void (async () => {
    setBusy(true); setErr('');
    try {
      const kept = new Map((card?.team ?? []).map((t) => [t.key, t]));
      const team = f.team.map((k) => kept.get(k) ?? pick.filter((a) => a.key === k).map((a) => slotOf(a, 'AI'))[0]).filter((x) => !!x);
      const b: Partial<CardBody> = { name: f.name.trim() || f.goal.trim().replace(/\s+/g, ' ').slice(0, 80), goal: f.goal, mode: f.mode || null, team, ...(card?.chatId ? {} : { needs: f.needs }) };
      const r = card ? await api.edit(project.id, card.id, b) : await api.add(project.id, { ...(b as CardBody), ...(from ? { from } : {}) });
      const made = card ? r.project.plan?.find((c) => c.id === card.id) : r.project.plan?.at(-1);
      if (made) onDone(r.project, made, start);
    } catch (e) { setErr(say(e)); setBusy(false); }
  })();
  const others = cards.filter((c) => c.id !== card?.id);
  return <div data-guide="pl-form" style={{ border: '1px solid var(--mg)', padding: 10, margin: '8px 0', fontSize: 12, display: 'grid', gap: 6, whiteSpace: 'normal' }} onClick={(e) => e.stopPropagation()}>
    <b style={{ color: '#ff9cf7' }}>{card ? `✎ ${card.name}` : from ? '⤴ Spin off a thread' : '＋ A planned thread'}</b>
    {from && <div className="dim">This answer goes with it as background: you see it, and can untick it, before it starts.</div>}
    <CardFields f={f} set={(x) => setF((o) => ({ ...o, ...x }))} project={project} pick={pick} locked={!!card?.chatId} word={from ? 'question' : 'goal'}
      others={others.map((c) => ({ id: c.id, label: `${cards.indexOf(c) + 1} ${c.name}`, round: !!card && circle(cards, card.id, [c.id]) }))} />
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button disabled={busy || !f.goal.trim()} style={{ borderColor: 'var(--cy)', color: 'var(--cy)' }} onClick={() => save(false)}>{card ? '✓ Save' : '＋ Add to the plan'}</button>
      {from && !f.needs.length && <button disabled={busy || !f.goal.trim()} onClick={() => save(true)}>＋ Add and open ▶ Start</button>}<button onClick={onCancel}>Cancel</button></div>
  </div>;
}

/** The THREADS block: the plan in order, then what runs outside it. */
export function PlanBlock({ project, list, ais, onChanged, rest }: { project: Project; list: Listing; ais: AI[]; onChanged?: () => void; /** The threads outside the plan. */ rest: ReactNode }) {
  const nav = useNavigate();
  const [edit, setEdit] = useState<string | null>(null); // a card's id, or '+'
  const [drop, setDrop] = useState<string | null>(null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const cards = project.plan ?? [], here = threadsOf(list, project);
  const doing = (fn: () => Promise<unknown>) => void (async () => { setBusy(true); setErr(''); try { await fn(); setDrop(null); } catch (e) { setErr(say(e)); } setBusy(false); onChanged?.(); })();
  const shift = (i: number, by: number) => doing(() => { const ids = cards.map((c) => c.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; return api.order(project.id, ids); });
  const done = (_p: Project, c: PlanCard, start: boolean) => { setEdit(null); onChanged?.(); if (start) nav(`/chats/new?project=${project.id}&card=${c.id}`); };
  const tile = (c: PlanCard, i: number) => {
    const st = cardState(c, cards), [word, color, cls] = LOOK[st], chat = here.find((x) => x.id === c.chatId), needers = cards.filter((x) => x.needs.includes(c.id));
    return <div key={c.id} className={`tc ${cls}`} data-guide={i === 0 ? 'pl-card' : undefined} style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
      <span className="st" style={{ color }}>{word} · thread {i + 1}{c.needs.length ? ` · needs ${c.needs.map((n) => cards.findIndex((x) => x.id === n) + 1).join(', ')}` : ''}{c.from ? ' · ⤴ spun off' : ''}</span>
      <b style={{ overflowWrap: 'anywhere' }}>{c.name}</b>
      {c.goal !== c.name && <span style={{ overflowWrap: 'anywhere' }} title={c.goal}>{c.goal.length > 160 ? `${c.goal.slice(0, 160)}…` : c.goal}</span>}
      <span className="dim">{MODES[c.mode ?? project.runType].l} · {c.team.length ? c.team.map((t) => `${icn(t.kind)} ${t.label}`).join(' · ') : 'the project\'s team'}</span>
      {c.chatId && <span className="dim">{chat ? `${chat.waiting ? '⧗ waiting for you · ' : ''}★ ${chat.kept} kept` : 'Its chat is archived or was moved out of this project.'}</span>}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 'auto' }}>
        {st === 'ready' && <button data-guide="pl-start" style={{ borderColor: 'var(--mg)', color: '#ff9cf7' }} onClick={() => nav(`/chats/new?project=${project.id}&card=${c.id}`)}>▶ Start</button>}
        {chat && <button onClick={() => nav(`/chats/c/${chat.id}`)}>Open</button>}
        {st === 'running' && <button data-guide="pl-done" disabled={busy} onClick={() => doing(() => api.finished(project.id, c.id, true))}>✓ Finished</button>}
        {st === 'finished' && <button disabled={busy} onClick={() => doing(() => api.finished(project.id, c.id, false))}>↺ Reopen</button>}
        <button style={lnk} aria-label={`Edit ${c.name}`} onClick={() => { setErr(''); setEdit(c.id); }}>✎</button>
        {i > 0 && <button style={lnk} disabled={busy} aria-label={`Move ${c.name} earlier`} onClick={() => shift(i, -1)}>◂</button>}
        {i < cards.length - 1 && <button style={lnk} disabled={busy} aria-label={`Move ${c.name} later`} onClick={() => shift(i, 1)}>▸</button>}
        <button style={{ ...lnk, color: '#ff9cf7' }} aria-label={`Drop ${c.name}`} onClick={() => { setErr(''); setDrop(c.id); }}>✕</button>
      </div>
      {drop === c.id && <div className="warn" role="alert">Drop it from the plan? A copy goes to the Trash{c.chatId ? '; its chat stays, outside the plan' : ''}.{needers.length ? ` These no longer need it: ${needers.map((x) => x.name).join(', ')}.` : ''} <button disabled={busy} onClick={() => doing(() => api.drop(project.id, c.id, needers.map((x) => x.id)))}>✓ Drop it</button> <button onClick={() => setDrop(null)}>Cancel</button></div>}
    </div>;
  };
  const editing = cards.find((c) => c.id === edit);
  return <div onClick={(e) => e.stopPropagation()}>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    <div data-guide="pl-plan" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 8, padding: '6px 0' }}>{cards.map(tile)}</div>
    {editing && <CardForm key={editing.id} project={project} ais={ais} card={editing} onDone={done} onCancel={() => setEdit(null)} />}
    {edit === '+' && <CardForm key="+" project={project} ais={ais} onDone={done} onCancel={() => setEdit(null)} />}
    {edit !== '+' && <button data-guide="pl-add" style={{ borderColor: 'var(--mg)', color: '#ff9cf7', margin: '2px 0 8px' }} onClick={() => { setErr(''); setEdit('+'); }}>＋ Plan a thread</button>}
    {cards.length > 0 && <div className="dim" style={{ fontSize: 11, letterSpacing: '.1em' }}>OUTSIDE THE PLAN</div>}
    {rest}
  </div>;
}

/** In a chat that runs a planned thread: which one, and the owner's Finished or Reopen. */
export function CardChip({ project, chatId, onChanged, onErr }: { project: Project; chatId: string; onChanged: () => void; onErr: (e: string) => void }) {
  const cards = project.plan ?? [], c = cards.find((x) => x.chatId === chatId);
  if (!c) return null;
  const next = cards.filter((x) => x.needs.includes(c.id) && !x.chatId).length;
  return <button className="chip" data-guide="ch-finished" style={{ whiteSpace: 'nowrap', color: c.finishedAt ? '#5affc0' : '#ff9cf7' }} title={c.finishedAt ? 'Put it back to running' : `Planned thread ${cards.indexOf(c) + 1}, ${c.name}${next ? `: ${next} thread${next === 1 ? '' : 's'} need${next === 1 ? 's' : ''} it` : ''}. ★ what should be passed on first`}
    onClick={() => void api.finished(project.id, c.id, !c.finishedAt).then(onChanged, (e) => onErr(say(e)))}>{c.finishedAt ? `✓ thread ${cards.indexOf(c) + 1} finished · ↺ Reopen` : `▶ thread ${cards.indexOf(c) + 1} · ✓ Finished`}</button>;
}

/** Before a planned thread starts: what it is given, word for word, each with a tick box (§6). */
export function PassOn({ project, card, files, cloud, off, onOff, onItems }: { project: Project; card: PlanCard; files: Array<{ text: string }>; cloud: string[]; off: string[]; onOff: (x: string[]) => void; onItems: (x: Passed[]) => void }) {
  const [got, setGot] = useState<Passing | null>(null), [err, setErr] = useState('');
  useEffect(() => { let on = true; void api.passing(project.id, card.id).then((r) => { if (on) { setGot(r); onItems(r.items); } }, (e) => on && setErr(say(e))); return () => { on = false; }; }, [project.id, card.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="warn" role="alert">⚠ What could be passed on was not read: {err}</div>;
  if (!got) return <div className="dim">Reading what it can be given…</div>;
  const k = (x: Passed) => `${x.chatId}:${x.n}:${x.i}`, on = got.items.filter((x) => !off.includes(k(x))), over = overBy(files, on), local = on.filter((x) => x.kind === 'local');
  return <div data-guide="lc-passed" style={{ border: `1px solid ${over ? '#ff9cf7' : 'var(--mg)'}`, padding: '6px 10px', fontSize: 12, marginTop: 8, maxWidth: 820, width: '100%', boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><b style={{ color: '#ff9cf7' }}>★ Passed on to this thread</b><span className={over ? 'warn' : 'dim'}>{num(sizeOf(files, on))} of {num(ATTACH_MAX)} characters, with attached files</span></div>
    {!got.items.length && <div className="dim">Nothing{card.needs.length ? '' : ': it needs no other thread'}.</div>}
    {got.items.map((x) => <div key={k(x)} style={{ marginTop: 4 }}><label><input type="checkbox" checked={!off.includes(k(x))} onChange={() => onOff(off.includes(k(x)) ? off.filter((y) => y !== k(x)) : [...off, k(x)])} /> {icn(x.kind)} {x.label} ({x.role}) <span className="dim">· {x.thread} · {num(x.text.length)} characters</span></label>
      <details><summary className="dim" style={{ cursor: 'pointer' }}>The exact text</summary><pre className="pv" style={{ maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '2px 0' }}>{x.text}</pre></details></div>)}
    {got.empty.length > 0 && <div className="warn">⚠ Nothing is starred (★) in: {got.empty.join(', ')}. You can start without it.</div>}
    {got.gone.length > 0 && <div className="warn">⚠ Not in this project now (archived, moved out or redone): {got.gone.join(', ')}.</div>}
    {local.length > 0 && cloud.length > 0 && <div className="warn">⚠ ☁ {local.length === 1 ? 'An answer' : `${local.length} answers`} made by local AIs only would go to {cloud.join(', ')}.</div>}
    {over > 0 && <div className="warn" role="alert">Too long by {num(over)} characters. Untick an answer or take a file out. Nothing is cut by itself.</div>}
    <div className="dim">What is ticked goes with the first question, word for word, after the project's brief.</div>
  </div>;
}
