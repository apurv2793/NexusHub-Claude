import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { api, type ModelPlatform } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, useStudio } from '../lib/data';
import { InlineError } from '../components/dialogs';
import { PageHeader, Pill } from '../components/bits';
import type { Tone } from '../lib/words';
import { ExamBoardSection, ModelRegister } from './ModelsBoard';

const stageTone: Record<string, Tone> = { live: 'good', canary: 'attention', shadow: 'live', planned: 'neutral' };

/** Where each use case's model runs, in plain words. */
function host(provider: string, names: Record<string, string>) {
  return names[provider] ?? provider;
}

export function Models() {
  const { providers } = useStudio();
  const [data, setData] = useState<ModelPlatform | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.modelPlatform().then(setData).catch((e) => setError(errorText(e)));
  }, []);
  const names = Object.fromEntries(providers.map((p) => [p.id, p.name]));
  names.laya = 'Laya referee (Mac)';
  names['laya-heads'] = 'Laya head server (Mac)';

  if (error) return <InlineError>{error}</InlineError>;
  if (!data) return <div className="space-y-3"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64" /></div>;

  const seats = data.deployments.filter((d) => d.key.startsWith('seat.'));
  const useCases = data.deployments.filter((d) => !d.key.startsWith('seat.'));
  const byProduct = new Map<string, typeof useCases>();
  for (const d of useCases) {
    const product = data.useCases[d.useCase ?? d.key]?.product ?? 'Other';
    byProduct.set(product, [...(byProduct.get(product) ?? []), d]);
  }

  const row = (d: ModelPlatform['deployments'][number], label: string, sub?: string) => (
    <TableRow key={d.key}>
      <TableCell className="whitespace-normal min-w-[14rem]">
        <div className="font-medium">{label}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </TableCell>
      <TableCell className="whitespace-normal">
        {d.serving ? (
          <>
            <div className="font-mono text-xs">{d.serving.model}</div>
            <div className="text-xs text-muted-foreground">{host(d.serving.provider, names)}</div>
            {d.serving.usedFallback && <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">Fallback in use — {d.serving.reason}</div>}
          </>
        ) : d.primary ? (
          <>
            <div className="font-mono text-xs">{d.primary.model}</div>
            <div className="text-xs text-muted-foreground">{host(d.primary.provider, names)}</div>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">Not chosen yet</span>
        )}
        {d.problem && <div className="mt-1 text-xs text-destructive">{d.problem}</div>}
      </TableCell>
      <TableCell><Pill label={d.stage} tone={stageTone[d.stage] ?? 'neutral'} /></TableCell>
      <TableCell className="whitespace-normal text-xs text-muted-foreground max-w-[22rem]">
        {d.roleLock && <div className="mb-1 flex items-center gap-1 text-foreground"><Lock className="size-3" /> Locked to {d.roleLock.join(', ')}</div>}
        {d.layer_plan && <div>Planned layer: {d.layer_plan}</div>}
        {d.candidates?.map((c, i) => <div key={i}>Candidate ({c.stage}): {c.model}{c.modeTag ? ` · mode ${c.modeTag}` : ''}{c.notes ? ` — ${c.notes}` : ''}</div>)}
        {d.fallbacks && d.fallbacks.length > 0 && <div>Fallback: {d.fallbacks.map((f) => f.model).join(' → ')}</div>}
        {d.notes && <div>{d.notes}</div>}
      </TableCell>
    </TableRow>
  );

  const head = (
    <TableHeader>
      <TableRow>
        <TableHead>Job</TableHead>
        <TableHead>Served by</TableHead>
        <TableHead>Stage</TableHead>
        <TableHead>Notes</TableHead>
      </TableRow>
    </TableHeader>
  );

  return (
    <>
      <PageHeader
        title="Models"
        summary="Every model, how it scores on each job's exam, and which model does each job on which machine. Changing a job's model is your decision — it's made in the model registry, never automatically."
      />
      <div className="space-y-8">
        <ModelRegister />
        <ExamBoardSection />
        {[...byProduct.entries()].map(([product, ds]) => (
          <section key={product} aria-labelledby={`p-${product}`}>
            <h2 id={`p-${product}`} className="mb-3 text-lg font-semibold">{product}</h2>
            <div className="rounded-lg border bg-card">
              <Table>
                {head}
                <TableBody>{ds.map((d) => row(d, data.useCases[d.useCase ?? d.key]?.description ?? d.key, d.useCase ?? d.key))}</TableBody>
              </Table>
            </div>
          </section>
        ))}

        <section aria-labelledby="seats">
          <h2 id="seats" className="mb-1 text-lg font-semibold">Panel seats</h2>
          <p className="mb-3 text-sm text-muted-foreground">Debate panels name a seat; the seat decides the model. A fallback is only used when the main model's machine is offline, and the debate log says so.</p>
          <div className="rounded-lg border bg-card">
            <Table>
              {head}
              <TableBody>{seats.map((d) => row(d, d.key.replace('seat.', '').replace(/^./, (c) => c.toUpperCase()) + ' seat'))}</TableBody>
            </Table>
          </div>
        </section>

        <section aria-labelledby="layers">
          <h2 id="layers" className="mb-3 text-lg font-semibold">Trained layers</h2>
          {data.trainedLayers.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">None yet. The first one (the referee's endorsement check) is waiting on your spot-check of its training data.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {data.trainedLayers.map((l) => (
                <Card key={`${l.useCase}/${l.version}`}>
                  <CardHeader>
                    <CardTitle className="text-base">{l.useCase}</CardTitle>
                    <CardDescription>{l.version}{l.bytes ? ` · ${(l.bytes / 1e6).toFixed(0)} MB` : ''}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2 text-sm">
                    <Badge variant="secondary">data: {l.dataQuality ?? 'unknown'}</Badge>
                    <Pill label={l.gate ? (l.gate.passed ? 'passed evaluation' : 'failed evaluation') : 'not evaluated'} tone={l.gate ? (l.gate.passed ? 'good' : 'bad') : 'neutral'} />
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="locks">
          <h2 id="locks" className="mb-3 text-lg font-semibold">Role locks</h2>
          <ul className="space-y-2 text-sm">
            {Object.entries(data.roleLocks).map(([id, l]) => (
              <li key={id} className="flex items-start gap-2"><Lock className="mt-0.5 size-4 shrink-0" /><span><span className="font-mono">{id}</span> — {l.label}. Only allowed for: {l.roleLock.join(', ')}.</span></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
