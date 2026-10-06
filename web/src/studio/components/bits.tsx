import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { sourceOf, type Tone } from '../lib/words';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  live: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30',
  attention: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  good: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  bad: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
};

const dotClass: Record<Tone, string> = {
  neutral: 'bg-muted-foreground/60',
  live: 'bg-sky-500 animate-pulse',
  attention: 'bg-amber-500 animate-pulse',
  good: 'bg-emerald-500',
  bad: 'bg-red-500',
};

/** State as a word + colour (never colour alone). */
export function Pill({ label, tone, className }: { label: string; tone: Tone; className?: string }) {
  return (
    <Badge variant="outline" className={cn('gap-1.5 font-medium', toneClass[tone], className)}>
      <span aria-hidden className={cn('size-1.5 rounded-full', dotClass[tone])} />
      {label}
    </Badge>
  );
}

/** A number only if it was actually measured; otherwise an honest dash. */
export function Measured({ value, reason = 'Not measured yet' }: { value: ReactNode | null | undefined; reason?: string }) {
  if (value === null || value === undefined || value === '' || value === 0) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="text-muted-foreground underline decoration-dotted underline-offset-4 cursor-help" aria-label={reason}>
            —
          </span>
        </TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    );
  }
  return <>{value}</>;
}

/** Agreement score with who measured it — the honesty contract, made visible. */
export function Score({ value, source, size = 'md' }: { value?: number | null; source?: string; size?: 'md' | 'lg' }) {
  const src = sourceOf(source);
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className={cn('font-semibold tabular-nums', size === 'lg' ? 'text-3xl' : 'text-base')}>
        {src.measured && value != null ? `${Math.round(value)}%` : '—'}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="text-xs text-muted-foreground underline decoration-dotted underline-offset-4 cursor-help">
            {src.short}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{src.long}</TooltipContent>
      </Tooltip>
    </span>
  );
}

export function PageHeader({ title, summary, actions }: { title: string; summary?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {summary && <p className="mt-1 text-[15px] text-muted-foreground">{summary}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-4" /> : <Copy className="size-4" />}
      {done ? 'Copied' : label}
    </Button>
  );
}

export function Stat({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums truncate">{children}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
