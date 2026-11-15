import { useEffect, useState } from 'react';
import { api, type LiveGroup, type LiveMetrics, type LiveWindow } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, useMachineCount, useStudio } from '../lib/data';
import { ago, dateTimeUae, duration, failWord, machineName, machinesSentence, machineWord, switchedOffWhy } from '../lib/words';
import { InlineError } from '../components/dialogs';
import { Measured, Named, PageHeader, Pill, Stat } from '../components/bits';

// Live dashboard (owner, 25 Oct): what the model services did in the last hour and day, the machines, what is
// running now and the last backup. Refreshes every 15 s; every number comes from NexusHub's timing log.
function failures(w: LiveWindow): string {
  const parts = Object.entries(w.failures).map(([k, n]) => `${n} ${failWord[k] ?? k}`);
  return parts.length ? parts.join(', ') : 'none';
}

function Rows({ rows, label, names }: { rows: LiveGroup[]; label: string; names?: Record<string, string> }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No calls in this window.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{label}</TableHead>
          <TableHead className="text-right">Calls</TableHead>
          <TableHead className="text-right">Answered</TableHead>
          <TableHead className="hidden sm:table-cell">Failures</TableHead>
          <TableHead className="text-right">Typical time</TableHead>
          <TableHead className="hidden md:table-cell text-right">Slow (95%)</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell className="whitespace-normal"><Named name={names?.[r.key] ?? r.key} id={names?.[r.key] ? r.key : null} /></TableCell>
            <TableCell className="text-right tabular-nums">{r.calls}</TableCell>
            <TableCell className="text-right tabular-nums">{r.ok}</TableCell>
            <TableCell className="hidden sm:table-cell">
              {r.calls === r.ok ? <Pill tone="good" label="none" /> : <Pill tone="bad" label={failures(r)} />}
            </TableCell>
            <TableCell className="text-right"><Measured value={r.p50Ms != null ? duration(r.p50Ms) : null} reason="No answered calls in this window" /></TableCell>
            <TableCell className="hidden md:table-cell text-right"><Measured value={r.p95Ms != null ? duration(r.p95Ms) : null} reason="No answered calls in this window" /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function Live() {
  const count = useMachineCount();
  const { providers } = useStudio();
  const latency = Object.fromEntries(providers.map((p) => [p.id, p.latencyMs ?? null]));
  const [m, setM] = useState<LiveMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const load = () => api.liveMetrics().then((d) => { setM(d); setError(null); }).catch((e) => setError(errorText(e)));
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);

  if (error && !m) return <InlineError>{error}</InlineError>;
  if (!m) return <div className="space-y-3"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64" /></div>;

  const h = m.hour.total;
  const d = m.day.total;
  return (
    <>
      <PageHeader
        title="Live"
        summary={`What NexusHub's model services did in the last hour and day. Refreshes every 15 seconds; updated ${ago(m.generatedAt)}. Every number is measured; "—" means no calls to measure.`}
      />
      {error && <InlineError>{error} (showing the last numbers received)</InlineError>}
      <div className="space-y-6">
        <Card>
          <CardContent className="grid grid-cols-2 gap-5 pt-6 md:grid-cols-4">
            <Stat label="Calls, last hour" hint={`${h.ok} answered`}>{h.calls}</Stat>
            <Stat label="Failures, last 24 h" hint={failures(d)}>{d.calls - d.ok}</Stat>
            <Stat label="Machines online" hint={count.down.length ? `not answering: ${count.down.map((x) => machineName[x.id] ?? x.name).join(', ')}` : count.switchedOff.length ? `${count.switchedOff.length} switched off on purpose` : 'all online'}>{`${count.online} of ${count.counted}`}</Stat>
            <Stat label="Running now" hint={m.busy.draining ? 'restarting for an update' : undefined}>
              {`${m.busy.serviceCalls} calls · ${m.busy.debates} debates · ${m.busy.exams} exams`}
            </Stat>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Services, last hour</CardTitle>
            <CardDescription>Each service other systems call by name (Manifold, Greyspace).</CardDescription>
          </CardHeader>
          <CardContent><Rows rows={m.hour.byService} label="Service" names={m.names?.services} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Services, last 24 hours</CardTitle>
          </CardHeader>
          <CardContent><Rows rows={m.day.byService} label="Service" names={m.names?.services} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Models, last 24 hours</CardTitle>
            <CardDescription>Which model answered, across all services.</CardDescription>
          </CardHeader>
          <CardContent><Rows rows={m.day.byModel} label="Model" names={m.names?.models} /></CardContent>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Machines</CardTitle>
              <CardDescription>{machinesSentence(count)}. Counted the same way as on Today and Fleet.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {count.rows.map((x) => {
                const lat = latency[x.id];
                const st = machineWord[x.state];
                return (
                  <div key={x.id} className="flex items-center justify-between gap-3">
                    <span className="truncate" title={x.state === 'switched_off' ? switchedOffWhy(x.offBecause) : x.name}>{machineName[x.id] ?? x.name}</span>
                    <span className="flex items-center gap-2">
                      {x.state !== 'switched_off' && <Measured value={x.state === 'online' && lat ? duration(lat) : null} reason="No answer time measured" />}
                      <Pill tone={st.tone} label={st.label} />
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-lg">Backup</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Pill tone={m.backup.at && m.backup.at.slice(0, 10) === new Date().toLocaleDateString('en-CA') ? 'good' : 'attention'} label={m.backup.at ? `Last good backup ${dateTimeUae(m.backup.at.replace(' ', 'T'))}` : 'No good backup found'} />
              </div>
              {m.backup.line && <p className="font-mono text-xs text-muted-foreground break-words">{m.backup.line}</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
