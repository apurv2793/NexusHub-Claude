import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { StudioCtx, type StudioData } from './data';

export function StudioDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<StudioData, 'refresh'>>({
    health: null, monitor: null, workflows: [], templates: [], providers: [], apis: [], loaded: false, failures: [],
  });
  const busy = useRef(false);
  const queued = useRef(false);

  // Never overlap two refreshes: a request that arrives mid-flight is queued and run once more afterwards.
  const refresh = useCallback(async () => {
    if (busy.current) {
      queued.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        queued.current = false;
        const [health, monitor, workflows, templates, providers, apis] = await Promise.allSettled([
          api.health(), api.monitor(), api.workflows(), api.templates(), api.providers(), api.publishedApis(),
        ]);
        const failures = Object.entries({ health, monitor, workflows, templates, providers, apis })
          .filter(([, r]) => r.status === 'rejected')
          .map(([name]) => name);
        setState((prev) => ({
          ...prev,
          loaded: true,
          failures,
          ...(health.status === 'fulfilled' ? { health: health.value } : {}),
          ...(monitor.status === 'fulfilled' ? { monitor: monitor.value } : {}),
          ...(workflows.status === 'fulfilled' ? { workflows: workflows.value.workflows } : {}),
          ...(templates.status === 'fulfilled' ? { templates: templates.value.templates } : {}),
          ...(providers.status === 'fulfilled' ? { providers: providers.value.providers } : {}),
          ...(apis.status === 'fulfilled' ? { apis: apis.value.apis } : {}),
        }));
      } while (queued.current);
    } finally {
      busy.current = false;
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

  return <StudioCtx.Provider value={{ ...state, refresh }}>{children}</StudioCtx.Provider>;
}
