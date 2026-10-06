import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, RefreshCw } from 'lucide-react';
import { api, type TailscaleNode } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { activeProviders, errorText, realProviders, useStudio } from '../lib/data';
import { ago, duration, nodeState, providerState } from '../lib/words';
import { Confirm, InlineError } from '../components/dialogs';
import { Measured, PageHeader, Pill } from '../components/bits';

export function Fleet() {
  const { providers, refresh, loaded, health } = useStudio();
  const fleet = realProviders(providers);
  const active = activeProviders(providers, health?.localOnly);
  const online = active.filter((p) => p.status === 'online').length;
  const [checking, setChecking] = useState(false);

  const checkAll = async () => {
    setChecking(true);
    try {
      await api.refreshProviders();
      await refresh();
      toast.success('Checked every provider');
    } catch (e) {
      toast.error(errorText(e, 'Check failed'));
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Fleet"
        summary={loaded ? `${online} of ${active.length} model providers are online${health?.localOnly ? ' (local models only — Kimi is switched off)' : ''}. Numbers shown are measured; "—" means not measured.` : 'Loading…'}
        actions={
          <>
            <Button variant="outline" onClick={() => void checkAll()} disabled={checking}>
              <RefreshCw className={checking ? 'size-4 animate-spin' : 'size-4'} /> {checking ? 'Checking…' : 'Check all'}
            </Button>
            <AddProvider />
          </>
        }
      />

      <section aria-labelledby="providers" className="mb-10">
        <h2 id="providers" className="mb-3 text-lg font-semibold">Model providers</h2>
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="hidden md:table-cell">Models</TableHead>
                <TableHead className="hidden sm:table-cell">Response time</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fleet.map((p) => {
                const off = health?.localOnly && p.type === 'kimi';
                const st = off ? { label: 'Switched off', tone: 'neutral' as const } : providerState[p.status] ?? { label: p.status, tone: 'neutral' as const };
                return (
                  <TableRow key={p.id} className={off ? 'opacity-60' : undefined}>
                    <TableCell className="whitespace-normal min-w-[12rem]">
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.type}{p.hasApiKey ? ' · key stored' : ''}</div>
                      {off ? <div className="mt-1 max-w-sm text-xs text-muted-foreground">Not used: this NexusHub runs local models only. Its seats run on {health?.brain}.</div>
                        : p.status === 'offline' && p.error && <div className="mt-1 max-w-sm text-xs text-destructive line-clamp-2">{p.error}</div>}
                    </TableCell>
                    <TableCell><Pill label={st.label} tone={st.tone} /></TableCell>
                    <TableCell className="hidden md:table-cell text-sm whitespace-normal">
                      {(p.availableModels?.length ?? 0) === 0 ? <span className="text-muted-foreground">none found</span> : (
                        <span title={p.availableModels!.join('\n')}>{p.defaultModel || p.availableModels![0]}{p.availableModels!.length > 1 ? ` +${p.availableModels!.length - 1}` : ''}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell"><Measured value={p.status === 'online' && p.latencyMs ? duration(p.latencyMs) : null} /></TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <ProviderActions id={p.id} name={p.name} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      <Machines />
    </>
  );
}

function ProviderActions({ id, name }: { id: string; name: string }) {
  const { refresh } = useStudio();
  const [busy, setBusy] = useState(false);
  return (
    <div className="inline-flex gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api.testProvider(id);
            if (r.status === 'online') toast.success(`${name} answered${r.latencyMs ? ` in ${duration(r.latencyMs)}` : ''}`);
            else toast.error(`${name} did not answer`, { description: r.error ?? r.diagnostic });
            await refresh();
          } catch (e) {
            toast.error(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Testing…' : 'Test'}
      </Button>
      <Confirm
        trigger={<Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">Remove</Button>}
        title={`Remove ${name}?`}
        description="Agents that use this provider will fail until you point them at another one. The model server itself is not touched."
        confirmLabel="Remove provider"
        onConfirm={async () => {
          try {
            await api.removeProvider(id);
            toast.success(`${name} removed`);
            await refresh();
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </div>
  );
}

function AddProvider() {
  const { refresh } = useStudio();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', type: 'ollama', baseUrl: 'http://localhost:11434', apiKey: '', defaultModel: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { provider } = await api.addProvider({ ...form, apiKey: form.apiKey || undefined, defaultModel: form.defaultModel || undefined });
      await api.testProvider(provider.id).catch(() => undefined); // check it straight away
      await refresh();
      toast.success(`${provider.name} added`);
      setOpen(false);
      setForm({ name: '', type: 'ollama', baseUrl: 'http://localhost:11434', apiKey: '', defaultModel: '' });
    } catch (e) {
      setError(errorText(e, 'Could not add the provider'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="size-4" /> Add provider</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a model provider</DialogTitle>
            <DialogDescription>
              A server that runs models (Ollama, LM Studio, or any OpenAI-compatible endpoint). For safety, NexusHub only connects to this
              machine, your Tailscale network, or hosts listed in <code>ALLOWED_PROVIDER_HOSTS</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="p-name">Name</Label>
            <Input id="p-name" required value={form.name} onChange={(e) => set('name')(e.target.value)} placeholder="Studio Mac — Ollama" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="p-type">Kind</Label>
            <Select value={form.type} onValueChange={(v) => {
              set('type')(v);
              set('baseUrl')(v === 'ollama' ? 'http://localhost:11434' : v === 'lmstudio' ? 'http://localhost:1234' : '');
            }}>
              <SelectTrigger id="p-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ollama">Ollama</SelectItem>
                <SelectItem value="lmstudio">LM Studio</SelectItem>
                <SelectItem value="custom_openai">Other (OpenAI-compatible)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="p-url">Address</Label>
            <Input id="p-url" required value={form.baseUrl} onChange={(e) => set('baseUrl')(e.target.value)} placeholder="http://100.x.y.z:11434" />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="p-model">Default model <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="p-model" value={form.defaultModel} onChange={(e) => set('defaultModel')(e.target.value)} placeholder="qwen2.5:7b" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="p-key">API key <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="p-key" type="password" autoComplete="off" value={form.apiKey} onChange={(e) => set('apiKey')(e.target.value)} />
            </div>
          </div>
          <InlineError>{error}</InlineError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.name || !form.baseUrl}>{busy ? 'Adding…' : 'Add and test'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Machines() {
  const [nodes, setNodes] = useState<TailscaleNode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      setNodes((await api.nodes()).nodes);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  useEffect(() => { void load(); }, []);

  return (
    <section aria-labelledby="machines">
      <h2 id="machines" className="mb-1 text-lg font-semibold">Machines</h2>
      <p className="mb-3 text-sm text-muted-foreground">Computers on your Tailscale network that host models. GPU load and temperature can't be read remotely, so they aren't shown.</p>
      <InlineError>{error}</InlineError>
      {nodes && nodes.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">No machines registered.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {nodes?.map((n) => {
          const st = nodeState[n.status] ?? { label: n.status, tone: 'neutral' as const };
          const vramKnown = n.vramTotalMb > 0;
          return (
            <Card key={n.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{n.name}</CardTitle>
                    <CardDescription className="font-mono text-xs">{n.tailscaleIp} · {n.os}</CardDescription>
                  </div>
                  <Pill label={st.label} tone={st.tone} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><div className="text-xs text-muted-foreground">Ping</div><Measured value={n.pingMs ? `${n.pingMs} ms` : null} /></div>
                  <div><div className="text-xs text-muted-foreground">Last seen</div>{ago(n.lastSeen)}</div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>GPU memory in use{n.gpuName && n.gpuName !== 'Unknown GPU' ? ` · ${n.gpuName}` : ''}</span>
                    <span>{vramKnown ? `${(n.vramUsedMb / 1024).toFixed(1)} of ${(n.vramTotalMb / 1024).toFixed(0)} GB` : <Measured value={null} reason="Total GPU memory not known for this machine" />}</span>
                  </div>
                  {vramKnown && <Progress value={(n.vramUsedMb / n.vramTotalMb) * 100} aria-label="GPU memory in use" />}
                </div>
                <div className="flex flex-wrap gap-1">
                  {n.hostedModels.length === 0 ? <span className="text-muted-foreground">No models listed</span> : n.hostedModels.map((m) => <Badge key={m} variant="secondary" className="font-mono text-xs">{m}</Badge>)}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === n.id}
                  onClick={async () => {
                    setBusy(n.id);
                    try {
                      await api.refreshNode(n.id);
                      toast.success(`Checked ${n.name}`);
                    } catch (e) {
                      toast.error(`${n.name} didn't answer`, { description: errorText(e) });
                    } finally {
                      setBusy(null);
                      void load();
                    }
                  }}
                >
                  <RefreshCw className={busy === n.id ? 'size-4 animate-spin' : 'size-4'} /> {busy === n.id ? 'Checking…' : 'Check now'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
