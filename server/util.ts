import crypto from 'crypto';

/**
 * Collision-proof entity id: `<prefix>-<uuidv4>`.
 * Replaces Date.now()+Math.random() ids, which collide under burst creation
 * (gateway dispatch, batch fan-out) and are guessable.
 */
export function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
