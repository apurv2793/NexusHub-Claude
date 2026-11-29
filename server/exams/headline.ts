/** One headline number per exam kind, for tables and the Today page (pure: no state). */
export function headlineFor(kind: string | undefined, s: Record<string, any> | null): { name: string; value: number | null } {
  if (kind === 'strategy-format' || kind === 'recipe-format') return { name: 'passes Manifold checks', value: s?.passAll ?? null };
  if (kind === 'yes-no') return { name: 'accuracy', value: s?.accuracy ?? null };
  if (kind === 'manifold-supervisor') return { name: 'passes Manifold checks', value: s?.passAll ?? null };
  if (kind === 'heartbeat') return { name: 'passes heartbeat checks', value: s?.passAll ?? null };
  if (kind === 'checker') return { name: 'passes checker cases', value: s?.passAll ?? null };
  if (kind === 'label') return { name: 'balanced accuracy', value: s?.balancedAccuracy ?? null };
  if (kind === 'code-static') return { name: 'compiles + passes house rules & spec', value: s?.passAll ?? null };
  if (kind === 'code-ts') return { name: 'type-checks + engine rules + behaviour', value: s?.passAll ?? null };
  if (kind === 'rated') return { name: 'good matched + mistakes avoided', value: s?.passAll ?? null };
  return { name: 'signed off', value: s?.signedOff ?? null };
}
