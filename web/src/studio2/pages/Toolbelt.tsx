import { useLocation, useNavigate } from 'react-router';
import { NotBuilt, Top } from '../frame';
import '../mockup-css/toolbelt-library.css';
import './products.css';

// Toolbelt Library (spec: Toolbelt Library FINAL; mockup docs/superpowers/specs/mockups/toolbelt-library.html).
// Four screens: Library · Inbox · Scouting · Creator Lab. Nothing here has a backend yet, so every screen shows the
// agreed plan (schedules, trusted sources, roles, guards) and says "not built yet" where results would appear.
// No scout find or Lab creation is ever made up. Guards: sandbox only; nothing new joins without the owner's OK.

const C: Record<string, string> = { claude: '#ff9a5a', alibaba: '#ffd15a', gemini: '#6fb6ff', kimi: '#3fe0d0', local: '#5affc0' };
const PG: Array<[string, string]> = [['lib', 'Library'], ['inbox', 'Inbox'], ['scout', 'Scouting'], ['lab', 'Creator Lab']];
// The agreed plan (spec), not results: who scouts, how often, where.
const SC = [
  ['claude', '☁ Claude', 'Claude Code, run on a schedule', 'Weekly', 'The official MCP registry, Anthropic skills and plugins, GitHub (signed releases)'],
  ['gemini', '☁ Gemini', 'Gemini CLI, run on a schedule', 'Weekly', "Gemini CLI extensions, Google's official MCP servers"],
  ['alibaba', '☁ Alibaba', 'Qwen Code · paste-only (you press Enter)', 'Monthly', 'Qwen Code releases, ModelScope MCP hub, Alibaba Cloud MCP market'],
  ['kimi', '☁ Kimi', 'Kimi CLI', 'Off', 'Kimi CLI releases'],
  ['local', '⌂ Local · Qwen 3.8 on 419c', 'after every scout run', 'after each', "Doesn't search. Removes duplicates, summarises each find, drops anything that doesn't match your projects"],
];
const dim = (t: string, guide?: string) => <span className="btn gh" data-guide={guide} style={{ opacity: 0.45, cursor: 'default', marginRight: 4 }}>{t}</span>;

