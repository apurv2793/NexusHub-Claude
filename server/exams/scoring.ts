// Exam scoring (docs/TRAINING-PLAN.md §4, STRATEGY.md phase 1). Pure functions only — no
// state import — so tests load this file directly.

// ---------------------------------------------------------------- strategy format (Manifold V2–V5)
// Mirrors manifold-claude app/shared/contracts/strategySchema.ts (zod, .strict()) and the
// verified-call spec nexushub_verified_strategy_call.v1. V6 (saved by Manifold) is Manifold's.

const INDICATORS = ['CLOSE', 'SMA', 'EMA', 'RSI'];
const COMPARATORS = ['>', '<', '>=', '<=', 'crossesAbove', 'crossesBelow'];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).every((k) => allowed.includes(k));
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

function operandOk(o: unknown): boolean {
  if (!isObj(o)) return false;
  if ('value' in o) return onlyKeys(o, ['value']) && num(o.value);
  if (!onlyKeys(o, ['indicator', 'period']) || !INDICATORS.includes(o.indicator as string)) return false;
  return o.period === undefined || (Number.isInteger(o.period) && (o.period as number) >= 1 && (o.period as number) <= 250);
}

function ruleOk(r: unknown, depth = 0): boolean {
  if (!isObj(r) || depth > 20) return false;
  if ('all' in r || 'any' in r) {
    const key = 'all' in r ? 'all' : 'any';
    const list = r[key];
    return onlyKeys(r, [key]) && Array.isArray(list) && list.length >= 1 && list.every((x) => ruleOk(x, depth + 1));
  }
  return onlyKeys(r, ['left', 'op', 'right']) && operandOk(r.left) && COMPARATORS.includes(r.op as string) && operandOk(r.right);
}

/** Manifold's StrategySchema, strict. */
export function strategyDefinitionOk(d: unknown): boolean {
  if (!isObj(d) || !onlyKeys(d, ['schemaVersion', 'name', 'symbols', 'entry', 'exit', 'risk'])) return false;
  const risk = d.risk;
  return (
    d.schemaVersion === 1 &&
    typeof d.name === 'string' && d.name.length >= 1 && d.name.length <= 120 &&
    Array.isArray(d.symbols) && d.symbols.length >= 1 && d.symbols.length <= 20 && d.symbols.every((s) => typeof s === 'string' && s.length >= 1) &&
    ruleOk(d.entry) && ruleOk(d.exit) &&
    isObj(risk) && onlyKeys(risk, ['stopLossPct', 'maxPositionPct']) &&
    num(risk.stopLossPct) && (risk.stopLossPct as number) > 0 && (risk.stopLossPct as number) <= 50 &&
    num(risk.maxPositionPct) && (risk.maxPositionPct as number) > 0 && (risk.maxPositionPct as number) <= 100
  );
}

/** Manifold's extractJson: strip thinking tags and code fences, then read the JSON object; nothing is repaired. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const t = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
  for (const candidate of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try {
      const v = JSON.parse(candidate);
      if (isObj(v)) return v;
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

export interface StrategyChecks { V2_JSON_OBJECT: boolean; V3_NAME: boolean; V4_THESIS: boolean; V5_SCHEMA: boolean; firstFailed: string | null }

export function scoreStrategy(text: string): StrategyChecks {
  const o = extractJsonObject(text);
  const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  let def: unknown = o?.definition;
  if (typeof def === 'string') {
    try {
      def = JSON.parse(def);
    } catch {
      def = null;
    }
  }
  const c = {
    V2_JSON_OBJECT: !!o,
    V3_NAME: !!o && nonEmpty(o.strategyName),
    V4_THESIS: !!o && (nonEmpty(o.economicThesis) || nonEmpty(o.economicRationale)),
    V5_SCHEMA: !!o && strategyDefinitionOk(def),
  };
  const firstFailed = (Object.keys(c) as Array<keyof typeof c>).find((k) => !c[k]) ?? null;
  return { ...c, firstFailed };
}

// ---------------------------------------------------------------- summaries

export function median(xs: number[]): number | null {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

const rate = (k: number, n: number) => (n ? Math.round((k / n) * 1000) / 1000 : null);

export interface CaseResult {
  id: string;
  ok: boolean; // the case passed
  latencyMs?: number | null;
  loadMs?: number | null;
  tokens?: number | null;
  error?: string | null;
  detail?: Record<string, unknown>;
  output?: string;
}

export function summariseStrategy(cases: CaseResult[]) {
  const n = cases.length;
  const ch = (k: string) => cases.filter((c) => (c.detail as any)?.[k] === true).length;
  const tps = cases.filter((c) => c.tokens && c.latencyMs).map((c) => (c.tokens! / c.latencyMs!) * 1000);
  return {
    cases: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    V2_JSON_OBJECT: rate(ch('V2_JSON_OBJECT'), n),
    V3_NAME: rate(ch('V3_NAME'), n),
    V4_THESIS: rate(ch('V4_THESIS'), n),
    V5_SCHEMA: rate(ch('V5_SCHEMA'), n),
    errors: cases.filter((c) => c.error).length,
    medianLatencyMs: median(cases.filter((c) => !c.error).map((c) => c.latencyMs ?? NaN)),
    medianTokensPerSec: median(tps) == null ? null : Math.round(median(tps)! * 10) / 10,
  };
}

/** yes/no exams: accuracy, false "yes" (the costly error for a referee), per stratum. */
export function summariseYesNo(cases: Array<CaseResult & { expected: boolean; got: boolean | null; stratum: string }>) {
  const n = cases.length;
  const negatives = cases.filter((c) => !c.expected);
  const by: Record<string, number | null> = {};
  for (const s of [...new Set(cases.map((c) => c.stratum))].sort()) {
    const g = cases.filter((c) => c.stratum === s);
    by[s] = rate(g.filter((c) => c.ok).length, g.length);
  }
  return {
    cases: n,
    accuracy: rate(cases.filter((c) => c.ok).length, n),
    falseYesRate: rate(negatives.filter((c) => c.got === true).length, negatives.length),
    unanswered: cases.filter((c) => c.got === null).length,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
    byStratum: by,
  };
}

