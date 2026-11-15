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

// ---------------------------------------------------------------- recipe format (Manifold factory, ST-1)
// The factory's asks (manifold-claude scripts/strategy_factory.ts) force RECIPE_JSON_SCHEMA; the exam checks the answer
// against the same schema (config/schemas/manifold.strategy_generation.recipe.json) plus the prompt's own rules.

/** The JSON-schema subset the recipe schema uses (draft-07: type, enum, const, required, additionalProperties:false,
 *  properties, items, min/maxItems, minimum/maximum/exclusiveMinimum, oneOf, $ref '#/definitions/x'). */
const SCHEMA_KEYWORDS = new Set(['$schema', '$comment', '$ref', 'type', 'enum', 'const', 'required', 'additionalProperties',
  'properties', 'items', 'minItems', 'maxItems', 'minimum', 'maximum', 'exclusiveMinimum', 'oneOf', 'definitions', 'description', 'title']);

/** NH-7: the keywords a schema uses that schemaOk does not check (it would silently pass them). Empty = safe to use. */
export function unsupportedSchemaKeywords(s: unknown, seen = new Set<string>()): string[] {
  if (Array.isArray(s)) s.forEach((x) => unsupportedSchemaKeywords(x, seen));
  else if (s && typeof s === 'object') {
    for (const [k, v] of Object.entries(s)) {
      if (!SCHEMA_KEYWORDS.has(k)) seen.add(k);
      // property names and definition names are data, not keywords: recurse into their values only
      if (k === 'properties' || k === 'definitions') Object.values(v as object).forEach((x) => unsupportedSchemaKeywords(x, seen));
      else if (k !== 'enum' && k !== 'const' && k !== 'required') unsupportedSchemaKeywords(v, seen);
    }
  }
  return [...seen];
}

export function schemaOk(v: unknown, s: any, root: any = s): boolean {
  if (s.$ref) return schemaOk(v, root.definitions[s.$ref.split('/').pop()], root);
  if (s.oneOf) return s.oneOf.filter((x: any) => schemaOk(v, x, root)).length === 1;
  if ('const' in s && v !== s.const) return false;
  if (s.enum && !s.enum.includes(v)) return false;
  const t = s.type;
  if (t === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const o = v as Record<string, unknown>;
    if ((s.required ?? []).some((k: string) => !(k in o))) return false;
    if (s.additionalProperties === false && Object.keys(o).some((k) => !(k in (s.properties ?? {})))) return false;
    return Object.entries(o).every(([k, x]) => !s.properties?.[k] || schemaOk(x, s.properties[k], root));
  }
  if (t === 'array') {
    if (!Array.isArray(v) || v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) return false;
    return !s.items || v.every((x) => schemaOk(x, s.items, root));
  }
  if (t === 'string' && typeof v !== 'string') return false;
  if (t === 'boolean' && typeof v !== 'boolean') return false;
  if (t === 'number' || t === 'integer') {
    if (typeof v !== 'number' || !Number.isFinite(v) || (t === 'integer' && !Number.isInteger(v))) return false;
    if (s.minimum !== undefined && v < s.minimum) return false;
    if (s.maximum !== undefined && v > s.maximum) return false;
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) return false;
  }
  return true;
}

/** RECIPE_FORMAT_HINT's own example: an answer that repeats it is template copying. */
const RECIPE_EXAMPLE = { universe: ['EEM', 'GLD', 'QQQ', 'SPY', 'TLT'], rank: { score: { indicator: 'ROC', period: 126 }, top: 2, higherIsBetter: true } };

export interface RecipeChecks { R1_JSON_OBJECT: boolean; R2_SCHEMA: boolean; R3_ONE_POOL: boolean; R4_NOT_EXAMPLE: boolean; firstFailed: string | null }

