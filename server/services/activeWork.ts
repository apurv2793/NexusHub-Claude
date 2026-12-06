// What each machine is doing right now (UI audit H1): the model-service and doorway calls in flight, with the
// machine and model serving each one. In memory only; a call is listed from the moment its model is chosen
// until it ends. Read by GET /api/v1/today. Never holds call text.

export interface ActiveCall {
  id: string;
  service: string;
  provider: string;
  model: string;
  startedAt: string;
}

const calls = new Map<string, ActiveCall>();
let seq = 0;

export function beginCall(service: string, provider: string, model: string): string {
  const id = `call-${++seq}`;
  calls.set(id, { id, service, provider, model, startedAt: new Date().toISOString() });
  return id;
}

const ended: Array<() => void> = [];
/** Called whenever a call ends (the machine lines start a waiting chat turn at once: products go first). */
export const onCallEnd = (f: () => void) => { ended.push(f); };
export function endCall(id: string): void {
  calls.delete(id);
  for (const f of ended) f();
}

export const activeCalls = (): ActiveCall[] => [...calls.values()];
