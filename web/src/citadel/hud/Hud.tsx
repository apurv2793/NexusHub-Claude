// The Citadel HUD that sits over either world: top bar, party roster, quest card (with the dialogue box),
// needs-you button, orb dock, hover card, verdict banner, loading screen. Presentational only: state and
// actions come from CitadelApp.
import { useState } from 'react';
import type { VerdictVM } from '../shared/director.ts';
import type { DialogueVM, HoverVM, QuestVM, RosterRow } from '../shared/engine.ts';

export type World = '3d' | 'pixel';

export interface Stat { label: string; value: string; color: string }

export function TopBar(p: {
  world: World; view: 'tower' | 'realm'; stats: Stat[]; clock: string; tier: string; sound: boolean; legend: boolean;
  onWorld(w: World): void; onView(v: 'tower' | 'realm'): void; onSound(): void; onLegend(): void; onList(): void;
}) {
  return (
    <header className="cz-bar">
      <span className="cz-brand"><span className="cz-brand-a cz-hide-sm">⬡ NEXUSHUB</span><span className="cz-brand-b">The Citadel</span></span>
      <span className="cz-seg" role="group" aria-label="World">
        <button type="button" aria-pressed={p.world === '3d'} onClick={() => p.onWorld('3d')}><b>3D</b>CITADEL</button>
        <button type="button" aria-pressed={p.world === 'pixel'} onClick={() => p.onWorld('pixel')}><b>2D</b>PIXEL</button>
      </span>
      {p.world === '3d' && (
        <span className="cz-seg" role="group" aria-label="Camera">
          <button type="button" aria-pressed={p.view === 'tower'} onClick={() => p.onView('tower')}><b>1A</b>TOWER</button>
          <button type="button" aria-pressed={p.view === 'realm'} onClick={() => p.onView('realm')}><b>1B</b>REALM</button>
        </span>
      )}
      <span className="cz-stats">
        {p.stats.map((s) => (
          <span key={s.label} className="cz-stat">{s.label}<strong style={{ color: s.color }}>{s.value}</strong></span>
        ))}
      </span>
      <span className="cz-spacer" />
      <span className="cz-small">{p.clock}</span>
      {p.tier && <span className="cz-small" style={{ color: 'var(--tx3)' }}>GFX <strong style={{ color: 'var(--cy)' }}>{p.tier}</strong></span>}
      <button type="button" className="cz-btn" onClick={p.onList}>List view</button>
      <button type="button" className="cz-btn cz-hide-sm" aria-pressed={p.legend} onClick={p.onLegend}>Names</button>
      <button type="button" className="cz-btn cz-hide-sm" aria-pressed={p.sound} onClick={p.onSound}>♪ Sound {p.sound ? 'on' : 'off'}</button>
      <span className="cz-links">
        <a href="/studio">STUDIO ↗</a>
        <a href="/">CONTROL ROOM ↗</a>
        <a href="/proto/citadel/mapping-board.html">MAP BOARD ↗</a>
      </span>
    </header>
  );
}

export function Roster(p: { rows: RosterRow[]; party: string; onPick(agentId: string): void }) {
  if (!p.rows.length) return null;
  return (
    <div className="cz-card cz-roster" aria-label="Party">
      <span className="cz-kicker"><span>Party</span><span>{p.party}</span></span>
      {p.rows.map((r) => (
        <button key={r.agentId} type="button" className="cz-hero" onClick={() => p.onPick(r.agentId)}
          title={r.score == null ? `${r.name}: no sign-off score yet` : `${r.name}: sign-off score ${r.score} / 100`}>
          <span className="cz-sw" style={{ background: r.color }} />
          <span className="cz-hero-top"><span className="cz-hero-name">{r.name}</span><span className="cz-hero-cls">{r.className}</span></span>
          <span className="cz-hp" aria-hidden>
            <span style={{ width: `${r.score ?? 0}%`, background: r.score == null ? 'transparent' : r.score > 50 ? 'var(--gn)' : r.score > 25 ? 'var(--am)' : 'var(--fail)' }} />
          </span>
        </button>
      ))}
    </div>
  );
}

const CHIP_COLOR = { pending: 'var(--cy)', ok: 'var(--gn)', warn: 'var(--am)', fail: 'var(--fail)' } as const;

