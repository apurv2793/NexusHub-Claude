import type { ReactNode } from 'react';

export function Panel({ title, right, children, className = '' }: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`nx-panel ${className}`}>
      {title && (
        <header className="flex items-center justify-between px-4 py-2.5 border-b border-border">
          <span className="nx-label">{title}</span>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone = 'default' }: {
  label: string;
  value: ReactNode;
  sub?: string;
  tone?: 'default' | 'ok' | 'warn' | 'bad' | 'accent';
}) {
  const colors = {
    default: 'text-foreground',
    ok: 'text-emerald-400',
    warn: 'text-amber-400',
    bad: 'text-red-400',
    accent: 'text-cyan-400',
  };
  return (
    <div>
      <div className="nx-label">{label}</div>
      <div className={`text-xl font-semibold nx-mono mt-0.5 truncate ${colors[tone]}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

const statusTone: Record<string, string> = {
  running: 'bg-cyan-400 nx-live',
  executing: 'bg-cyan-400 nx-live',
  completed: 'bg-emerald-400',
  active: 'bg-emerald-400',
  online: 'bg-emerald-400',
  reached: 'bg-emerald-400',
  passed: 'bg-emerald-400',
  pending: 'bg-zinc-500',
  queued: 'bg-zinc-500',
  paused: 'bg-amber-400',
  awaiting_input: 'bg-amber-400 nx-live',
  partial: 'bg-amber-400',
  degraded: 'bg-amber-400',
  failed: 'bg-red-400',
  cancelled: 'bg-red-400',
  offline: 'bg-red-400',
  impasse: 'bg-red-400',
  error: 'bg-red-400',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] nx-mono text-muted-foreground">
      <span className={`nx-status-dot ${statusTone[status] || 'bg-zinc-500'}`} />
      {status}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="text-center text-muted-foreground text-sm py-10 border border-dashed border-border rounded-lg">
      {children}
    </div>
  );
}

export function fmtMs(ms?: number): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function fmtTime(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
