import { useCallback, useEffect, useState } from 'react';
import { req } from '@/lib/api';
import { GROUPS, OPTIONS, RECOMMENDED, STANDING_RULES, type Defaults } from '../../../../shared/defaults.ts';
import { mapColour, readability, THEMES, TOOL_COLOURS, type ThemeSpec } from '../../../../shared/theme.ts';
import { applyTheme, themeApi } from '../theme';

// Phase 11: Settings → Terms (ST-1 A), Appearance themes (ST-3 C) and Your defaults (ST-4 A).
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Card = { tool: string; what: string; basis: string; checked: string; open: boolean };
/** One dated card per tool, read from docs/TERMS-NOTES.md; an item still to confirm is highlighted. */
export function TermsPanel() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { void req<{ cards: Card[] }>('/api/v1/settings/terms').then((r) => setCards(r.cards), (e) => setErr(msg(e))); }, []);
  if (!cards) return <div className="dim">{err || 'Reading the terms notes…'}</div>;
  return <div data-guide="terms" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8 }}>
    {cards.map((c) => <div key={c.tool} className="cardx" style={{ borderColor: c.open ? '#ffd15a' : undefined }}>
      <b>{c.tool}</b> <span className="dim" style={{ float: 'right', fontSize: 11 }}>checked {c.checked}</span>
      <div style={{ margin: '6px 0' }}>{c.what}</div><div className="dim" style={{ fontSize: 12 }}>Why it is allowed: {c.basis}</div>
      {c.open && <div style={{ color: '#ffd15a', fontSize: 12, marginTop: 4 }}>⚑ still to confirm</div>}</div>)}
    {!cards.length && <div className="dim">docs/TERMS-NOTES.md has no rows.</div>}
  </div>;
}

const swatch = (t: ThemeSpec) => ['#03050a', '#0d2230', '#dffcff', '#00fff0', '#ff3df2'].map((c) => mapColour(c, t));
const label = (t: ThemeSpec) => t.name ?? THEMES[t.base].label;
/** Theme cards (made + yours), and Customise… with a live preview of this very page and a readability check. */
export function ThemePanel() {
  const [d, setD] = useState<{ theme: ThemeSpec; custom: ThemeSpec[] } | null>(null);
  const [edit, setEdit] = useState<ThemeSpec | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => themeApi.get().then(setD, (e) => setErr(msg(e))), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const pick = async (t: ThemeSpec, save = false) => { setErr(''); try { const r = await themeApi.put(t, save); setD(r); applyTheme(r.theme); setEdit(null); } catch (e) { setErr(msg(e)); } };
  const preview = (t: ThemeSpec) => { setEdit(t); applyTheme(t); };
  if (!d) return <div className="dim">{err || 'Reading the theme…'}</div>;
  const all = [...Object.values(THEMES).map((x) => x.spec), ...d.custom], same = (a: ThemeSpec, b: ThemeSpec) => JSON.stringify(a) === JSON.stringify(b);
  const r = edit ? readability(edit) : null;
  return <div data-guide="themes" style={{ marginTop: 14 }}>
    <h3 style={{ margin: '0 0 8px' }}>🎨 Theme</h3>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{all.map((t) => <div key={label(t)} className="cardx" role="button" style={{ cursor: 'pointer', width: 150, borderColor: same(t, d.theme) ? 'var(--cy)' : undefined }} onClick={() => void pick(t)}>
      <div style={{ display: 'flex', height: 26, marginBottom: 6 }}>{swatch(t).map((c, i) => <span key={i} style={{ flex: 1, background: c }} />)}</div>
      <b>{label(t)}</b>{same(t, d.theme) && <span className="dim"> · in use</span>}<div className="dim" style={{ fontSize: 11 }}>{t.name ? `yours · from ${THEMES[t.base].label}` : THEMES[t.base].about}</div></div>)}</div>
    <div className="dim" style={{ fontSize: 11, margin: '6px 0' }}>Tool colours stay the same in every theme: {TOOL_COLOURS.map((c) => <span key={c} style={{ display: 'inline-block', width: 10, height: 10, background: c, marginRight: 3 }} />)} Claude · Qwen · Antigravity · Kimi</div>
    {!edit ? <span className="tbtn" data-guide="th-custom" onClick={() => preview({ ...d.theme, name: d.theme.name ?? `My ${THEMES[d.theme.base].label}` })}>Customise…</span>
      : <div className="cardx" data-guide="th-editor" style={{ marginTop: 8 }}>
        <b>Customise</b> <span className="dim">· the page you are on is the live preview</span>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 6, alignItems: 'center', marginTop: 8 }}>
          <span>Start from</span><select className="sel" value={edit.base} onChange={(e) => preview({ ...edit, base: e.target.value as ThemeSpec['base'] })}>{Object.entries(THEMES).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select>
          <span>Colour shift</span><input type="range" min={-180} max={180} step={5} value={edit.hue ?? 0} onChange={(e) => preview({ ...edit, hue: +e.target.value })} />
          <span>Contrast</span><input type="range" min={0.4} max={1.4} step={0.05} value={edit.contrast ?? 1} onChange={(e) => preview({ ...edit, contrast: +e.target.value })} />
          <span>Name</span><input className="inp" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
        </div>
        {r && <div style={{ margin: '8px 0', color: r.ok ? '#5affc0' : '#ff5a7a' }}>{r.ok ? '✓' : '✗'} Readability: text {r.ratio.toFixed(1)} : 1 (needs 4.5) · dim text {r.dim.toFixed(1)} : 1 (needs 3){r.ok ? '' : ': raise the contrast to save'}</div>}
        <span className="tbtn p" style={{ opacity: r?.ok ? 1 : 0.5 }} onClick={() => r?.ok && void pick(edit, true)}>Save and use</span> <span className="tbtn" onClick={() => { setEdit(null); applyTheme(d.theme); }}>Cancel</span></div>}
    {err && <div className="warn" style={{ marginTop: 6 }}>⚠ {err}</div>}
  </div>;
}

