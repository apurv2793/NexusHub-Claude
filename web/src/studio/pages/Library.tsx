import { Link } from 'react-router';
import { Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useStudio } from '../lib/data';
import { plural, protocolName } from '../lib/words';
import { PageHeader } from '../components/bits';

export function Library() {
  const { templates, loaded, health } = useStudio();
  const sorted = [...templates].sort((a, b) => (b.stats?.usageCount ?? 0) - (a.stats?.usageCount ?? 0));
  return (
    <>
      <PageHeader
        title="Panels"
        summary="Ready-made groups of agents, each set up for a kind of question. Edit or create panels in the old Control Room (/legacy) for now."
      />
      {!loaded ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sorted.map((t) => {
            const used = t.stats?.usageCount ?? 0;
            const reached = t.stats?.successCount ?? 0;
            return (
              <Card key={t.id} className="flex flex-col">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="text-base">{t.title}</CardTitle>
                    {t.isBuiltIn && <Badge variant="secondary">Built in</Badge>}
                  </div>
                  <CardDescription className="line-clamp-3">{t.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex-1 space-y-3 text-sm">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                    <span className="flex items-center gap-1"><Users className="size-4" /> {plural(t.agents.length, 'agent')}</span>
                    <span>{protocolName[t.protocol] ?? t.protocol}</span>
                    <span>up to {t.defaultRounds ?? 3} rounds</span>
                    <span>aims for {t.consensusThreshold ?? 80}% agreement</span>
                    {t.humanInLoop && <span>may ask you questions</span>}
                  </div>
                  <p>
                    {used === 0
                      ? <span className="text-muted-foreground">Not used yet — no track record.</span>
                      : <>Used {plural(used, 'time')}; reached agreement in {reached} · average agreement {Math.round(t.stats?.avgConsensusScore ?? 0)}%.</>}
                  </p>
                  <p className="text-muted-foreground">{t.agents.map((a) => a.name).join(' · ')}</p>
                  {health?.localOnly && t.agents.some((a) => a.providerId === 'kimi-cloud') && (
                    <p className="text-xs text-muted-foreground">Kimi is switched off here: its seat runs on {health.brain}.</p>
                  )}
                </CardContent>
                <CardFooter>
                  <Button asChild variant="outline" size="sm"><Link to={`/?panel=${encodeURIComponent(t.id)}`}>Use this panel</Link></Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
