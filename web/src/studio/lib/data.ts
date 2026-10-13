import { createContext, useContext } from 'react';
import type { Health, Provider, PublishedApi, SystemMonitor, Template, Workflow } from '@/lib/api';

// One shared, polled snapshot of the backend for every Studio screen (filled by StudioDataProvider).
// allSettled: a failing endpoint leaves its slice stale instead of blanking
// the page; `failures` lists which ones failed so the shell can say so.

export interface StudioData {
  health: Health | null;
  monitor: SystemMonitor | null;
  workflows: Workflow[];
  templates: Template[];
  providers: Provider[];
  apis: PublishedApi[];
  loaded: boolean;
  failures: string[];
  refresh: () => Promise<void>;
}

export const StudioCtx = createContext<StudioData | null>(null);

export function useStudio(): StudioData {
  const v = useContext(StudioCtx);
  if (!v) throw new Error('useStudio outside <StudioDataProvider>');
  return v;
}

/** Real inference providers (the simulator is not part of "the fleet"). */
export const realProviders = (ps: Provider[]) => ps.filter((p) => p.type !== 'simulation');

/** Providers that count toward "online" — Kimi doesn't when it's switched off. */
export const activeProviders = (ps: Provider[], localOnly?: boolean) =>
  realProviders(ps).filter((p) => !(localOnly && p.type === 'kimi'));

export function errorText(e: unknown, fallback = 'Something went wrong'): string {
  return e instanceof Error ? e.message : fallback;
}