const NAMES: Record<keyof Defaults, string> = { chatView: 'Chat view', judging: 'Debate judging', roundReview: 'Debate rounds', cliPrompts: 'Prompts to CLI tools', context: 'What a recipe stage reads', archiveAfterDays: 'Offer to archive runs after', lessonsInPrompts: 'New lessons go into prompts', homeOpensOn: 'Home opens on' };
const WORDS: Record<string, string> = { sentences: 'Sentences', track: 'Track', standard: 'Standard', thorough: 'Thorough', each: 'You review each round', auto: 'Automatic', review: 'You review before sending', full: 'Full answers', summary: 'Summaries', none: 'Nothing earlier', off: 'Off', on: 'On', all: 'All', chats: 'Chats', projects: 'Projects', models: 'Models', 90: '90 days', 180: '180 days', 365: '365 days' };
const ORDER = ['Chats', 'Recipes', 'Projects', 'Lessons', 'Home'];
/** One page grouped by where each default applies. A change marks the row; Reset per row and Reset all. Defaults apply
 *  to new chats, recipes and projects only. Standing rules show greyed: they change only by telling Claude. */
export function DefaultsPanel() {
  const [d, setD] = useState<Defaults | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { void req<{ defaults: Defaults }>('/api/v1/defaults').then((r) => setD(r.defaults), (e) => setErr(msg(e))); }, []);
  const put = async (b: Record<string, unknown>) => { setErr(''); try { setD((await req<{ defaults: Defaults }>('/api/v1/defaults', { method: 'PUT', body: JSON.stringify(b) })).defaults); } catch (e) { setErr(msg(e)); } };
  if (!d) return <div className="dim">{err || 'Reading your defaults…'}</div>;
  const keys = Object.keys(OPTIONS) as Array<keyof Defaults>, changed = keys.filter((k) => d[k] !== RECOMMENDED[k]);
  return <div data-guide="defaults">
    <div style={{ marginBottom: 8 }}><span className="dim">They apply to new chats, recipes and projects; each chat can still change its own. </span>
      {changed.length > 0 && <span className="tbtn" data-guide="df-reset-all" onClick={() => void put({ reset: true })}>Reset all to recommended ({changed.length})</span>}</div>
    {ORDER.map((g) => <div key={g} style={{ marginBottom: 10 }}><div className="dim" style={{ fontSize: 11, letterSpacing: 1 }}>{g.toUpperCase()}</div>
      {keys.filter((k) => GROUPS[k] === g).map((k) => <div key={k} className="fr" style={{ gridTemplateColumns: '1fr auto', padding: '5px 0', borderBottom: '1px solid var(--ln)' }}>
        <span>{NAMES[k]} {d[k] !== RECOMMENDED[k] && <span className="pill" style={{ color: '#ffd15a' }}>CHANGED</span>}</span>
        <span><select className="sel" aria-label={NAMES[k]} value={String(d[k])} onChange={(e) => void put({ [k]: typeof RECOMMENDED[k] === 'number' ? +e.target.value : e.target.value })}>
          {(OPTIONS[k] as readonly (string | number)[]).map((o) => <option key={o} value={o}>{WORDS[String(o)] ?? String(o)}{o === RECOMMENDED[k] ? ' (recommended)' : ''}</option>)}</select>
          {d[k] !== RECOMMENDED[k] && <span className="tbtn" style={{ marginLeft: 6 }} onClick={() => void put({ [k]: RECOMMENDED[k] })}>Reset</span>}</span></div>)}</div>)}
    <div className="dim" data-guide="df-rules" style={{ fontSize: 11, letterSpacing: 1 }}>RULES · YOUR STANDING RULES</div>
    {STANDING_RULES.map((r) => <div key={r} className="fr" style={{ gridTemplateColumns: '1fr auto', padding: '5px 0', borderBottom: '1px solid var(--ln)', opacity: 0.55 }}><span>🔒 {r}</span><span className="dim">change only by telling Claude in a session</span></div>)}
    {err && <div className="warn" style={{ marginTop: 6 }}>⚠ {err}</div>}
  </div>;
}
