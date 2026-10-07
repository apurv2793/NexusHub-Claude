import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  api,
  type Health,
  type Provider,
  type PublishedApi,
  type SystemMonitor,
  type Template,
  type Workflow,
} from '@/lib/api';

// One shared, polled snapshot of the backend for every Studio screen.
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

const Ctx = createContext<StudioData | null>(null);

export function useStudio(): StudioData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStudio outside <StudioDataProvider>');
  return v;
}

export function StudioDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<StudioData, 'refresh'>>({
    health: null, monitor: null, workflows: [], templates: [], providers: [], apis: [], loaded: false, failures: [],
  });
  const busy = useRef(false);
  const queued = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) {
      queued.current = true;
      return;
    }
    busy.current = true;
    try {
      const calls = {
        health: api.health(),
        monitor: api.monitor(),
        workflows: api.workflows(),
        templates: api.templates(),
        providers: api.providers(),
        apis: api.publishedApis(),
      };
      const names = Object.keys(calls) as Array<keyof typeof calls>;
      const results = await Promise.allSettled(Object.values(calls));
      setState((prev) => {
        const next = { ...prev, loaded: true, failures: [] as string[] };
        results.forEach((r, i) => {
          const name = names[i];
          if (r.status === 'rejected') {
            next.failures.push(name);
            return;
          }
          const v = r.value as any;
          if (name === 'health') next.health = v;
          else if (name === 'monitor') next.monitor = v;
          else if (name === 'workflows') next.workflows = v.workflows;
          else if (name === 'templates') next.templates = v.templates;
          else if (name === 'providers') next.providers = v.providers;
          else if (name === 'apis') next.apis = v.apis;
        });
        return next;
      });
    } finally {
      busy.current = false;
      if (queued.current) {
        queued.current = false;
        void refresh();
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const tick = () => { if (!document.hidden) void refresh(); };
    const t = setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  return <Ctx.Provider value={{ ...state, refresh }}>{children}</Ctx.Provider>;
}

/** Real inference providers (the simulator is not part of "the fleet"). */
export const realProviders = (ps: Provider[]) => ps.filter((p) => p.type !== 'simulation');

/** Providers that count toward "online" — Kimi doesn't when it's switched off. */
export const activeProviders = (ps: Provider[], localOnly?: boolean) =>
  realProviders(ps).filter((p) => !(localOnly && p.type === 'kimi'));

export function errorText(e: unknown, fallback = 'Something went wrong'): string {
  return e instanceof Error ? e.message : fallback;
}
