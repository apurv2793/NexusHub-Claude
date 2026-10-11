// Interiors (side panel), list view and confirm dialog. Phase 0: the prototype's working interiors
// (home, guild, trophy, smithy, hero, arena list) plus a placard for every other building that says which
// phase opens it and links to its Studio twin (owner decision D6). Every number shown comes from the data.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BUILDINGS, buildingById, DISTRICTS, type Building, type District } from '../shared/buildings.ts';
import { finalAgreement, roundAgreement, statusSentence, verdictVM, voteChips } from '../shared/director.ts';
import type { RosterRow } from '../shared/engine.ts';
import type { CitadelData, CClarification, CWorkflow } from '../shared/types.ts';
import { RUN, srcOf } from '../shared/vocab.ts';

export type PanelState =
  | { kind: 'building'; id: string }
  | { kind: 'guild'; templateId: string; prefill?: string }
  | { kind: 'trophy'; workflowId: string }
  | { kind: 'machine'; providerId: string }
  | { kind: 'hero'; agentId: string }
  | { kind: 'replay-needs'; workflowId: string; clarification: CClarification; who: string };

export interface PanelActions {
  open(p: PanelState): void;
  close(): void;
  replay(d: CWorkflow): void;
  startQuest(templateId: string, question: string, dryRun: boolean): Promise<void>;
  rate(workflowId: string, value: 'up' | 'down'): Promise<void>;
  answer(workflowId: string, text: string): Promise<void>;
  freeGpu(providerId: string): void;
  resumeReplay(): void;
}

const PHASE_NAME: Record<string, string> = { P1: 'phase 1 · Debates', P2: 'phase 2 · Building panels', P3: 'phase 3 · Outside world', P4: 'phase 4 · Models & machines' };

/** Memory held by loaded models. Unknown (a server that doesn't report sizes, e.g. LM Studio) = null, never 0. */
const machineLoad = (m: { loaded?: Array<{ gb: number | null }>; memoryGb?: number }) => {
  const loaded = m.loaded || [];
  if (loaded.some((x) => typeof x.gb !== 'number')) return { held: null, pct: null };
  const held = loaded.reduce((a, x) => a + (x.gb as number), 0);
  return { held, pct: m.memoryGb ? Math.min(100, (held / m.memoryGb) * 100) : null };
};
const gbText = (held: number | null, mem?: number) => (held == null ? `size not reported of ${mem ?? '—'} GB` : `${held.toFixed(1)} GB of ${mem ?? '—'} GB held`);

function Frame(p: { kicker: string; title: string; sub?: string; onClose(): void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, [p.title]);
  return (
    <aside className="cz-panel" aria-label={p.title}>
      <div className="cz-ph">
        <div style={{ minWidth: 0 }}>
          <div className="cz-ph-k">{p.kicker}</div>
          <h2 className="cz-ph-t">{p.title}</h2>
          {p.sub && <p className="cz-ph-s">{p.sub}</p>}
        </div>
        <button ref={ref} type="button" className="cz-x" onClick={p.onClose} aria-label="Close">✕</button>
      </div>
      <div className="cz-pb">{p.children}</div>
      {p.footer && <div className="cz-pf">{p.footer}</div>}
    </aside>
  );
}

function BuildingFooter({ b }: { b: Building }) {
  return (
    <>
      <a className="cz-link" href={b.twin.href}>Open in {b.twin.label} ↗</a>
      <span className="cz-small" style={{ color: 'var(--cy)' }}>Was in the old UI: {b.was.join(' · ')}</span>
    </>
  );
}

const Rows = ({ rows }: { rows: Array<[string, ReactNode]> }) => (
  <dl className="cz-rows">{rows.map(([k, v]) => <FragmentRow key={k} k={k} v={v} />)}</dl>
);
const FragmentRow = ({ k, v }: { k: string; v: ReactNode }) => (<><dt>{k}</dt><dd>{v}</dd></>);

function TrophyItem({ d, a }: { d: CWorkflow; a: PanelActions }) {
  const v = verdictVM(d);
  return (
    <li><button type="button" className="cz-item" onClick={() => a.open({ kind: 'trophy', workflowId: d.id })}>
      <span style={{ minWidth: 0 }}>{d.title}<br /><small style={{ color: v.color }}>{v.word} · {v.src}</small></span>
      <strong style={{ color: 'var(--go)' }}>{v.score}</strong>
    </button></li>
  );
}

