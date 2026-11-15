// One count of "machines online" for every screen (UI audit H2, 15 Nov 2026): Today, Fleet and Live used to
// disagree (3 of 4, 3 of 4 providers, 4 of 5) because each counted differently, and Kimi, switched off on
// purpose in local-only mode, was counted as down. Pure, no imports: the web app and the tests both use it.

export interface CountableProvider {
  id: string;
  name: string;
  type: string;
  status: string;
  enabled?: boolean;
}

/** online · struggling · down · not checked yet · switched off (on purpose, never a failure). */
export type MachineState = 'online' | 'struggling' | 'down' | 'not_checked' | 'switched_off';

export interface MachineRow {
  id: string;
  name: string;
  state: MachineState;
  /** Why it is switched off: 'local_only' (Kimi while NexusHub runs local models only) or 'disabled'. */
  offBecause?: 'local_only' | 'disabled';
}

export interface MachineCount {
  rows: MachineRow[];
  /** Machines that count: everything except the simulator and anything switched off. */
  counted: number;
  online: number;
  down: MachineRow[];
  switchedOff: MachineRow[];
}

/** The simulator is not a machine; it never appears in the count. */
export const isSimulator = (p: Pick<CountableProvider, 'type'>) => p.type === 'simulation';

export function machineState(p: CountableProvider, localOnly?: boolean): MachineRow {
  if (localOnly && p.type === 'kimi') return { id: p.id, name: p.name, state: 'switched_off', offBecause: 'local_only' };
  if (p.enabled === false) return { id: p.id, name: p.name, state: 'switched_off', offBecause: 'disabled' };
  const state: MachineState =
    p.status === 'online' ? 'online' : p.status === 'degraded' ? 'struggling' : p.status === 'offline' ? 'down' : 'not_checked';
  return { id: p.id, name: p.name, state };
}

export function countMachines(providers: CountableProvider[], localOnly?: boolean): MachineCount {
  const rows = providers.filter((p) => !isSimulator(p)).map((p) => machineState(p, localOnly));
  const live = rows.filter((r) => r.state !== 'switched_off');
  return {
    rows,
    counted: live.length,
    online: live.filter((r) => r.state === 'online').length,
    down: live.filter((r) => r.state === 'down' || r.state === 'struggling'),
    switchedOff: rows.filter((r) => r.state === 'switched_off'),
  };
}