export function QuestCard(p: { q: QuestVM; dlg: DialogueVM | null; onPause(): void; onSpeed(): void; onNext(): void; onEnd(): void; studioHref: string }) {
  const q = p.q;
  return (
    <div className="cz-card cz-quest" aria-live="polite">
      <span className="cz-qhead">
        <span className={`cz-chip${q.live ? ' live' : ''}`} style={{ color: CHIP_COLOR[q.chip] }}><i />{q.kicker}</span>
        <span className="cz-small">{q.roundLine}</span>
      </span>
      <span className="cz-qtitle">{q.title}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <span className="cz-teambar-h"><span style={{ color: 'var(--fail)' }}>DISAGREEMENT · TEAM HP</span><span>{q.discord}</span></span>
        <span className="cz-teambar"><span style={{ width: q.discordPct }} /></span>
        <span className="cz-teambar-f"><span style={{ color: 'var(--tx3)' }}>{q.src}</span><span style={{ color: 'var(--gn)', fontWeight: 700 }}>AGREEMENT {q.agree}</span></span>
      </div>
      {p.dlg && (
        <div className="cz-dlg">
          <span className="cz-dlg-name" style={{ color: p.dlg.color }}>{p.dlg.speaker}</span>
          <span className="cz-dlg-text">{p.dlg.text}</span>
        </div>
      )}
      <div className="cz-ctl">
        <button type="button" className="cz-btn" onClick={p.onPause}>{q.paused ? '▶ Resume' : '❚❚ Pause'}</button>
        <button type="button" className="cz-btn" onClick={p.onSpeed}>Speed {q.speed}×</button>
        <button type="button" className="cz-btn" onClick={p.onNext}>⏭ Next</button>
        <button type="button" className="cz-btn" onClick={p.onEnd}>✕ End</button>
        <a className="cz-btn cz-link" style={{ display: 'inline-flex', alignItems: 'center' }} href={p.studioHref}>Studio ↗</a>
      </div>
    </div>
  );
}

export function OrbDock(p: { narr: Array<{ text: string; color?: string }>; talking: boolean; onOrb(): void; onCommand(text: string): void; chips: Array<{ label: string; run(): void }> }) {
  const [cmd, setCmd] = useState('');
  const last = p.narr.slice(-2);
  return (
    <div className="cz-dock">
      <button type="button" className={`cz-orb${p.talking ? ' talk' : ''}`} onClick={p.onOrb} aria-label="Ask the orb for the realm's status" />
      <div className="cz-narr">
        {last.map((n, i) => (
          <p key={i + n.text} className={i < last.length - 1 ? 'old' : ''} style={i === last.length - 1 && n.color ? { color: n.color } : undefined}>{n.text}</p>
        ))}
        <form className="cz-cmd" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) { p.onCommand(cmd.trim()); setCmd(''); } }}>
          <span aria-hidden>›</span>
          <input id="cz-cmd" aria-label="Command or question" value={cmd} onChange={(e) => setCmd(e.target.value)}
            placeholder="Ask a question to start a quest, or: watch · forge · trophy · list · tower · realm · help" />
        </form>
        <div className="cz-chips">{p.chips.map((c) => <button key={c.label} type="button" onClick={c.run}>{c.label}</button>)}</div>
      </div>
    </div>
  );
}

export function HoverCard({ h }: { h: HoverVM }) {
  const left = Math.min(h.x + 18, window.innerWidth - 274);
  const top = Math.min(h.y + 14, window.innerHeight - 120);
  return (
    <div className="cz-tip" style={{ left, top }}>
      <b>{h.title}</b>
      <span>{h.sub}</span>
      {h.was && <small>WAS · {h.was}</small>}
    </div>
  );
}

export function VerdictBanner({ v }: { v: VerdictVM }) {
  return (
    <div className="cz-verdict" role="status">
      <b style={{ color: v.color }}>{v.word}</b>
      <span>{v.score} · measured by {v.src}</span>
    </div>
  );
}

export function Loading({ pct, text, error }: { pct: number; text: string; error?: string | null }) {
  return (
    <div className="cz-loading">
      <div>
        <b>The Citadel</b>
        {error ? (
          <>
            <span className="cz-small" style={{ color: 'var(--fail)', textAlign: 'center' }}>{error}</span>
            <span className="cz-links"><a href="/studio">Open Studio instead ↗</a></span>
          </>
        ) : (
          <>
            <span className="cz-prog"><span style={{ width: `${pct}%` }} /></span>
            <span className="cz-small">{text}</span>
          </>
        )}
      </div>
    </div>
  );
}
