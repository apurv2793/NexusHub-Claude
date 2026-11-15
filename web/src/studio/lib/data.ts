import { createContext, useContext } from 'react';
import type { Health, Provider, PublishedApi, SystemMonitor, Template, Workflow } from '@/lib/api';
import { countMachines, type MachineCount } from '../../../../shared/machines.ts';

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

/**
 * "Machines online", counted the same way on every screen (UI audit H2): Today, Fleet and Live all call this.
 * Kimi in local-only mode and providers switched off on purpose show as "switched off", never as down.
 */
export function useMachineCount(): MachineCount & { loaded: boolean } {
  const { providers, health, loaded } = useStudio();
  return { ...countMachines(providers, health?.localOnly), loaded };
}

export function errorText(e: unknown, fallback = 'Something went wrong'): string {
  return e instanceof Error ? e.message : fallback;
}
