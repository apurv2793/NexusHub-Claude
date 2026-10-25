import { useEffect, useState } from 'react';
import { api, type LiveGroup, type LiveMetrics, type LiveWindow } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText } from '../lib/data';
import { ago, duration } from '../lib/words';
import { InlineError } from '../components/dialogs';
import { Measured, PageHeader, Pill, Stat } from '../components/bits';

// Live dashboard (owner, 25 Oct): what the model services did in the last hour and day, the machines, what is
// running now and the last backup. Refreshes every 15 s; every number comes from NexusHub's timing log.
const failText: Record<string, string> = {
  unavailable: 'no machine free', timeout: 'took too long', error: 'error', bad_json: 'bad answer format', inconsistent: 'answer contradicted itself',
};

function failures(w: LiveWindow): string {
  const parts = Object.entries(w.failures).map(([k, n]) => `${n} ${failText[k] ?? k}`);
  return parts.length ? parts.join(', ') : 'none';
}

function Rows({ rows, label }: { rows: LiveGroup[]; label: string }) {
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
            <TableCell className="font-mono text-xs">{r.key}</TableCell>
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
  const down = m.machines.filter((x) => x.status !== 'online');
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
            <Stat label="Machines" hint={down.length ? `down: ${down.map((x) => x.name).join(', ')}` : 'all online'}>{`${m.machines.length - down.length} of ${m.machines.length}`}</Stat>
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
          <CardContent><Rows rows={m.hour.byService} label="Service" /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Services, last 24 hours</CardTitle>
          </CardHeader>
          <CardContent><Rows rows={m.day.byService} label="Service" /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Models, last 24 hours</CardTitle>
            <CardDescription>Which model answered, across all services.</CardDescription>
          </CardHeader>
          <CardContent><Rows rows={m.day.byModel} label="Model" /></CardContent>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-lg">Machines</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {m.machines.map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-3">
                  <span className="truncate">{x.name}</span>
                  <span className="flex items-center gap-2">
                    <Measured value={x.status === 'online' && x.latencyMs ? duration(x.latencyMs) : null} reason="No answer time measured" />
                    <Pill tone={x.status === 'online' ? 'good' : 'bad'} label={x.status === 'online' ? 'Online' : 'Offline'} />
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-lg">Backup</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Pill tone={m.backup.at && m.backup.at.slice(0, 10) === new Date().toLocaleDateString('en-CA') ? 'good' : 'attention'} label={m.backup.at ? `Last good backup ${m.backup.at}` : 'No good backup found'} />
              </div>
              {m.backup.line && <p className="font-mono text-xs text-muted-foreground break-words">{m.backup.line}</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