export function Toolbelt() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const pg = PG.find(([k]) => pathname.startsWith(`/toolbelt/${k}`))?.[0] ?? 'lib';

  const library = (
    <>
      <div className="grp" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        <div><b>—</b>connectors</div><div><b>—</b>tools</div><div><b>—</b>skills · made in the Lab —</div><div><b style={{ color: 'var(--mg)' }}>—</b>waiting in the Inbox</div>
      </div>
      <div className="dim">The full Library list (health lights, works with, permission, keys in files) is designed next. Here it is the home of the Inbox, Scouting and the Lab. <NotBuilt what="Library list and counts" /></div>
      <div className="cardx" data-guide="tb-guards" style={{ marginTop: 14 }}><b style={{ color: 'var(--cy)' }}>Guards that never switch off:</b> scouts and the Lab work only in the sandbox (no keys, no project files, no access to your accounts, no 419c for unvetted items) · nothing new joins without your OK · new items start as "Ask me" · always-on rules apply · every change is logged and can be undone · the Lab keeps the 419c 24 GB floor and quiet hours.</div>
    </>
  );
  const inbox = (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, height: 32 }}>
        <span className="dim">— waiting · newest first ·</span><span className="opt on">All</span><span className="opt" style={{ opacity: 0.45 }}>Scout finds</span><span className="opt" style={{ opacity: 0.45 }}>Lab creations</span>
        <NotBuilt what="Inbox" /><span className="dim" style={{ marginLeft: 'auto' }}>Approved items join every toolbelt as "Ask me" first</span>
      </div>
      <div className="ib">
        <div style={{ borderTopColor: 'var(--cy)', gridRow: 'span 2' }}><b style={{ fontSize: 13 }}>Nothing has arrived</b><div className="meta">scouts and the Creator Lab are not built yet</div>
          <div>Every find or Lab creation will land here already installed and tested in the sandbox, so you decide with its results in front of you.</div>
          <div className="chk dim">Each card will show: who found or made it · its source and trust level · why it is useful · the sandbox checks and test log.</div>
          <div className="acts">{dim('✓ Approve', 'ib-approve')}{dim('✕ Decline')}{dim('⏸ Later')}{dim('⚗ To Lab')}<NotBuilt what="deciding" /></div></div>
        <div style={{ borderTopColor: '#5affc0' }}><b>✓ Approve</b><div className="meta">joins the toolbelt</div>Starts as "Ask me"; can move up to Auto after clean use.</div>
        <div style={{ borderTopColor: '#ff5a7a' }}><b>✕ Decline</b><div className="meta">never joins</div>Logged, so the scouts don't bring it back.</div>
        <div style={{ borderTopColor: 'var(--am)' }}><b>⏸ Later</b><div className="meta">stays here</div>Waits in the Inbox until you decide.</div>
        <div style={{ borderTopColor: '#b9a6ff' }}><b>⚗ To Lab</b><div className="meta">adapt or combine first</div>Goes to the Creator Lab, then comes back here with new results. Unused or failing items are retired to Trash only with your OK.</div>
      </div>
    </>
  );
  const scout = (
    <>
      <table className="tb2" data-guide="tb-scouts"><thead><tr><th>SCOUT</th><th>HOW IT RUNS</th><th>HOW OFTEN</th><th>NEXT</th><th>WHERE IT LOOKS</th><th>STATUS</th></tr></thead><tbody>
        {SC.map(([k, n, h, c, w]) => (
          <tr key={k} style={c === 'Off' ? { opacity: 0.5 } : undefined}><td style={{ color: C[k] }}>{n}</td><td className="dim">{h}</td>
            <td className="cad">{['Weekly', 'Monthly', 'Off'].map((x) => <span key={x} className={x === c ? 'on' : ''}>{x}</span>)}{c === 'after each' && <span className="on">after each</span>}</td>
            <td>—</td><td className="dim">{w}</td><td>{c === 'Off' ? <span className="dim">○ off (local-only setting)</span> : <span className="dim">○ not running yet</span>}</td></tr>
        ))}
      </tbody></table>
      <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>The agreed schedule; scouts use their own subscriptions, never pay-as-you-go keys. <NotBuilt what="running scouts" /></div>
      <div className="fr" style={{ marginTop: 6 }}><b>Deep sweep</b><div><span className="opt on">Monthly · all scouts at once · 1st Saturday</span><span className="dim">compares what's new against everything already in the Library</span></div></div>
      <div className="fr"><b>What scouts may do</b><div className="dim">Read public pages · download only into the sandbox · use their own subscriptions (no pay-as-you-go keys) · never install anything outside the sandbox</div></div>
      <div style={{ marginTop: 10, color: 'var(--cy)', fontSize: 12, letterSpacing: '.1em' }}>TRUSTED SOURCES PER PROVIDER <span className="dim" style={{ letterSpacing: 0 }}>· starting list, yours to edit · <span style={{ color: '#5affc0' }}>trusted</span> = normal checks · <span style={{ color: 'var(--am)' }}>known</span> = extra checks · anything else = strictest checks</span></div>
      <div className="tr">
        <div style={{ borderTopColor: C.claude }}><h5 style={{ color: C.claude }}>☁ Anthropic · Claude</h5><span className="t1">● Anthropic skills (official)</span><br /><span className="t1">● Claude Code plugin marketplace (official)</span><br /><span className="t1">● Official MCP registry</span><br /><span className="t2">● Community plugin marketplaces</span></div>
        <div style={{ borderTopColor: C.gemini }}><h5 style={{ color: C.gemini }}>☁ Google · Gemini</h5><span className="t1">● Gemini CLI extensions (official)</span><br /><span className="t1">● Google's official MCP servers</span><br /><span className="t2">● Community Gemini CLI extensions</span></div>
        <div style={{ borderTopColor: C.alibaba }}><h5 style={{ color: C.alibaba }}>☁ Alibaba · Qwen</h5><span className="t1">● Qwen Code releases (official)</span><br /><span className="t1">● Alibaba Cloud MCP market</span><br /><span className="t2">● ModelScope MCP hub (community)</span></div>
        <div style={{ borderTopColor: C.kimi, opacity: 0.6 }}><h5 style={{ color: C.kimi }}>☁ Moonshot · Kimi <span className="dim">(paused)</span></h5><span className="t1">● Kimi CLI releases (official)</span><br /><span className="dim">kept on the list; not scouted while Kimi is off</span></div>
      </div>
      <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>Shared by all: the official MCP registry · GitHub orgs with signed releases (known) · npm and PyPI from verified publishers only (known) · <span style={{ color: 'var(--cy)', opacity: 0.45 }} data-guide="add-source">＋ add source</span> (needs your OK) <NotBuilt what="editing sources" /></div>
    </>
  );
  const lab = (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <span className="go" data-guide="new-exp" style={{ padding: '6px 12px', opacity: 0.45 }}>＋ New experiment</span>
        {['Combine', 'Synthesize', 'Adapt', 'Improve'].map((x) => <span key={x} className="opt" style={{ opacity: 0.45 }}>{x}</span>)}<NotBuilt what="Creator Lab" />
        <span className="dim" style={{ marginLeft: 'auto' }}>Lab runs on 419c and the Mac · keeps the 24 GB floor · pauses in quiet hours · sandbox only</span>
      </div>
      <div className="lab">{['Idea', 'Build', 'Test', 'Review', 'Ready for you'].map((st) => <div key={st}><h6>{st.toUpperCase()} · —</h6><span className="dim" style={{ fontSize: 11.5 }}>nothing yet</span></div>)}</div>
      <div className="det" data-guide="lab-roles">
        <div><b style={{ color: 'var(--cy)' }}>Who does what in an experiment</b> <span className="dim">· the agreed roles</span>
          <div className="who" style={{ marginTop: 8 }}>
            <span style={{ color: C.claude }}>☁ Claude</span><span>Architect and builder: writes the skill, connector or tool and its tests</span>
            <span style={{ color: C.gemini }}>☁ Gemini</span><span>Reviewer: reads the code and looks for unsafe calls</span>
            <span style={{ color: C.alibaba }}>☁ Alibaba</span><span>Second opinion at Review (a paste turn for you)</span>
            <span style={{ color: C.local }}>⌂ Local models</span><span>Write many test cases and run them over and over</span>
          </div>
          <div className="cardx" style={{ fontSize: 12 }}><b>Four kinds:</b> Combine (join existing tools into a new skill) · Synthesize (build a new connector or tool) · Adapt (make a found tool work safely for us) · Improve (a new version of something we have). <b>Ideas come from</b> gaps in the tool log, steps you repeat, your requests and scout finds. Self-written skills are versioned and can be rolled back.</div>
        </div>
        <div className="term" style={{ height: '100%' }}><div className="th">⌨ Claude Code · lab sandbox · no keys · no project files<span>Terminal</span></div>
          <div className="tb"><span className="dim">› no lab sandbox yet — nothing runs here</span><br /><NotBuilt what="lab sandbox" /></div></div>
      </div>
    </>
  );
  const SETTINGS: Array<[string, string]> = [['Models', '/models'], ['Machines', '/machines'], ['Toolbelt Library', '/toolbelt'], ['Rules', '/settings'], ['Keys (files only)', '/settings']];

  return (
    <div className="m-toolbelt" style={{ display: 'contents' }}>
      <Top>
        <b>Toolbelt Library</b><span className="chip">Scout level: E2 · sandbox, then you decide</span>
        <span style={{ flex: 1 }} /><span className="chip" style={{ color: '#ff9cf7', borderColor: 'var(--mg)' }}>— to review</span>
      </Top>
      <div className="body" style={{ minHeight: 0, gridTemplateColumns: '220px minmax(0,1fr)' }}>
        <div className="tree"><h4>SETTINGS</h4>
          {SETTINGS.map(([t, to]) => {
            const cur = to === '/toolbelt';
            return <div key={t} className={`it ${cur ? 'on' : ''}`} aria-current={cur ? 'page' : undefined} data-guide={cur ? undefined : `tl-${t.split(' ')[0].toLowerCase()}`} style={{ cursor: cur ? 'default' : 'pointer' }} onClick={cur ? undefined : () => nav(to)}>{t}</div>;
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateRows: '42px minmax(0,1fr)', minHeight: 0, minWidth: 0 }}>
          <div className="sub2">{PG.map(([k, l]) => <span key={k} className={pg === k ? 'on' : ''} data-guide={`tb-${k}`} aria-current={pg === k ? 'page' : undefined} style={pg === k ? { cursor: 'default' } : undefined} onClick={pg === k ? undefined : () => nav(`/toolbelt/${k}`)}>{l}</span>)}</div>
          <div className="pg">{{ lib: library, inbox, scout, lab }[pg]}</div>
        </div>
      </div>
    </div>
  );
}
