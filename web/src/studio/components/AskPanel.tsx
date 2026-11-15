import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { errorText, useStudio } from '../lib/data';
import { plural } from '../lib/words';
import { InlineError } from './dialogs';

/** "Ask the panel", now a button on Today that opens the form (it opens by itself for a ?panel= link from Panels). */
export function AskPanelButton() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.has('panel'));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o && params.has('panel')) setParams((p) => { p.delete('panel'); return p; }, { replace: true });
      }}
    >
      <DialogTrigger asChild>
        <Button><Sparkles className="size-4" /> Ask the panel</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" /> Ask the panel</DialogTitle>
          <DialogDescription>Describe the problem. A panel of AI agents debates it in rounds and comes back with an answer and how much they agree.</DialogDescription>
        </DialogHeader>
        <AskForm initialPanel={params.get('panel') ?? ''} />
      </DialogContent>
    </Dialog>
  );
}

function AskForm({ initialPanel }: { initialPanel: string }) {
  const { templates, refresh } = useStudio();
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  const [picked, setTemplateId] = useState<string>(initialPanel);
  const [practice, setPractice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sorted = useMemo(() => [...templates].sort((a, b) => (b.stats?.usageCount ?? 0) - (a.stats?.usageCount ?? 0)), [templates]);
  // Nothing picked yet → the most-used panel (derived, so it follows the list as it loads).
  const templateId = picked || sorted[0]?.id || '';
  const chosen = templates.find((t) => t.id === templateId);

  const start = async () => {
    if (!question.trim() || !templateId) return;
    setBusy(true);
    setError(null);
    try {
      const { workflow } = await api.instantiateTemplate(templateId, {
        taskDescription: question.trim(),
        title: question.trim().slice(0, 90),
        autoStart: true,
        dryRun: practice,
      });
      toast.success('Debate started');
      void refresh();
      navigate(`/runs/${workflow.id}`);
    } catch (e) {
      setError(errorText(e, 'Could not start the debate'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void start(); }}>
      <div className="grid gap-2">
        <Label htmlFor="ask-question">Your question</Label>
        <Textarea
          id="ask-question"
          rows={4}
          autoFocus
          placeholder="e.g. Should we move our nightly reports from a cron job to an event queue? We have 3 engineers and 40k events a day."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start(); }}
        />
      </div>
      <div className="grid gap-2 min-w-0">
        <Label htmlFor="ask-panel">Panel</Label>
        <Select value={templateId} onValueChange={setTemplateId}>
          <SelectTrigger id="ask-panel" className="w-full"><SelectValue placeholder="Choose a panel" /></SelectTrigger>
          <SelectContent>
            {sorted.map((t) => (
              <SelectItem key={t.id} value={t.id}>{t.title} · {plural(t.agents.length, 'agent')}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {chosen && <p className="text-sm text-muted-foreground line-clamp-2">{chosen.description}</p>}
      </div>
      <div className="flex items-center gap-2">
        <Switch id="ask-practice" checked={practice} onCheckedChange={setPractice} />
        <Label htmlFor="ask-practice" className="font-normal">Practice run <span className="text-muted-foreground">(no real models)</span></Label>
      </div>
      <InlineError>{error}</InlineError>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || !question.trim() || !templateId}>
          {busy ? 'Starting…' : 'Start debate'}
        </Button>
        <span className="hidden text-xs text-muted-foreground sm:inline">⌘/Ctrl + Enter</span>
      </div>
    </form>
  );
}
