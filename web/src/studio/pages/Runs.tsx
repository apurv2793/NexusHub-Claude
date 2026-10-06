import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useStudio } from '../lib/data';
import { ago, runState } from '../lib/words';
import { PageHeader, Pill, Score } from '../components/bits';

const FILTERS: Record<string, { label: string; match: (s: string) => boolean }> = {
  all: { label: 'All', match: () => true },
  live: { label: 'Running', match: (s) => s === 'running' },
  needs: { label: 'Needs you', match: (s) => s === 'awaiting_input' },
  done: { label: 'Finished', match: (s) => s === 'completed' },
  problems: { label: 'Failed / stopped', match: (s) => s === 'failed' || s === 'cancelled' },
};

export function Runs() {
  const { workflows, loaded } = useStudio();
  // Filter and search live in the URL, so a filtered list can be bookmarked.
  const [params, setParams] = useSearchParams();
  const filter = FILTERS[params.get('show') ?? 'all'] ? (params.get('show') ?? 'all') : 'all';
  const [q, setQ] = useState('');

  // Gateway-dispatched clones (wf-exec-*) belong to the APIs screen, not here.
  const mine = useMemo(() => workflows.filter((w) => !w.id.startsWith('wf-exec-')), [workflows]);
  const shown = mine
    .filter((w) => FILTERS[filter].match(w.status))
    .filter((w) => !q || `${w.title} ${w.taskDescription}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <>
      <PageHeader title="Debates" summary="Every question you've put to a panel, newest first." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={filter} onValueChange={(v) => setParams(v === 'all' ? {} : { show: v })}>
          <TabsList className="flex-wrap h-auto">
            {Object.entries(FILTERS).map(([k, f]) => (
              <TabsTrigger key={k} value={k}>
                {f.label} <span className="ml-1 text-muted-foreground">{mine.filter((w) => f.match(w.status)).length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input aria-label="Search debates" placeholder="Search questions" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {!loaded ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          {q ? 'No debate matches that search.' : 'Nothing here yet.'} <Link to="/studio" className="underline">Ask a new question</Link>
        </p>
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Question</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="hidden md:table-cell">Agreement</TableHead>
                <TableHead className="hidden sm:table-cell text-right">Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((w) => {
                const st = runState[w.status] ?? { label: w.status, tone: 'neutral' as const };
                return (
                  <TableRow key={w.id} className="cursor-pointer">
                    <TableCell className="max-w-0 w-full whitespace-normal">
                      <Link to={`/studio/runs/${w.id}`} className="block truncate font-medium hover:underline">{w.title}</Link>
                      <span className="text-xs text-muted-foreground">{w.agents.length} agents · {w.maxRounds} rounds{w.dryRun ? ' · practice' : ''}</span>
                    </TableCell>
                    <TableCell><Pill label={st.label} tone={st.tone} /></TableCell>
                    <TableCell className="hidden md:table-cell">
                      {w.consensusReport ? <Score value={w.consensusReport.finalScore} source={w.consensusReport.scoringSource} /> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-right text-sm text-muted-foreground whitespace-nowrap">{ago(w.updatedAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