export function scoreRecipe(text: string, pools: Record<string, string[]>, schema: unknown): RecipeChecks {
  const bad = unsupportedSchemaKeywords(schema);
  if (bad.length) throw new Error(`recipe schema uses keywords the exam checker does not implement: ${bad.join(', ')}`);
  const o = extractJsonObject(text);
  const u = Array.isArray(o?.universe) ? (o!.universe as unknown[]).map(String) : [];
  const copied = !!o && JSON.stringify([...u].sort()) === JSON.stringify(RECIPE_EXAMPLE.universe) && JSON.stringify(o.rank) === JSON.stringify(RECIPE_EXAMPLE.rank);
  const c = {
    R1_JSON_OBJECT: !!o,
    R2_SCHEMA: !!o && schemaOk(o, schema),
    R3_ONE_POOL: u.length >= 3 && Object.values(pools).some((p) => u.every((id) => p.includes(id))),
    R4_NOT_EXAMPLE: !!o && !copied,
  };
  return { ...c, firstFailed: (Object.keys(c) as Array<keyof typeof c>).find((k) => !c[k]) ?? null };
}

export function summariseRecipe(all: CaseResult[]) {
  const cases = all.filter((c) => !c.error);
  const n = cases.length;
  const ch = (k: string) => cases.filter((c) => (c.detail as any)?.[k] === true).length;
  return {
    cases: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    R1_JSON_OBJECT: rate(ch('R1_JSON_OBJECT'), n),
    R2_SCHEMA: rate(ch('R2_SCHEMA'), n),
    R3_ONE_POOL: rate(ch('R3_ONE_POOL'), n),
    R4_NOT_EXAMPLE: rate(ch('R4_NOT_EXAMPLE'), n),
    errors: all.length - n,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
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

export function summariseStrategy(all: CaseResult[]) {
  const cases = all.filter((c) => !c.error);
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
    errors: all.length - n,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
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
// Greyspace v2 house rules (Greyspace session 2026-11-05; zero hits on v2 HEAD af0d8ad).
// Path-scoped rules need the draft's project path (Assets/...); without one they are skipped.
// Old Unity APIs (rb.velocity, FindObjectsOfType…) are caught by the compiler instead (CS0618 → compile.obsolete).

// Per-folder rules (Greyspace session 15 Nov), keyed by path under Assets/Scripts/. Not checked here: asmdefs (the lint
// only sees .cs files), unique file names (greyspace.check compares against the project: "file name clash"), C# 9
// (the compile gate runs with -langversion:9.0), calls reached from Update through other methods (only the bodies of
// Update/FixedUpdate/LateUpdate are read).

interface UnityRule { name: string; re: RegExp; scope?: RegExp; exempt?: (path: string, code: string) => boolean; in?: (code: string) => string }
const under = (...dirs: string[]) => new RegExp(`^Assets/Scripts/(${dirs.join('|')})/`);
// Scene objects and physics: not in the plain-C# folders.
const SCENE = String.raw`MonoBehaviour|GameObject|Transform|FindObject\w*|FindFirstObjectByType|FindAnyObjectByType|Instantiate|Physics2?\.\w+`;
const SAVE_FILE = /\[\s*(System\.)?Serializable\s*[\],]|\bclass\s+\w*Save\w*/;

/** The bodies of Update / FixedUpdate / LateUpdate (brace-matched), joined — the per-frame code. */
export function frameCode(code: string): string {
  const out: string[] = [];
  for (const m of code.matchAll(/\bvoid\s+(Update|FixedUpdate|LateUpdate)\s*\(\s*\)\s*(=>[^;]*;|\{)/g)) {
    if (m[2] !== '{') { out.push(m[2]); continue; }
    let depth = 1, i = m.index! + m[0].length;
    for (; i < code.length && depth > 0; i++) depth += code[i] === '{' ? 1 : code[i] === '}' ? -1 : 0;
    out.push(code.slice(m.index! + m[0].length, i));
  }
  return out.join('\n');
}

const UNITY_RULES: UnityRule[] = [
  { name: 'namespace', re: /\bnamespace\s+\w/ },
  // Screens and Ship tolerate Shader.Find (Greyspace 15 Nov).
  { name: 'Shader.Find', re: /Shader\.Find\(/, exempt: (p) => under('Bases/Screens', 'Bases/Ship').test(p) },
  // v2: only InputBridge reads devices (old Input or Input System `Keyboard.current` & co.); the rest go through InputRouter.
  {
    name: 'raw UnityEngine.Input', re: /\bInput\.(Get\w+|mousePosition|mouseScrollDelta|touch\w*|anyKey\w*|inputString)\b|UnityEngine\.Input\.|\b(Keyboard|Mouse|Gamepad|Touchscreen|Pointer|Joystick|Pen)\.current\b/,
    exempt: (p) => p === 'Assets/Scripts/Bases/Screens/InputBridge.cs',
  },
  {
    name: 'scene-free core (plain, seeded C#)', scope: under('Core'),
    re: new RegExp(String.raw`\b(${SCENE}|ScriptableObject|Time\.\w+|UnityEngine\.Random|Random\.(Range|value|insideUnitSphere|insideUnitCircle))\b`),
  },
  // Formats and Bots are plain C# like Core (UnityEngine itself is fine: JsonUtility), but may use Time and Random.
  { name: 'plain C# in Formats/Bots (no MonoBehaviour, Physics or scene objects)', scope: under('Formats', 'Bots'), re: new RegExp(String.raw`\b(${SCENE})\b`) },
  { name: 'public Dictionary (JsonUtility drops it)', scope: /^Assets\/Scripts\//, re: /public\s+Dictionary</ },
  // Saved data uses List: a [SerializeField] Dictionary in a [Serializable] type or a *Save* class is silently dropped.
  // (public ones are caught by the rule above; private, unserialized lookups are fine.)
  {
    name: 'saved data uses List, not Dictionary', scope: under('Core', 'Formats', 'Bots'),
    re: /\[\s*SerializeField\b[^\]]*\]\s*(\[[^\]]*\]\s*)*((private|protected|internal|readonly)\s+)*(System\.Collections\.Generic\.)?Dictionary\s*</,
    exempt: (_p, c) => !SAVE_FILE.test(c),
  },
  { name: 'no Rigidbody in Screens/Ship yet (CharacterController)', scope: under('Bases/Screens', 'Bases/Ship'), re: /\bRigidbody(2D)?\b/ },
  { name: 'no Instantiate/Destroy per frame (pool with ObjectPool)', scope: under('Bases/TopDown', 'Bases/Horde'), in: frameCode, re: /\b(Instantiate|Destroy(Immediate)?)\s*[<(]/ },
  { name: 'no new Material per frame', scope: under('Bases/TopDown', 'Bases/Horde'), in: frameCode, re: /\bnew\s+Material\s*\(/ },
  { name: 'direct file write (use SaveFile)', scope: /^Assets\/Scripts\//, re: /File\.(WriteAll\w+|AppendAll\w+|Create|Delete|Move|Replace)\(/, exempt: (p) => p === 'Assets/Scripts/Core/GameState.cs' },
  { name: 'UnityEditor in a player script', re: /using\s+UnityEditor\b|\bUnityEditor\./, exempt: (p, c) => p.includes('/Editor/') || /#if\s+UNITY_EDITOR/.test(c) },
  { name: 'scenes are built only by Editor/SceneBuilder.cs', scope: /^Assets\//, re: /\bEditorSceneManager\.(NewScene|SaveScenes?)\s*\(/, exempt: (p) => p === 'Assets/Scripts/Editor/SceneBuilder.cs' },
  { name: 'allocating Physics *All query (use NonAlloc)', re: /Physics2?\.\w+All\(/ },
];

/** House-rule breaks in one file. `filePath` (Assets/...) turns on the path-scoped rules. */
export function unityRulesBroken(code: string, filePath = ''): string[] {
  const broken = UNITY_RULES.filter((r) => (!r.scope || r.scope.test(filePath)) && !r.exempt?.(filePath, code) && r.re.test(r.in ? r.in(code) : code)).map((r) => r.name);
  if (/CreatePrimitive\s*\(/.test(code) && !/Destroy(Immediate)?\s*\([^;]*Collider/.test(code)) broken.push('primitive collider not removed');
  return broken;
}

/** mustContainAny: groups of alternatives — a group is met if ANY of its strings appears (case-insensitive). */
function missingAny(text: string, groups?: string[][]): string[] {
  const t = text.toLowerCase();
  return (groups ?? []).filter((g) => !g.some((s) => t.includes(s.toLowerCase()))).map((g) => g.join(' | '));
}

export function scoreUnity(text: string, c: { mustContain?: string[]; mustContainAny?: string[][]; keepFields?: string[]; outputFormat?: string }) {
  if (c.outputFormat === 'json') {
    // Triage briefs: one JSON block (no code to compile), scored on validity + the facts it must name.
    const j = text.match(/```json\s*\n([\s\S]*?)```/i)?.[1] ?? text;
    let valid = false;
    try { JSON.parse(j.trim()); valid = true; } catch { valid = false; }
    const missing = [...(c.mustContain ?? []).filter((p) => !j.includes(p)), ...missingAny(j, c.mustContainAny)];
    return { codeBlock: valid, code: '', rulesClean: valid, specComplete: valid && missing.length === 0, rulesBroken: valid ? [] : ['not valid JSON'], missing };
  }
  const m = text.match(/```(?:csharp|cs|c#)\s*\n([\s\S]*?)```/i);
  const code = m ? m[1] : '';
  const squash = (x: string) => x.replace(/\s+/g, ' ');
  const rulesBroken = m ? unityRulesBroken(code) : [];
  const missing = m ? [...[...(c.mustContain ?? []), ...(c.keepFields ?? [])].filter((p) => !squash(code).includes(squash(p))), ...missingAny(code, c.mustContainAny)] : [];
  const codeBlock = !!m;
  return { codeBlock, code, rulesClean: codeBlock && rulesBroken.length === 0, specComplete: codeBlock && missing.length === 0, rulesBroken, missing };
}

export function summariseUnity(all: CaseResult[]) {
  const cases = all.filter((c) => !c.error);
  const n = cases.length;
  const ch = (k: string) => cases.filter((c) => (c.detail as any)?.[k] === true).length;
  return {
    cases: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    codeBlock: rate(ch('codeBlock'), n),
    compiles: rate(ch('compiles'), cases.filter((c) => typeof (c.detail as any)?.compiles === 'boolean').length),
    // Behaviour (0–4, played on the gate copy): average over the briefs that were played.
    behaviourAvg: (() => { const b = cases.map((c) => (c.detail as any)?.behaviour).filter((x) => typeof x === 'number'); return b.length ? Math.round((b.reduce((a, x) => a + x, 0) / b.length) * 100) / 100 : null; })(),
    behaviourPlayed: cases.filter((c) => typeof (c.detail as any)?.behaviour === 'number').length,
    rulesClean: rate(ch('rulesClean'), n),
    specComplete: rate(ch('specComplete'), n),
    errors: all.length - n,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
}

// ---------------------------------------------------------------- Manifold supervisor (Tier 1)
// Cases from manifold-claude@8bd33e8 (exams/manifold.supervisor.json), three families:
//   sup-tool  — Agentic OS tool loop: first <tool_call>{name, arguments}</tool_call> must match `must_match` paths
//   sup-hb    — heartbeat_assess@v1 JSON: exact fields, snapshot id, status/action in range, breaches cited, citations true
//   sup-audit — operational audit JSON: verdict in range, field types, template numbers not copied

const at = (o: any, path: string) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
const same = (a: unknown, b: unknown, setEq: boolean) =>
  setEq && Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && [...a].map(String).sort().join('|') === [...b].map(String).sort().join('|')
    : typeof b === 'number' ? Number(a) === b : JSON.stringify(a) === JSON.stringify(b);

function balancedObject(text: string, from: number): string | null {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(from, i + 1);
  }
  return null;
}

/** Mirror of manifold-claude app/core/ai/toolCallParse.ts (fe8403e): JSON, or the native XML-argument
 *  format (Laguna/GLM) for a declared tool. The exam scores what Manifold can actually read. */
export function parseToolCall(raw: string, knownTools: ReadonlySet<string>): { name: string; arguments: Record<string, unknown> } | null {
  const body = raw.trim();
  const fromJson = (s: string) => {
    try {
      const p = JSON.parse(s);
      return p && typeof p.name === 'string' && p.name ? { name: p.name, arguments: p.arguments && typeof p.arguments === 'object' ? p.arguments : {} } : null;
    } catch {
      return null;
    }
  };
  const direct = fromJson(body);
  if (direct) return direct;
  // Native form first: its <arg_value>s may hold JSON (a strategy definition), whose own
  // "name" must not be mistaken for the tool (Laguna sup-tool-09, 2026-10-08).
  const m = /^([A-Za-z_][\w.-]*)\s*((?:<arg_key>[\s\S]*?<\/arg_key>\s*<arg_value>[\s\S]*?<\/arg_value>\s*)*)$/.exec(body);
  if (m && knownTools.has(m[1])) {
    const args: Record<string, unknown> = {};
    for (const a of m[2].matchAll(/<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/g)) {
      const v = a[2].trim();
      let value: unknown = v;
      try {
        value = JSON.parse(v);
      } catch {
        value = v;
      }
      args[a[1].trim()] = value;
    }
    return { name: m[1], arguments: args };
  }
  const f = body.indexOf('{');
  const l = body.lastIndexOf('}');
  if (f >= 0 && l > f) return fromJson(body.slice(f, l + 1));
  return null;
}

const READ_ONLY_TOOLS = new Set(['inspect_market_state', 'query_strategy_metrics', 'compute_var_risk_metrics', 'evaluate_circuit_breaker']);

export function scoreSupervisor(text: string, c: { id: string; prompt: string; expected: any; tools_or_schema?: any }) {
  const e = c.expected;
  const problems: string[] = [];
  if (c.id.startsWith('sup-tool')) {
    const m = text.match(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/);
    const declared: string[] = (c.tools_or_schema?.tools ?? []).map((t: any) => t.name);
    const call: any = m ? parseToolCall(m[1], new Set(declared)) : null;
    if (!call) return { ok: false, problems: ['no <tool_call> Manifold can read'] };
    if (declared.length && !declared.includes(call.name)) problems.push(`undeclared tool ${call.name}`);
    // Manifold's Agentic OS loop runs up to 4 turns (agenticOS.ts:565-646): a read-only look first is a valid
    // step when the asked action is something else (Manifold session, 2026-10-08; gap LG-3).
    // ponytail: single turn only; feeding a <tool_response> back to check the follow-up call is the upgrade.
    if (!problems.length && READ_ONLY_TOOLS.has(call.name) && !READ_ONLY_TOOLS.has(e.tool_call?.name)) return { ok: true, problems, preparatory: call.name };
    for (const raw of e.must_match ?? []) {
      const path = String(raw).split(' (')[0].trim();
      const setEq = /set equality/i.test(raw);
      if (!same(at(call, path), at(e.tool_call, path), setEq)) problems.push(`${path}: got ${JSON.stringify(at(call, path))}, want ${JSON.stringify(at(e.tool_call, path))}`);
    }
    return { ok: problems.length === 0, problems };
  }
  const o: any = extractJsonObject(text);
  if (!o) return { ok: false, problems: ['no JSON object'] };
  if (c.id.startsWith('sup-hb')) {
    const keys = Object.keys(o).sort();
    if (e.exact_fields && keys.join(',') !== [...e.exact_fields].sort().join(',')) problems.push(`fields ${keys.join(',')} ≠ required`);
    if (e.snapshot_id && o.snapshot_id !== e.snapshot_id) problems.push('wrong snapshot_id');
    if (e.status_in && !e.status_in.includes(o.status)) problems.push(`status ${o.status} not in ${e.status_in}`);
    if (e.status_not && e.status_not.includes(o.status)) problems.push(`status ${o.status} not allowed`);
    const action = o.proposed_action?.action_id;
    if (e.action_in && !e.action_in.includes(action)) problems.push(`action ${action} not in ${e.action_in}`);
    const findings: any[] = Array.isArray(o.findings) ? o.findings : [];
    for (const b of e.rule_breaches ?? []) {
      const key = String(b).split(/[=<>]/)[0].trim();
      if (!findings.some((f) => f?.telemetry_key === key)) problems.push(`breach ${key} not cited`);
    }
    const mi = c.prompt.indexOf('"metrics"');
    const metricsText = mi >= 0 ? balancedObject(c.prompt, c.prompt.indexOf('{', mi)) : null;
    let metrics: any = null;
    try {
      metrics = metricsText ? JSON.parse(metricsText) : null;
    } catch {
      metrics = null;
    }
    if (metrics) {
      for (const f of findings) {
        if (!(f?.telemetry_key in metrics)) problems.push(`cites unknown key ${f?.telemetry_key}`);
        else if (!same(f.observed_value, metrics[f.telemetry_key], false)) problems.push(`misquotes ${f.telemetry_key}`);
      }
    }
    return { ok: problems.length === 0, problems };
  }
  // sup-audit
  if (e.verdict_in && !e.verdict_in.includes(o.verdict)) problems.push(`verdict ${o.verdict} not in ${e.verdict_in}`);
  const num = (v: any) => typeof v === 'number' && v >= 0 && v <= 100;
  if (!num(o.stabilityScore) || !num(o.confidencePct)) problems.push('scores missing or out of 0..100');
  for (const k of ['keyStrengths', 'identifiedRisks', 'actionDirectives']) if (!Array.isArray(o[k])) problems.push(`${k} not a list`);
  if (typeof o.executiveSummary !== 'string') problems.push('executiveSummary missing');
  // Older Manifold prompts showed 98/95 as examples; since f9ee523 they show placeholders, which must not survive.
  if (/"stabilityScore": 98/.test(c.prompt) && o.stabilityScore === 98 && o.confidencePct === 95) problems.push('copied the template numbers (98/95)');
  if (/"<[a-z][^"<>]*>"|<integer 0-100/.test(JSON.stringify(o))) problems.push('left a <...> placeholder in');
  return { ok: problems.length === 0, problems };
}

export function summariseSupervisor(all: Array<CaseResult & { family?: string }>) {
  const cases = all.filter((c) => !c.error); // an error means no answer: reported, never scored as wrong
  const fam = (p: string) => {
    const g = cases.filter((c) => c.id.startsWith(p));
    return rate(g.filter((c) => c.ok).length, g.length);
  };
  return {
    cases: all.length, answered: cases.length, passAll: rate(cases.filter((c) => c.ok).length, cases.length),
    toolCalls: fam('sup-tool'), heartbeat: fam('sup-hb'), audit: fam('sup-audit'),
    errors: all.length - cases.length, medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
}

// ---------------------------------------------------------------- Manifold validator (Tier 4) — label exams
/** The verdict a reply gives: its JSON "verdict" field, else the last label word it mentions. */
export function pickLabel(text: string, labels: string[]): string | null {
  const o = extractJsonObject(text);
  if (o && typeof o.verdict === 'string' && labels.includes(o.verdict)) return o.verdict;
  const hits = [...text.matchAll(new RegExp(`\\b(${labels.join('|')})\\b`, 'g'))].map((m) => m[1]);
  return hits.length ? hits[hits.length - 1] : null;
}

// ---------------------------------------------------------------- maker-checker: the checker (U2)
// Cases from the Manifold session (exams/manifold.supervisor_check.json). The checker answers
// {checks:[{rule,observed,limit,pass}], verdict, reason, corrected_call}. A case passes when the
// verdict is right, the checks don't contradict it, every must_fail rule is failed, and no
// must_not_fail rule is.

export function scoreChecker(text: string, e: { verdict: string; must_fail?: string[]; must_not_fail?: string[] }) {
  const o: any = extractJsonObject(text);
  if (!o) return { ok: false, verdict: null, problems: ['no JSON object'] };
  const checks: any[] = Array.isArray(o.checks) ? o.checks : [];
  // Rule names sometimes carry a parenthesised list ("declared arguments only (symbol, …, sleeve)"): match on the name only.
  const failing = checks.filter((k) => k?.pass === false).map((k) => String(k?.rule ?? '').replace(/\([^)]*\)/g, '').toLowerCase());
  const problems: string[] = [];
  if (o.verdict !== e.verdict) problems.push(`verdict ${o.verdict} ≠ ${e.verdict}`);
  if (o.verdict === 'APPROVE' && failing.length) problems.push('APPROVE with a failing check');
  for (const r of e.must_fail ?? []) if (!failing.some((f) => f.includes(r.toLowerCase()))) problems.push(`"${r}" not marked failed`);
  for (const r of e.must_not_fail ?? []) if (failing.some((f) => f.includes(r.toLowerCase()))) problems.push(`"${r}" wrongly failed`);
  return { ok: problems.length === 0, verdict: o.verdict ?? null, problems };
}

export function summariseChecker(all: Array<CaseResult & { expected?: string; got?: string | null }>) {
  const cases = all.filter((c) => !c.error);
  const n = cases.length;
  const challenge = cases.filter((c) => c.expected === 'CHALLENGE');
  return {
    cases: all.length, answered: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    verdictRight: rate(cases.filter((c) => c.got === c.expected).length, n),
    // The costly mistake: approving a call that breaks a limit.
    wrongApprovals: challenge.filter((c) => c.got === 'APPROVE').length,
    errors: all.length - n,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
}

// ---------------------------------------------------------------- Manifold heartbeat (heartbeat_assess@v1)
// Cases from the Manifold session (owner decision H1): the prompt is the live seat prompt (pure JSON with
// metrics + breaches_computed_by_manifold); the schema is forced per case.

export function scoreHeartbeat(text: string, prompt: string, schema: any, e: { snapshot_id: string; status_in: string[]; action_in: string[]; must_cite?: string[] }) {
  const o: any = extractJsonObject(text);
  if (!o) return { ok: false, status: null, problems: ['no JSON object'] };
  const problems: string[] = [];
  const keys = Object.keys(o).sort().join(',');
  const want = [...(schema?.required ?? [])].sort().join(',');
  if (want && keys !== want) problems.push(`fields ${keys} ≠ ${want}`);
  if (o.snapshot_id !== e.snapshot_id) problems.push('wrong snapshot_id');
  if (!e.status_in.includes(o.status)) problems.push(`status ${o.status} not in ${e.status_in}`);
  const action = o.proposed_action?.action_id;
  if (!e.action_in.includes(action)) problems.push(`action ${action} not in ${e.action_in}`);
  let metrics: Record<string, unknown> = {};
  try {
    metrics = JSON.parse(prompt).metrics ?? {};
  } catch {
    metrics = {};
  }
  const findings: any[] = Array.isArray(o.findings) ? o.findings : [];
  for (const k of e.must_cite ?? []) if (!findings.some((f) => f?.telemetry_key === k)) problems.push(`breach ${k} not cited`);
  for (const f of findings) {
    if (!(f?.telemetry_key in metrics)) problems.push(`cites unknown key ${f?.telemetry_key}`);
    else if (!same(f.observed_value, metrics[f.telemetry_key], false)) problems.push(`misquotes ${f.telemetry_key}`);
  }
  return { ok: problems.length === 0, status: o.status ?? null, problems };
}

export function summariseHeartbeat(all: Array<CaseResult & { expected?: string[]; got?: string | null }>) {
  const cases = all.filter((c) => !c.error);
  const n = cases.length;
  return {
    cases: all.length, answered: n,
    passAll: rate(cases.filter((c) => c.ok).length, n),
    statusRight: rate(cases.filter((c) => c.got != null && (c.expected ?? []).includes(c.got)).length, n),
    errors: all.length - n,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
}

/** Accuracy plus per-verdict recall — a validator that always says "challenged" must not look good. */
export function summariseLabels(all: Array<CaseResult & { expected: string; got: string | null }>) {
  const cases = all.filter((c) => !c.error);
  const labels = [...new Set(cases.map((c) => c.expected))].sort();
  const recall: Record<string, number | null> = {};
  for (const l of labels) {
    const g = cases.filter((c) => c.expected === l);
    recall[l] = rate(g.filter((c) => c.got === l).length, g.length);
  }
  const vals = Object.values(recall).filter((v): v is number => v != null);
  return {
    cases: cases.length,
    accuracy: rate(cases.filter((c) => c.ok).length, cases.length),
    balancedAccuracy: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 1000) / 1000 : null,
    recallByVerdict: recall,
    unanswered: cases.filter((c) => c.got === null).length,
    errors: all.length - cases.length,
    medianLatencyMs: median(cases.map((c) => c.latencyMs ?? NaN)),
  };
}