/** Real needs-you: debates waiting for the owner's answer right now (not a replay). */
function LiveNeeds({ D, a }: { D: CitadelData; a: PanelActions }) {
  const waiting = D.workflows.filter((w) => w.status === 'awaiting_input');
  const [text, setText] = useState<Record<string, string>>({});
  if (!waiting.length) return <p className="cz-note">Nobody is waiting for your answer.</p>;
  return (
    <ul className="cz-list">
      {waiting.map((w) => {
        const c = (w.clarifications || []).find((x) => x.answer === undefined && !x.declined);
        return (
          <li key={w.id} className="cz-sec" style={{ border: '1px solid var(--b2)', borderRadius: 8, padding: 10 }}>
            <strong style={{ fontSize: 13 }}>{w.title}</strong>
            {c?.questions.map((q, i) => <p key={i} className="cz-note"><b>{q.agentName}:</b> {q.question}</p>)}
            <label className="cz-field">Your answer
              <textarea id={`ans-${w.id}`} value={text[w.id] || ''} onChange={(e) => setText({ ...text, [w.id]: e.target.value })} />
            </label>
            <span className="cz-ctl">
              <button type="button" className="cz-btn primary" disabled={!text[w.id]?.trim()} onClick={() => a.answer(w.id, text[w.id].trim())}>Send answer</button>
              <button type="button" className="cz-btn" onClick={() => a.answer(w.id, '')}>Let them continue without me</button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AskPanel({ D, a, templateId, prefill }: { D: CitadelData; a: PanelActions; templateId?: string; prefill?: string }) {
  const [tpl, setTpl] = useState(templateId || D.halls[0]?.id || D.templates[0]?.id || '');
  const [q, setQ] = useState(prefill || '');
  const [dry, setDry] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form className="cz-sec" onSubmit={async (e) => { e.preventDefault(); if (!q.trim() || !tpl) return; setBusy(true); try { await a.startQuest(tpl, q.trim(), dry); setQ(''); } finally { setBusy(false); } }}>
      <h4>Send them on a quest</h4>
      {!templateId && (
        <label className="cz-field">Guild (panel)
          <select id="cz-ask-tpl" value={tpl} onChange={(e) => setTpl(e.target.value)}>
            {D.templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </label>
      )}
      <label className="cz-field">Your question
        <textarea id="cz-ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Describe the problem. The panel debates it in rounds and comes back with an answer and how much they agree." />
      </label>
      <label className="cz-check"><input id="cz-ask-dry" type="checkbox" checked={dry} onChange={(e) => setDry(e.target.checked)} /> Practice run (no real models)</label>
      <span className="cz-ctl"><button type="submit" className="cz-btn primary" disabled={busy || !q.trim()}>{busy ? 'Starting…' : 'Start the quest'}</button></span>
      <p className="cz-note">Live play in the arena arrives in phase 1. Until then, follow a started debate in Studio.</p>
    </form>
  );
}

function BuildingBody({ b, D, a }: { b: Building; D: CitadelData; a: PanelActions }) {
  const live = D.workflows.filter((w) => w.status === 'running');
  switch (b.id) {
    case 'b01': {
      const pr = D.providers.filter((p) => p.enabled !== false);
      return (
        <>
          <p className="cz-note" style={{ fontSize: 14, color: 'var(--tx)' }}>{statusSentence(D)}</p>
          <Rows rows={[
            ['Model servers', `${pr.filter((p) => p.status !== 'offline').length} of ${pr.length} up`],
            ['Saving', D.health.status === 'ok' ? 'Working' : D.health.status ? 'Failing' : '—'],
            ['Debates so far', String(D.workflows.length)],
            ['Brain', D.health.localOnly ? `Local models only · ${D.health.brain || '—'}` : D.health.brain || '—'],
          ]} />
          <div className="cz-sec"><h4>Needs you</h4><LiveNeeds D={D} a={a} /></div>
          <div className="cz-sec"><h4>Running now</h4>
            {live.length ? <ul className="cz-list">{live.map((w) => <li key={w.id}><a className="cz-item cz-link" href={`/studio/runs/${w.id}`}>{w.title}<small>{RUN[w.status]} · Studio ↗</small></a></li>)}</ul> : <p className="cz-note">No debate is running.</p>}
          </div>
          <AskPanel D={D} a={a} />
          <div className="cz-sec"><h4>Last answers</h4><ul className="cz-list">{D.done.slice(0, 5).map((d) => <TrophyItem key={d.id} d={d} a={a} />)}</ul></div>
        </>
      );
    }
    case 'b02':
      return (
        <>
          <p className="cz-note">Replays of finished debates, under the honesty rules: the duel’s hits show each agent’s real vote, and the bars move only with measured agreement. Live play arrives in phase 1.</p>
          <div className="cz-sec"><h4>Watch a quest</h4><ul className="cz-list">{D.done.slice(0, 10).map((d) => (
            <li key={d.id}><button type="button" className="cz-item" onClick={() => { a.close(); a.replay(d); }}>
              <span style={{ minWidth: 0 }}>{d.title}<br /><small>{d.rounds.length} rounds · {verdictVM(d).word}</small></span><small>▶ Replay</small>
            </button></li>
          ))}</ul></div>
        </>
      );
    case 'b04':
      return <div className="cz-sec"><h4>Trophies · {D.done.length}</h4><ul className="cz-list">{D.done.map((d) => <TrophyItem key={d.id} d={d} a={a} />)}</ul></div>;
    case 'b05':
      return <div className="cz-sec"><h4>Guilds · {D.templates.length}</h4><ul className="cz-list">{D.templates.map((t) => (
        <li key={t.id}><button type="button" className="cz-item" onClick={() => a.open({ kind: 'guild', templateId: t.id })}>
          <span style={{ minWidth: 0 }}>{t.title}<br /><small>{t.agents.length} heroes · {t.protocol || '—'}</small></span><small>{t.isBuiltIn ? 'Built in' : 'Yours'}</small>
        </button></li>
      ))}</ul></div>;
    case 'b17':
      return <div className="cz-sec"><h4>Forges · one per machine</h4><ul className="cz-list">{D.machines.map((m) => {
        const l = machineLoad(m);
        return <li key={m.providerId}><button type="button" className="cz-item" onClick={() => a.open({ kind: 'machine', providerId: m.providerId })}>
          <span style={{ minWidth: 0 }}>{m.label}<br /><small>{m.online === false ? 'Offline' : gbText(l.held, m.memoryGb)}</small></span><small>{(m.loaded || []).length} models</small>
        </button></li>;
      })}</ul></div>;
    default:
      return (
        <>
          <p className="cz-note" style={{ fontSize: 14, color: 'var(--tx)' }}>{b.inside}.</p>
          <p className="cz-note"><span className="cz-phase">Opens in {PHASE_NAME[b.phase]}</span></p>
          <p className="cz-note">From outside it will show: {b.outside.toLowerCase()}. Until then, use {b.twin.label}.</p>
        </>
      );
  }
}

export function Panel({ s, D, roster, a }: { s: PanelState; D: CitadelData; roster: RosterRow[]; a: PanelActions }) {
  if (s.kind === 'building') {
    const b = buildingById(s.id);
    if (!b) return null;
    return (
      <Frame kicker={`${DISTRICTS[b.district].name} · ${b.ready ? 'open' : 'coming'}`} title={b.fantasy} sub={b.plain} onClose={a.close} footer={<BuildingFooter b={b} />}>
        <BuildingBody b={b} D={D} a={a} />
      </Frame>
    );
  }
  if (s.kind === 'guild') {
    const t = D.templates.find((x) => x.id === s.templateId);
    if (!t) return null;
    const won = D.done.filter((d) => d.templateId === t.id);
    const st = t.stats;
    return (
      <Frame kicker="Guild hall · panel" title={t.title} sub={t.description} onClose={a.close} footer={<BuildingFooter b={buildingById('b05')!} />}>
        <Rows rows={[
          ['Heroes', t.agents.map((x) => x.name).join(', ') || '—'],
          ['Style', t.protocol || '—'],
          ['Rounds', String(t.defaultRounds ?? '—')],
          ['Needs agreement of', t.consensusThreshold != null ? `${t.consensusThreshold}%` : '—'],
          ['Track record', st && st.usageCount ? `Used ${st.usageCount} times; agreement reached in ${st.successCount}` : 'Not used yet'],
        ]} />
        <AskPanel D={D} a={a} templateId={t.id} prefill={s.prefill} />
        <div className="cz-sec"><h4>Trophies won · {won.length}</h4>{won.length ? <ul className="cz-list">{won.map((d) => <TrophyItem key={d.id} d={d} a={a} />)}</ul> : <p className="cz-note">None yet.</p>}</div>
      </Frame>
    );
  }
  if (s.kind === 'trophy') {
    const d = D.done.find((x) => x.id === s.workflowId) || D.workflows.find((x) => x.id === s.workflowId);
    if (!d) return null;
    return <TrophyPanel d={d} a={a} />;
  }
  if (s.kind === 'machine') {
    const m = D.machines.find((x) => x.providerId === s.providerId);
    if (!m) return null;
    const l = machineLoad(m);
    return (
      <Frame kicker="Smithy · machine" title={m.label} sub={m.online === false ? 'Offline: the forge is cold' : 'Fire height = memory held by loaded models'} onClose={a.close} footer={<BuildingFooter b={buildingById('b17')!} />}>
        <div className="cz-sec"><h4>Heat · memory held</h4>
          <span className="cz-heat"><span style={{ width: `${l.pct ?? 0}%` }} /></span>
          <span className="cz-small">{l.pct == null ? `— (${gbText(l.held, m.memoryGb)})` : gbText(l.held, m.memoryGb)} · up to {m.maxLoadedModels ?? '—'} models at once</span>
        </div>
        <div className="cz-sec"><h4>Anvils · models loaded now</h4>
          {(m.loaded || []).length ? <ul className="cz-list">{(m.loaded || []).map((x) => <li key={x.model} className="cz-item" style={{ cursor: 'default' }}><span>{x.model}</span><small>{typeof x.gb === 'number' ? `${x.gb} GB` : '— GB'}</small></li>)}</ul> : <p className="cz-note">No model loaded right now.</p>}
        </div>
        {m.notes && <p className="cz-note">{m.notes}</p>}
        <span className="cz-ctl"><button type="button" className="cz-btn danger" onClick={() => a.freeGpu(m.providerId)} disabled={m.online === false}>Bank the fire · free GPU memory</button></span>
      </Frame>
    );
  }
  if (s.kind === 'hero') {
    const r = roster.find((x) => x.agentId === s.agentId);
    const agent = [...D.halls, ...D.templates].flatMap((t) => t.agents).concat(D.done.flatMap((d) => d.agents)).find((x) => x.id === s.agentId);
    if (!r && !agent) return null;
    return (
      <Frame kicker="Hero · agent" title={r?.name || agent?.name || '—'} sub={(agent?.systemPrompt || '').slice(0, 220)} onClose={a.close}>
        <Rows rows={[
          ['Class (looks only)', r?.className || '—'],
          ['Role', agent?.role || r?.role || '—'],
          ['Stance', agent?.stance || '—'],
          ['Seat', agent?.deployment || '—'],
          ['Model (panel default)', agent?.modelId || '—'],
          ['Model server', agent?.providerId || '—'],
          ['Sign-off score', r?.score == null ? '— (no vote yet)' : `${r.score} / 100`],
        ]} />
        <p className="cz-note">The model that really answered each turn is shown in the duel's speaker line ("ran on …").</p>
      </Frame>
    );
  }
  if (s.kind === 'replay-needs') {
    const c = s.clarification;
    return (
      <Frame kicker="Replay · the agents asked" title={`${s.who} has a question`} sub="This is a replay: the answer below is the one you gave at the time." onClose={a.close}>
        <ul className="cz-list">{c.questions.map((q, i) => <li key={i} className="cz-note"><b>{q.agentName}:</b> {q.question}</li>)}</ul>
        <div className="cz-sec"><h4>Your answer then</h4><p className="cz-note" style={{ color: 'var(--tx)' }}>{c.declined ? 'You let them continue without an answer.' : c.answer || '—'}</p></div>
        <span className="cz-ctl"><button type="button" className="cz-btn primary" onClick={() => { a.close(); a.resumeReplay(); }}>Continue the replay</button></span>
      </Frame>
    );
  }
  return null;
}

function TrophyPanel({ d, a }: { d: CWorkflow; a: PanelActions }) {
  const v = verdictVM(d);
  const cr = d.consensusReport || {};
  const last = d.rounds[d.rounds.length - 1];
  const rating = d.ownerRating?.value;
  const download = (name: string, text: string, type: string) => {
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([text], { type }));
    el.download = name;
    el.click();
    setTimeout(() => URL.revokeObjectURL(el.href), 1000);
  };
  const md = () => [
    `# ${d.title}`, '', `**Question:** ${d.taskDescription || ''}`, '',
    `**${v.word}**: ${v.score} (measured by ${v.src})`, '', cr.synthesisedSolution || cr.verdictSummary || '', '',
    ...(cr.keyAgreements?.length ? ['## They agreed on', ...cr.keyAgreements.map((x) => `- ${x}`), ''] : []),
    ...(cr.unresolvedDissents?.length ? ['## Still disagree on', ...cr.unresolvedDissents.map((x) => `- ${x}`), ''] : []),
    ...(cr.actionPlan?.length ? ['## Next steps', ...cr.actionPlan.map((x) => `- ${x}`), ''] : []),
    '## Rounds', ...d.rounds.map((r) => `- ${r.title}: ${roundAgreement(r) == null ? '—' : roundAgreement(r) + '%'} (${srcOf(r.scoringSource).short})`),
  ].join('\n');
  return (
    <Frame kicker="Trophy · the answer" title={d.title} onClose={a.close}
      footer={<><a className="cz-link" href={`/studio/runs/${d.id}`}>Open in Studio ↗</a><span className="cz-small" style={{ color: 'var(--cy)' }}>Was in the old UI: answer, export, rate</span></>}>
      <div className="cz-trophy">
        <b style={{ color: v.color }}>{v.word}</b>
        <span className="cz-mono" style={{ fontSize: 18 }}>{v.score}</span>
        <span className="cz-small">MEASURED BY {v.src.toUpperCase()}</span>
        {cr.verdictSummary && <p className="cz-note" style={{ color: 'var(--tx)' }}>{cr.verdictSummary}</p>}
        {cr.writtenBy && <span className="cz-small">Written by {cr.writtenBy}</span>}
      </div>
      {voteChips(last).length > 0 && <div className="cz-sec"><h4>Final sign-off</h4><ul className="cz-list">{voteChips(last).map((c) => <li key={c.agentId} className="cz-note">{c.text}</li>)}</ul></div>}
      <div className="cz-sec"><h4>Rounds</h4><Rows rows={d.rounds.map((r): [string, ReactNode] => [r.title, `${roundAgreement(r) == null ? '—' : roundAgreement(r) + '%'} · ${srcOf(r.scoringSource).short}`])} /></div>
      {finalAgreement(d) == null && <p className="cz-note cz-warn">The final agreement was not measured, so no score is shown.</p>}
      <span className="cz-ctl">
        <button type="button" className="cz-btn primary" onClick={() => { a.close(); a.replay(d); }}>Replay the quest</button>
        <button type="button" className="cz-btn" aria-pressed={rating === 'up'} onClick={() => a.rate(d.id, 'up')}>▲ Useful</button>
        <button type="button" className="cz-btn" aria-pressed={rating === 'down'} onClick={() => a.rate(d.id, 'down')}>▼ Not</button>
        <button type="button" className="cz-btn" onClick={() => download(`${d.id}.md`, md(), 'text/markdown')}>Export .md</button>
        <button type="button" className="cz-btn" onClick={() => download(`${d.id}.json`, JSON.stringify(d, null, 2), 'application/json')}>Export .json</button>
      </span>
    </Frame>
  );
}

export function ListView({ onPick, onClose }: { onPick(id: string): void; onClose(): void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="cz-scrim" role="dialog" aria-modal="true" aria-label="Every building" onClick={onClose}>
      <div className="cz-modal wide" onClick={(e) => e.stopPropagation()}>
        <span className="cz-qhead"><h3 className="cz-cinzel">Every building</h3><button ref={ref} type="button" className="cz-x" onClick={onClose} aria-label="Close">✕</button></span>
        <p>Every screen in the Citadel as a plain list, grouped by quarter like the map: works without the 3D scene and with a keyboard.</p>
        {(Object.keys(DISTRICTS) as District[]).map((d) => (
          <section key={d} className="cz-sec">
            <h4>{DISTRICTS[d].name} · {DISTRICTS[d].plain} <span style={{ color: 'var(--tx3)' }}>({DISTRICTS[d].use})</span></h4>
            <div className="cz-lv">
              {BUILDINGS.filter((b) => b.district === d).map((b) => (
                <button key={b.id} type="button" onClick={() => onPick(b.id)}>
                  <strong>{b.plain}</strong><span>{b.fantasy}</span>
                  <small>{b.ready ? 'OPEN NOW' : `OPENS IN ${b.phase}`} · {b.id.toUpperCase()}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export interface ConfirmState { title: string; body: string; cta: string; run(): void }

export function Confirm({ c, onClose }: { c: ConfirmState; onClose(): void }) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { keep.current?.focus(); }, []);
  return (
    <div className="cz-scrim" role="alertdialog" aria-modal="true" aria-label={c.title}>
      <div className="cz-modal danger">
        <h3>{c.title}</h3>
        <p>{c.body}</p>
        <div className="cz-modal-actions">
          <button ref={keep} type="button" className="cz-btn" onClick={onClose}>Keep it</button>
          <button type="button" className="cz-btn danger" onClick={() => { c.run(); onClose(); }}>{c.cta}</button>
        </div>
      </div>
    </div>
  );
}
