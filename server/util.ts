import crypto from 'crypto';

/**
 * Collision-proof entity id: `<prefix>-<uuidv4>`.
 * Replaces Date.now()+Math.random() ids, which collide under burst creation
 * (gateway dispatch, batch fan-out) and are guessable.
 */
export function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/**
 * Copy only whitelisted keys from an untrusted object (request body, LLM
 * output). Update routes use this instead of spreading the body, so callers
 * cannot overwrite protected fields such as id, key hashes, or counters.
 */
export function pick<T extends object>(src: unknown, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  if (!src || typeof src !== 'object') return out;
  for (const k of keys) {
    const v = (src as any)[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}