export function summariseConverge(cases: Array<CaseResult & { rounds?: number | null; minutes?: number | null }>) {
  return {
    cases: cases.length,
    signedOff: rate(cases.filter((c) => c.ok).length, cases.length),
    medianRounds: median(cases.map((c) => c.rounds ?? NaN)),
    medianMinutes: median(cases.map((c) => c.minutes ?? NaN)),
    errors: cases.filter((c) => c.error).length,
  };
}

/** Reads a judge model's one-word answer; anything else is "no answer", never guessed. */
export function parseYesNo(text: string): boolean | null {
  const m = text.replace(/<think>[\s\S]*?<\/think>/gi, '').toUpperCase().match(/\b(YES|NO)\b/g);
  return m ? m[m.length - 1] === 'YES' : null;
}

// ---------------------------------------------------------------- Unity C# (Greyspace) static checks
// Greyspace house rules (re-based on main @ e8f5b8e) + each brief's required pieces.
// Compile and play are NOT checked here (they need Greyspace's Unity CLI bridge).

const UNITY_RULES: Array<[string, RegExp]> = [
  ['namespace', /^\s*namespace\s/m],
  ['Shader.Find', /Shader\.Find\s*\(/],
  ['raw UnityEngine.Input', /\bInput\.(Get|mouse|touch|anyKey)/],
  ['Rigidbody / CharacterController', /\b(Rigidbody|CharacterController)\b/],
  ['Physics query', /\bPhysics\.(Raycast|SphereCast|Overlap|CheckSphere|BoxCast|CapsuleCast)/],
  ['searches for the player', /FindObjectOfType\s*<\s*GunCharacter\s*>/],
];

export function scoreUnity(text: string, c: { mustContain?: string[]; keepFields?: string[] }) {
  const m = text.match(/```(?:csharp|cs|c#)\s*\n([\s\S]*?)```/i);
  const code = m ? m[1] : '';
  const squash = (x: string) => x.replace(/\s+/g, ' ');
  const rulesBroken = m ? UNITY_RULES.filter(([, re]) => re.test(code)).map(([name]) => name) : [];
  const missing = m ? [...(c.mustContain ?? []), ...(c.keepFields ?? [])].filter((p) => !squash(code).includes(squash(p))) : [];
  const codeBlock = !!m;
  return { codeBlock, rulesClean: codeBlock && rulesBroken.length === 0, specComplete: codeBlock && missing.length === 0, rulesBroken, missing };
}

export function summariseUnity(cases: CaseResult[]) {
  const n = cases.length;
  const ch = (k: string) => cases.filter((c) => (c.detail as any)?.[k] === true).length;
  return {
    cases: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    codeBlock: rate(ch('codeBlock'), n),
    rulesClean: rate(ch('rulesClean'), n),
    specComplete: rate(ch('specComplete'), n),
    errors: cases.filter((c) => c.error).length,
    medianLatencyMs: median(cases.filter((c) => !c.error).map((c) => c.latencyMs ?? NaN)),
    notChecked: 'compile + play (needs Greyspace Unity bridge)',
  };
}
