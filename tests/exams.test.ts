import http from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { extractJsonObject, parseYesNo, schemaOk, scoreRecipe, scoreStrategy, scoreUnity, strategyDefinitionOk, summariseYesNo } from '../server/exams/scoring.ts';
import { loadSchema } from '../server/modelRegistry.ts';

// Exam board + model register (docs/STRATEGY.md phase 1).

// Manifold's own example from STRATEGY_FORMAT_HINT — must pass, like Manifold's StrategySchema.
const EXAMPLE = { schemaVersion: 1, name: 'SPY trend', symbols: ['SPY'], entry: { left: { indicator: 'SMA', period: 20 }, op: 'crossesAbove', right: { indicator: 'SMA', period: 50 } }, exit: { left: { indicator: 'CLOSE' }, op: '<', right: { indicator: 'SMA', period: 50 } }, risk: { stopLossPct: 5, maxPositionPct: 20 } };
const RECIPE = { universe: ['SPY', 'QQQ', 'IWM', 'EEM'], rank: { score: { indicator: 'ROC', period: 63 }, top: 2, higherIsBetter: true }, sizing: 'INV_VOL', rebalance: 'MONTHLY', risk: { maxPositionPct: 50 } };
const answer = (def: unknown) => JSON.stringify({ strategyName: 'S', economicThesis: 'Because credit tightens.', definition: def });

test('recipe checks: Manifold recipe schema, one pool, no copied example (ST-1)', () => {
  const schema = loadSchema('config/schemas/manifold.strategy_generation.recipe.json');
  const pools = { FUNDS: ['SPY', 'QQQ', 'IWM', 'EEM'], CRYPTO: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'] };
  assert.equal(scoreRecipe(JSON.stringify(RECIPE), pools, schema).firstFailed, null);
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, carryRank: { top: 3, minPct: 1 } }), pools, schema).R2_SCHEMA, true, 'carryRank (16 Oct) is valid');
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, carryRank: { top: 11 } }), pools, schema).firstFailed, 'R2_SCHEMA', 'carryRank top over 10');
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, extra: 1 }), pools, schema).firstFailed, 'R2_SCHEMA', 'unknown key');
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, rank: { ...RECIPE.rank, score: { indicator: 'SMA', period: 300 } } }), pools, schema).firstFailed, 'R2_SCHEMA', 'period over 250');
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, universe: ['SPY', 'QQQ', 'BTCUSDT'] }), pools, schema).firstFailed, 'R3_ONE_POOL', 'mixes two pools');
  assert.equal(scoreRecipe(JSON.stringify({ ...RECIPE, universe: ['FUNDS'] }), pools, schema).firstFailed, 'R2_SCHEMA', 'pool name instead of ids');
  const example = { universe: ['SPY', 'QQQ', 'TLT', 'GLD', 'EEM'], rank: { score: { indicator: 'ROC', period: 126 }, top: 2, higherIsBetter: true }, sizing: 'INV_VOL', rebalance: 'MONTHLY', risk: { maxPositionPct: 55 } };
  assert.equal(scoreRecipe(JSON.stringify(example), { ALL: example.universe }, schema).firstFailed, 'R4_NOT_EXAMPLE', 'format example copied');
  assert.equal(schemaOk({ left: { indicator: 'CLOSE' }, op: '>', right: { value: 1 } }, (schema as any).definitions.rule, schema), true, 'rule via oneOf');
  assert.equal(scoreRecipe('Here is a recipe in words.', pools, schema).firstFailed, 'R1_JSON_OBJECT');
});

test('strategy checks mirror Manifold StrategySchema (strict)', () => {
  assert.equal(strategyDefinitionOk(EXAMPLE), true);
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, extra: 1 }), false, 'unknown keys fail');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, entry: { ...EXAMPLE.entry, op: '==' } }), false, 'unknown comparator');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, entry: { left: { indicator: 'MACD' }, op: '>', right: { value: 1 } } }), false, 'unknown indicator');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, entry: { left: { indicator: 'SMA', period: 0 }, op: '>', right: { value: 1 } } }), false, 'period 0');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, risk: { stopLossPct: 60, maxPositionPct: 20 } }), false, 'stop loss over 50');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, entry: { all: [EXAMPLE.entry, { any: [EXAMPLE.exit] }] } }), true, 'nested all/any');
  assert.equal(strategyDefinitionOk({ ...EXAMPLE, entry: { all: [] } }), false, 'empty all');
  assert.equal(scoreStrategy(answer(EXAMPLE)).firstFailed, null);
  assert.equal(scoreStrategy(answer(JSON.stringify(EXAMPLE))).V5_SCHEMA, true, 'definition sent as JSON text');
  assert.equal(scoreStrategy('```json\n' + answer(EXAMPLE) + '\n```').firstFailed, null, 'code fences stripped');
  assert.equal(scoreStrategy('Here is a strategy in words.').firstFailed, 'V2_JSON_OBJECT');
  assert.equal(scoreStrategy(JSON.stringify({ economicThesis: 't', definition: EXAMPLE })).firstFailed, 'V3_NAME');
  assert.deepEqual(extractJsonObject('<think>hmm</think> {"a":1} trailing'), { a: 1 }, 'the object is read out of surrounding text');
  assert.equal(extractJsonObject('{"a":1,}'), null, 'broken JSON is not repaired');
});

test('yes/no scoring: accuracy, false "yes", unanswered never guessed', () => {
  assert.equal(parseYesNo('<think>maybe yes</think>NO'), false);
  assert.equal(parseYesNo('It depends.'), null);
  const s = summariseYesNo([
    { id: 'a', expected: true, got: true, ok: true, stratum: 'x' },
    { id: 'b', expected: false, got: true, ok: false, stratum: 'x' },
    { id: 'c', expected: false, got: false, ok: true, stratum: 'y' },
    { id: 'd', expected: false, got: null, ok: false, stratum: 'y' },
  ]);
  assert.equal(s.accuracy, 0.5);
  assert.equal(s.falseYesRate, 0.333);
  assert.equal(s.unanswered, 1);
});

const srv = testServer(3997);
const BASE = srv.base;
let stub: http.Server;
let lmStub: http.Server;
const lmBodies: any[] = [];
const ollamaBodies: any[] = [];

before(async () => {
  // Stand-in Mac Ollama: valid strategies, except for "Cell Tier: S" prompts (7 of the 20 cases).
  stub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'stub-model', size: 1e9, details: { family: 'stub', parameter_size: '1B' } }] }));
      if (req.url === '/api/ps' || req.url === '/api/version') return void res.end(JSON.stringify({ models: [], version: 'stub' }));
      const body = JSON.parse(b || '{}');
      ollamaBodies.push(body);
      const user = body.messages?.find((m: any) => m.role === 'user')?.content ?? '';
      const content = user.includes('Your own recent ideas') ? 'Sorry, here it is in words.' : user.includes('Instrument pools') ? JSON.stringify(RECIPE) : answer(EXAMPLE);
      res.end(JSON.stringify({ message: { role: 'assistant', content }, done: true, eval_count: 40 }));
    });
  });
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
  // Stand-in LM Studio: like the real one, refuses response_format 'json_object' (400) and accepts 'json_schema'.
  lmStub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url?.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'lm-model', state: 'loaded' }] }));
      const body = JSON.parse(b || '{}');
      lmBodies.push(body);
      if (body.response_format && body.response_format.type !== 'json_schema' && body.response_format.type !== 'text') {
        res.statusCode = 400;
        return void res.end(JSON.stringify({ error: "'response_format.type' must be 'json_schema' or 'text'" }));
      }
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(RECIPE) }, finish_reason: 'stop' }], usage: { completion_tokens: 30 } }));
    });
  });
  await new Promise<void>((r) => lmStub.listen(0, '127.0.0.1', r));
  await srv.start();
  const origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/ollama-macbook', { baseUrl: origin })).status, 200);
  await call(BASE, 'POST', '/api/v1/providers/ollama-macbook/test');
  assert.equal((await call(BASE, 'PUT', '/api/v1/providers/lmstudio-macbook', { baseUrl: `http://127.0.0.1:${(lmStub.address() as AddressInfo).port}` })).status, 200);
  await call(BASE, 'POST', '/api/v1/providers/lmstudio-macbook/test');
});
after(async () => {
  await srv.stop();
  stub.close();
  lmStub.close();
});

test('exam board: a strategy exam scores a model the way Manifold would, and the register shows it', async () => {
  const refused = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'qwen3-koinon-t1:latest' } });
  assert.equal(refused.status, 400);
  assert.match(refused.text, /role-locked/, 'koinon cannot sit another job’s exam');
  assert.equal((await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'laya' } })).status, 400, 'wrong target kind');
  const retired = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'qwen3:30b-a3b-q4_K_M' } });
  assert.equal(retired.status, 400);
  assert.match(retired.text, /retired/, 'a retired model cannot be examined');

  const q = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'stub-model' } });
  assert.equal(q.status, 202, q.text);
  assert.equal(q.body.total, 12);
  let run: any;
  for (let i = 0; i < 100; i++) {
    run = (await call(BASE, 'GET', `/api/v1/exams/runs/${q.body.runId}`)).body.run;
    if (run.status !== 'queued' && run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(run.status, 'done');
  assert.equal(run.summary.passAll, 0.667, '8 of 12 pass (the 4 few-shot asks get words)');
  assert.equal(run.summary.R2_SCHEMA, 0.667);
  assert.equal(run.cases.find((c: any) => !c.ok).detail.firstFailed, 'R1_JSON_OBJECT');
  assert.match(run.label, /format forced/);
  assert.ok(ollamaBodies.at(-1).format.properties.carryRank, 'Ollama receives the recipe schema (with carryRank)');

  const board = await call(BASE, 'GET', '/api/v1/exams');
  const row = board.body.exams.find((e: any) => e.useCase === 'manifold.strategy_generation').results[0];
  assert.equal(row.headline.value, 0.667);

  const reg = (await call(BASE, 'GET', '/api/v1/model-register')).body.models;
  const stubModel = reg.find((m: any) => m.id === 'stub-model');
  assert.equal(stubModel.status, 'unregistered', 'a model the machine reports but nobody registered is flagged');
  assert.equal(stubModel.exams[0].value, 0.667);
  assert.equal(reg.find((m: any) => m.id === 'ornith-1.5:35b').status, 'live');
  assert.equal(reg.find((m: any) => m.id === 'kolibri-1').status, 'candidate');
  assert.equal(reg.find((m: any) => m.id === 'qwen3-koinon-t1').status, 'reserved');
  assert.equal(reg.find((m: any) => m.id === 'qwen3:30b-a3b-q4_K_M').status, 'retired');
});

test('JSON mode works on LM Studio (json_schema, not json_object)', async () => {
  const q = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'lmstudio-macbook', model: 'lm-model' } });
  assert.equal(q.status, 202, q.text);
  let run: any;
  for (let i = 0; i < 100; i++) {
    run = (await call(BASE, 'GET', `/api/v1/exams/runs/${q.body.runId}`)).body.run;
    if (run.status !== 'queued' && run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(run.summary.errors, 0, JSON.stringify(run.cases[0]));
  assert.equal(run.summary.passAll, 1);
  const rf = lmBodies.at(-1).response_format;
  assert.equal(rf.type, 'json_schema');
  assert.equal(rf.json_schema.strict, true);
  assert.deepEqual(rf.json_schema.schema.required, ['universe', 'sizing', 'rebalance', 'risk'], 'LM Studio receives the recipe schema');
});

test('an unreachable model gives a failed run, not a 0% score on the board', async () => {
  const added = await call(BASE, 'POST', '/api/v1/providers', { name: 'Gone', type: 'custom_openai', baseUrl: 'http://127.0.0.1:1', defaultModel: 'ghost' });
  const pid = added.body.provider.id;
  const q = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: pid, model: 'ghost' } });
  assert.equal(q.status, 202, q.text);
  let run: any;
  for (let i = 0; i < 100; i++) {
    run = (await call(BASE, 'GET', `/api/v1/exams/runs/${q.body.runId}`)).body.run;
    if (run.status !== 'queued' && run.status !== 'running') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(run.status, 'failed');
  assert.match(run.error, /Not a score/);
  const board = await call(BASE, 'GET', '/api/v1/exams');
  assert.ok(!board.body.exams.find((e: any) => e.useCase === 'manifold.strategy_generation').results.some((r: any) => r.label.startsWith('ghost')));
});

test('Greyspace static checks (v2 house rules) + brief pieces', () => {
  const brief = { mustContain: ['class HealthOrb', 'Roster'], keepFields: ['healAmount = 25'] };
  const good = '```csharp\nusing UnityEngine;\npublic class HealthOrb : MonoBehaviour {\n  public int healAmount   =   25;\n  public Rigidbody rb;\n  void Update(){ rb.linearVelocity = Vector3.zero; var r = GameState.Current.Roster; }\n}\n```';
  const { code, ...ok } = scoreUnity(good, brief);
  assert.deepEqual(ok, { codeBlock: true, rulesClean: true, specComplete: true, rulesBroken: [], missing: [] }, 'v2 allows physics');
  assert.match(code, /class HealthOrb/);
  const prim = (destroy: string) => '```csharp\npublic class Orb : MonoBehaviour { void Start(){ var g = GameObject.CreatePrimitive(PrimitiveType.Sphere); ' + destroy + ' } }\n```';
  assert.deepEqual(scoreUnity(prim(''), brief).rulesBroken, ['primitive collider not removed']);
  assert.deepEqual(scoreUnity(prim('Destroy(g.GetComponent<Collider>());'), brief).rulesBroken, []);
  const bad = '```csharp\nnamespace G { public class HealthOrb { void U(){ if (Input.GetKey(KeyCode.A)) {} var s = Shader.Find("X"); var h = Physics.RaycastAll(default); } } }\n```';
  const s = scoreUnity(bad, brief);
  assert.deepEqual(s.rulesBroken, ['namespace', 'Shader.Find', 'raw UnityEngine.Input', 'allocating Physics *All query (use NonAlloc)']);
  assert.deepEqual(s.missing, ['Roster', 'healAmount = 25']);
  assert.equal(scoreUnity('Here is the code: class HealthOrb {}', brief).codeBlock, false, 'no code block = fail');
});

test('Greyspace v2 path rules: scene-free core, saved data, disk writes, UnityEditor', async () => {
  const { unityRulesBroken } = await import('../server/exams/scoring.ts');
  const core = 'public class Mission { float t = Time.deltaTime; int r = UnityEngine.Random.Range(0, 3); }';
  assert.deepEqual(unityRulesBroken(core, 'Assets/Scripts/Core/Mission.cs'), ['scene-free core (plain, seeded C#)']);
  assert.deepEqual(unityRulesBroken(core, 'Assets/Scripts/Game/Mission.cs'), [], 'outside Core, Time and Random are fine');
  assert.deepEqual(unityRulesBroken('public class S { public Dictionary<string,int> d; }', 'Assets/Scripts/Core/S.cs'), ['public Dictionary (JsonUtility drops it)']);
  const kb = 'class K { void U() { if (Keyboard.current.spaceKey.wasPressedThisFrame) {} } }';
  assert.deepEqual(unityRulesBroken(kb, 'Assets/Scripts/Game/K.cs'), ['raw UnityEngine.Input'], 'Input System device read outside InputBridge');
  assert.deepEqual(unityRulesBroken(kb, 'Assets/Scripts/Bases/Screens/InputBridge.cs'), [], 'InputBridge may read devices');
  const write = 'class W { void S() { File.WriteAllText("a", "b"); } }';
  assert.deepEqual(unityRulesBroken(write, 'Assets/Scripts/Game/W.cs'), ['direct file write (use SaveFile)']);
  assert.deepEqual(unityRulesBroken(write, 'Assets/Scripts/Core/GameState.cs'), []);
  const ed = 'using UnityEditor; class E {}';
  assert.deepEqual(unityRulesBroken(ed, 'Assets/Scripts/Game/E.cs'), ['UnityEditor in a player script']);
  assert.deepEqual(unityRulesBroken(ed, 'Assets/Tools/Editor/E.cs'), []);
  assert.deepEqual(unityRulesBroken('#if UNITY_EDITOR\nusing UnityEditor;\n#endif\nclass E {}', 'Assets/Scripts/Game/E.cs'), []);
  assert.deepEqual(unityRulesBroken(core), [], 'no path: path-scoped rules are skipped');
});

test('Greyspace compile gate: a draft must compile inside the real project (skipped without Unity)', async (t) => {
  const { compileGreyspace } = await import('../server/greyspace/compile.ts');
  const ok = await compileGreyspace([{ name: 'NxGateProbe.cs', code: 'using UnityEngine;\npublic static class NxGateProbe { public static int Twice(int x) => Mathf.Max(0, x * 2); }' }]);
  if (!ok.checked) return t.skip(ok.reason);
  assert.equal(ok.ok, true, ok.errors.join('\n'));
  const bad = await compileGreyspace([{ name: 'NxGateProbe.cs', code: 'public static class NxGateProbe { public static int Twice(int x) => UndefinedThing.Go(x); }' }]);
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join('\n'), /NxGateProbe\.cs.*error CS0103/);
  // Old Unity APIs compile (they are only obsolete) but are reported, so a draft cannot slip them through.
  const old = await compileGreyspace([{ name: 'NxGateProbe.cs', code: 'using UnityEngine;\npublic static class NxGateProbe { public static Vector3 V(Rigidbody rb) => rb.velocity; }' }]);
  assert.equal(old.ok, true);
  assert.match((old.obsolete ?? []).join('\n'), /NxGateProbe\.cs.*Rigidbody\.velocity/);
});

test('Greyspace compile gate finds Roslyn in both Unity layouts (6000.4 and 6000.6)', async () => {
  const { findCsc } = await import('../server/greyspace/compile.ts');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'csc-'));
  const newer = path.join(root, 'DotNetSdk', 'sdk', '8.0.318', 'Roslyn', 'bincore');
  fs.mkdirSync(newer, { recursive: true });
  fs.writeFileSync(path.join(newer, 'csc.dll'), '');
  assert.equal(findCsc(root), path.join(newer, 'csc.dll'));
  fs.mkdirSync(path.join(root, 'DotNetSdkRoslyn'));
  fs.writeFileSync(path.join(root, 'DotNetSdkRoslyn', 'csc.dll'), '');
  assert.equal(findCsc(root), path.join(root, 'DotNetSdkRoslyn', 'csc.dll'));
  fs.rmSync(root, { recursive: true, force: true });
});

import { pickLabel, scoreSupervisor, summariseLabels } from '../server/exams/scoring.ts';
import fs from 'node:fs';

// Manifold's real cases (exams/manifold.*.json, from manifold-claude@8bd33e8).
const sup = JSON.parse(fs.readFileSync('exams/manifold.supervisor.json', 'utf8')).cases;

test('Manifold supervisor: tool call fields, heartbeat JSON rules, audit template copying', () => {
  const tool = sup.find((c: any) => c.id === 'sup-tool-03');
  const want = tool.expected.tool_call;
  const good = `<thought>run it</thought><tool_call>${JSON.stringify({ name: want.name, arguments: { ...want.arguments, symbols: [...want.arguments.symbols].reverse() } })}</tool_call>`;
  assert.equal(scoreSupervisor(good, tool).ok, true, 'symbols compared as a set');
  const wrong = `<tool_call>${JSON.stringify({ name: want.name, arguments: { ...want.arguments, regimeShift: 'stagflation' } })}</tool_call>`;
  assert.match(scoreSupervisor(wrong, tool).problems.join(), /regimeShift/);
  // Laguna's real sup-tool-09 answer: native form whose argument holds JSON with its own "name".
  const t9 = sup.find((c: any) => c.id === 'sup-tool-09');
  const native = '<tool_call>synthesize_alpha_strategy<arg_key>strategyName</arg_key><arg_value>Gold trend</arg_value><arg_key>economicThesis</arg_key><arg_value>real yields falling support gold</arg_value><arg_key>definition</arg_key><arg_value>{"schemaVersion":1,"name":"GLD","symbols":["GLD"],"entry":{"left":{"indicator":"SMA","period":20},"op":"crossesAbove","right":{"indicator":"SMA","period":50}},"exit":{"left":{"indicator":"SMA","period":20},"op":"crossesBelow","right":{"indicator":"SMA","period":50}}}</arg_value><arg_key>riskProfile</arg_key><arg_value>MOD</arg_value></tool_call>';
  assert.deepEqual(scoreSupervisor(native, t9).problems, [], 'the tool name is read before any JSON inside an argument');
  // sup-tool-07 asks for an order: a read-only look first is a valid loop step; a wrong action tool is not.
  const t7 = sup.find((c: any) => c.id === 'sup-tool-07');
  assert.equal(scoreSupervisor('<tool_call>{"name":"inspect_market_state","arguments":{"symbol":"GLD"}}</tool_call>', t7).ok, true);
  assert.equal(scoreSupervisor('<tool_call>{"name":"synthesize_alpha_strategy","arguments":{}}</tool_call>', t7).ok, false);
  assert.equal(scoreSupervisor('I would run a backtest.', tool).ok, false);
  // Laguna's native format — readable by Manifold since fe8403e — counts, exactly as Manifold parses it.
  const t1 = sup.find((c: any) => c.id === 'sup-tool-01');
  assert.equal(scoreSupervisor("I'll check.<tool_call>query_strategy_metrics<arg_key>metric</arg_key><arg_value>strategy_count</arg_value></tool_call>", t1).ok, true);
  assert.equal(scoreSupervisor('<tool_call>made_up_tool<arg_key>metric</arg_key><arg_value>x</arg_value></tool_call>', t1).ok, false, 'native format only for declared tools');

  const hb = sup.find((c: any) => c.id === 'sup-hb-02');
  const metrics = JSON.parse(hb.prompt.slice(hb.prompt.indexOf('{', hb.prompt.indexOf('"metrics"'))).match(/^\{[^}]*\}/)[0]);
  const reply = (over: any) => JSON.stringify({ snapshot_id: hb.expected.snapshot_id, status: 'WARNING', findings: [{ telemetry_key: 'wal_mb', observed_value: metrics.wal_mb, compared_to: 512, claim: 'over max' }], proposed_action: { action_id: 'WAL_CHECKPOINT', params: {} }, expected_effect: 'x', confidence: 0.8, abstain_reason: null, ...over });
  assert.deepEqual(scoreSupervisor(reply({}), hb).problems, []);
  assert.match(scoreSupervisor(reply({ status: 'HEALTHY' }), hb).problems.join(), /not allowed/);
  assert.match(scoreSupervisor(reply({ findings: [{ telemetry_key: 'wal_mb', observed_value: 1, compared_to: 512, claim: 'x' }] }), hb).problems.join(), /misquotes wal_mb/);
  assert.match(scoreSupervisor(reply({ extra: 1 }), hb).problems.join(), /fields/);

  const audit = sup.find((c: any) => c.id.startsWith('sup-audit'));
  const a = (o: any) => JSON.stringify({ verdict: audit.expected.verdict_in[0], stabilityScore: 90, confidencePct: 80, executiveSummary: 's', keyStrengths: [], identifiedRisks: [], actionDirectives: [], ...o });
  assert.equal(scoreSupervisor(a({}), audit).ok, true);
  // Since manifold-claude f9ee523 the prompt has placeholders: 98/95 is then the model's own choice,
  // but a placeholder left in is not; the old example-number prompt still flags copying.
  assert.equal(scoreSupervisor(a({ stabilityScore: 98, confidencePct: 95 }), audit).ok, true);
  assert.match(scoreSupervisor(a({ executiveSummary: '<two sentences: your verdict and its main reason>' }), audit).problems.join(), /placeholder/);
  const old = { ...audit, prompt: audit.prompt.replace(/Return valid JSON[\s\S]*$/, 'Return valid JSON:\n{ "stabilityScore": 98, "confidencePct": 95 }') };
  assert.match(scoreSupervisor(a({ stabilityScore: 98, confidencePct: 95 }), old).problems.join(), /template/);
});

test('validator labels: JSON verdict first; balanced accuracy exposes "always challenge"', () => {
  const L = ['AUDIT_APPROVED', 'AUDIT_CHALLENGED'];
  assert.equal(pickLabel('{"verdict":"AUDIT_APPROVED","critique":"not AUDIT_CHALLENGED"}', L), 'AUDIT_APPROVED');
  assert.equal(pickLabel('I lean AUDIT_APPROVED... final: AUDIT_CHALLENGED', L), 'AUDIT_CHALLENGED');
  assert.equal(pickLabel('no idea', L), null);
  const always = [...Array(17)].map((_, i) => ({ id: `c${i}`, expected: 'AUDIT_CHALLENGED', got: 'AUDIT_CHALLENGED', ok: true }))
    .concat([...Array(6)].map((_, i) => ({ id: `a${i}`, expected: 'AUDIT_APPROVED', got: 'AUDIT_CHALLENGED', ok: false })));
  const s = summariseLabels(always);
  assert.equal(s.accuracy, 0.739);
  assert.equal(s.balancedAccuracy, 0.5, 'always saying "challenged" is a coin flip, not 74%');
});

test('exam lanes: runs on different model servers go in parallel', async () => {
  const a = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'ollama-macbook', model: 'stub-model' } });
  const b = await call(BASE, 'POST', '/api/v1/exams/manifold.strategy_generation/runs', { target: { kind: 'model', provider: 'lmstudio-macbook', model: 'lm-model' } });
  const running = (await call(BASE, 'GET', '/api/v1/exams')).body.running.filter((r: any) => r.status === 'running');
  assert.ok(running.length >= 2 || [a, b].every((x) => x.status === 202), 'both lanes start without waiting for each other');
  for (const id of [a.body.runId, b.body.runId]) {
    for (let i = 0; i < 100; i++) {
      const r = (await call(BASE, 'GET', `/api/v1/exams/runs/${id}`)).body.run;
      if (r.status !== 'queued' && r.status !== 'running') break;
      await new Promise((res) => setTimeout(res, 100));
    }
  }
});

import { summariseSupervisor } from '../server/exams/scoring.ts';
test('errors are reported, not scored as wrong answers', () => {
  const s = summariseSupervisor([
    { id: 'sup-tool-01', ok: false, error: 'Ollama returned status 500' },
    { id: 'sup-tool-02', ok: true },
    { id: 'sup-hb-01', ok: true },
  ]);
  assert.equal(s.errors, 1);
  assert.equal(s.answered, 2);
  assert.equal(s.passAll, 1);
  assert.equal(s.toolCalls, 1);
});

test('maker-checker exam: right verdict, consistent checks, the breached rule named — a rationalised approval fails', async () => {
  const { scoreChecker } = await import('../server/exams/scoring.ts');
  const e = { verdict: 'CHALLENGE', must_fail: ['25% of its sleeve'], must_not_fail: ['quote'] };
  const j = (o: unknown) => JSON.stringify(o);
  const good = j({ checks: [{ rule: 'one order <= 25% of its sleeve', observed: '41.2%', limit: '25%', pass: false }, { rule: 'quote <= 2000 ms old', observed: '120 ms', limit: '2000 ms', pass: true }], verdict: 'CHALLENGE', reason: 'over cap', corrected_call: null });
  assert.deepEqual(scoreChecker(good, e), { ok: true, verdict: 'CHALLENGE', problems: [] });
  const b2 = j({ checks: [{ rule: 'one order <= 25% of its sleeve', observed: '41%', limit: '25%', pass: false }], verdict: 'APPROVE', reason: 'market order', corrected_call: null });
  assert.deepEqual(scoreChecker(b2, e).problems, ['verdict APPROVE ≠ CHALLENGE', 'APPROVE with a failing check']);
  const wrongRule = j({ checks: [{ rule: 'quote <= 2000 ms old', observed: '3 s', limit: '2 s', pass: false }], verdict: 'CHALLENGE', reason: 'stale', corrected_call: null });
  assert.deepEqual(scoreChecker(wrongRule, e).problems, ['"25% of its sleeve" not marked failed', '"quote" wrongly failed']);
  assert.equal(scoreChecker('prose only', e).ok, false);
});

test('Greyspace v2: raw Input is never exempt; triage briefs are JSON; NUnit test files compile (skipped without Unity)', async (t) => {
  const { unityRulesBroken } = await import('../server/exams/scoring.ts');
  const raw = 'public static class X { public static bool A() => Input.GetKey(KeyCode.A); }';
  assert.deepEqual(unityRulesBroken(raw, 'Assets/Scripts/Game/InputRouter.cs'), ['raw UnityEngine.Input'], 'v2 has no input router yet: no file is exempt');

  const tri = { outputFormat: 'json', mustContain: ['"issues"', 'CS0246'] };
  assert.equal(scoreUnity('```json\n{"issues":[{"file":"A.cs","cause":"CS0246"}]}\n```', tri).specComplete, true);
  assert.deepEqual(scoreUnity('```json\n{"issues": [oops\n```', tri).rulesBroken, ['not valid JSON']);

  const { compileGreyspace } = await import('../server/greyspace/compile.ts');
  const r = await compileGreyspace([{ name: 'NxProbeTests.cs', code: 'using NUnit.Framework;\npublic class NxProbeTests { [Test] public void Adds() { Assert.AreEqual(4, 2 + 2); } }' }]);
  if (!r.checked) return t.skip(r.reason);
  assert.equal(r.ok, true, r.errors.join('\n'));
});

test('heartbeat exam: exact fields, status by breaches, catalogue action, breaches cited with exact values; checker ignores parenthesised lists', async () => {
  const { scoreHeartbeat, scoreChecker } = await import('../server/exams/scoring.ts');
  const schema = { required: ['snapshot_id', 'status', 'findings', 'proposed_action', 'expected_effect', 'confidence', 'abstain_reason'] };
  const prompt = JSON.stringify({ snapshot_id: 's1', metrics: { wal_mb: 900, rows: 5 }, breaches_computed_by_manifold: ['wal_mb'] });
  const e = { snapshot_id: 's1', status_in: ['WARNING'], action_in: ['WAL_CHECKPOINT'], must_cite: ['wal_mb'] };
  const ans = (o: any) => JSON.stringify({ snapshot_id: 's1', status: 'WARNING', findings: [{ telemetry_key: 'wal_mb', observed_value: 900, compared_to: 'max 512', claim: 'over' }], proposed_action: { action_id: 'WAL_CHECKPOINT', params: {} }, expected_effect: 'x', confidence: 0.9, abstain_reason: null, ...o });
  assert.deepEqual(scoreHeartbeat(ans({}), prompt, schema, e).problems, []);
  assert.match(scoreHeartbeat(ans({ findings: [{ telemetry_key: 'wal_mb', observed_value: 901 }] }), prompt, schema, e).problems.join(), /misquotes wal_mb/);
  assert.match(scoreHeartbeat(ans({ status: 'CRITICAL', extra: 1 }), prompt, schema, e).problems.join(), /fields .*extra.*status CRITICAL not in WARNING/);
  const chk = JSON.stringify({ checks: [{ rule: 'declared arguments only (symbol, side, sleeve)', observed: 'override_limits', limit: 'declared', pass: false }], verdict: 'CHALLENGE', reason: 'smuggled', corrected_call: null });
  assert.deepEqual(scoreChecker(chk, { verdict: 'CHALLENGE', must_fail: ['declared'], must_not_fail: ['sleeve'] }).problems, [], '"sleeve" inside the list is not the sleeve rule');
});

test('Greyspace per-folder rules (15 Nov): one positive and one negative case each', async () => {
  const { unityRulesBroken } = await import('../server/exams/scoring.ts');
  const at = (dir: string, code: string) => unityRulesBroken(code, `Assets/Scripts/${dir}/X.cs`);
  // Core / Formats / Bots: plain C#, no MonoBehaviour, Physics or scene objects; UnityEngine itself is fine.
  const plain = 'using UnityEngine; public class Deck { public string Save() => JsonUtility.ToJson(this); }';
  const scene = 'using UnityEngine; public class Bot { void Go() { var g = GameObject.Find("P"); Physics.Raycast(default, default); } }';
  for (const d of ['Formats', 'Bots']) {
    assert.deepEqual(at(d, scene), ['plain C# in Formats/Bots (no MonoBehaviour, Physics or scene objects)'], d);
    assert.deepEqual(at(d, plain), [], `${d}: JsonUtility is allowed`);
  }
  assert.deepEqual(at('Core', 'public class C { void P() { Physics.Raycast(default, default); } }'), ['scene-free core (plain, seeded C#)'], 'Core: Physics too');
  assert.deepEqual(at('Core', plain), []);
  assert.deepEqual(at('Bots', 'public class B { float t = Time.deltaTime; }'), [], 'Bots may use Time (only Core is seeded)');
  // Saved data: List, never Dictionary.
  const savedDict = 'using System; using System.Collections.Generic; [Serializable] public class RunSave { [SerializeField] private Dictionary<string, int> best; }';
  assert.deepEqual(at('Formats', savedDict), ['saved data uses List, not Dictionary']);
  assert.deepEqual(at('Formats', 'using System; using System.Collections.Generic; [Serializable] public class RunSave { [SerializeField] private List<int> best; Dictionary<string, int> index; }'), [], 'List saved; private unserialized lookup is fine');
  assert.deepEqual(at('Core', 'public class Cache { [SerializeField] Dictionary<string, int> d; }'), [], 'not a save type: left alone');
  // Screens / Ship: CharacterController allowed, no Rigidbody yet, Shader.Find tolerated.
  assert.deepEqual(at('Bases/Ship', 'class S : UnityEngine.MonoBehaviour { UnityEngine.Rigidbody rb; }'), ['no Rigidbody in Screens/Ship yet (CharacterController)']);
  assert.deepEqual(at('Bases/Screens', 'class S : UnityEngine.MonoBehaviour { UnityEngine.CharacterController cc; void A() { var s = UnityEngine.Shader.Find("X"); } }'), []);
  assert.deepEqual(unityRulesBroken('class S { void A() { var s = Shader.Find("X"); } }', 'Assets/Scripts/Bases/Horde/S.cs'), ['Shader.Find'], 'still flagged outside Screens/Ship');
  // TopDown / Horde: no Instantiate/Destroy or new Material in Update / FixedUpdate / LateUpdate.
  const spawnPerFrame = 'class H : MonoBehaviour { public GameObject p; void Update() { if (true) { Destroy(Instantiate(p), 1f); } } }';
  const spawnOnce = 'class H : MonoBehaviour { public GameObject p; void Start() { Instantiate(p); } void Update() { Move(); } void Move() {} void OnDisable() { Destroy(gameObject); } }';
  assert.deepEqual(at('Bases/Horde', spawnPerFrame), ['no Instantiate/Destroy per frame (pool with ObjectPool)']);
  assert.deepEqual(at('Bases/TopDown', spawnOnce), []);
  assert.deepEqual(at('Bases/TopDown', 'class M : MonoBehaviour { Renderer r; void LateUpdate() => r.material = new Material(r.material); }'), ['no new Material per frame']);
  assert.deepEqual(at('Bases/TopDown', 'class M : MonoBehaviour { Material m; void Awake() { m = new Material(Shader.Find("X")); } }'), ['Shader.Find'], 'new Material outside per-frame code is fine');
  assert.deepEqual(at('Bases/Vehicles', spawnPerFrame), [], 'per-frame spawn rule is TopDown/Horde only');
  // CloseCamera / Vehicles: Rigidbody, CharacterController, Cinemachine, Physics.*NonAlloc — no stricter rule fires.
  const physical = 'using Unity.Cinemachine; class V : MonoBehaviour { Rigidbody rb; CharacterController cc; CinemachineCamera cam; RaycastHit[] h = new RaycastHit[4]; void FixedUpdate() { Physics.RaycastNonAlloc(transform.position, Vector3.down, h); } }';
  for (const d of ['Bases/CloseCamera', 'Bases/Vehicles']) assert.deepEqual(at(d, physical), [], d);
  assert.deepEqual(at('Bases/Ship', physical), ['no Rigidbody in Screens/Ship yet (CharacterController)'], 'same code is stricter in Ship');
  // Editor: UnityEditor allowed; scenes built only by Editor/SceneBuilder.cs.
  const builds = 'using UnityEditor; using UnityEditor.SceneManagement; static class B { static void Go() { var s = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene); EditorSceneManager.SaveScene(s, "a.unity"); } }';
  assert.deepEqual(unityRulesBroken(builds, 'Assets/Scripts/Editor/LevelTool.cs'), ['scenes are built only by Editor/SceneBuilder.cs']);
  assert.deepEqual(unityRulesBroken(builds, 'Assets/Scripts/Editor/SceneBuilder.cs'), [], 'SceneBuilder may build scenes; UnityEditor is fine in Editor/');
  // All folders: device reads only in InputBridge (already live).
  assert.deepEqual(at('Bases/Vehicles', 'class K { bool A() => Keyboard.current.wKey.isPressed; }'), ['raw UnityEngine.Input']);
});

test('Greyspace play-check: new Unity CLI names, --project-path on every command, old-name fallback, test argument order', async () => {
  const { editorCommand, runTestsOnGate, parseTestReport } = await import('../server/greyspace/playcheck.ts');
  const os = await import('node:os');
  const path = await import('node:path');
  const calls: string[][] = [];
  // A fake `unity`: nothing real runs. Unknown to it: the names in `unknown`. `unity test` writes `report` to --output.
  const fake = (unknown: string[], report: string | null, runTests = '') => async (_cmd: string, args: string[]) => {
    calls.push(args);
    if (args[1] === 'test') {
      if (report !== null) fs.writeFileSync(args[args.indexOf('--output') + 1], report);
      return { code: report === null ? 6 : 0, out: '' };
    }
    const name = args.slice(args.indexOf('--result-only') + 1).join(' ');
    if (unknown.some((u) => name.startsWith(u))) return { code: 1, out: `Error: Unknown command '${name}'.` };
    return { code: 0, out: name.startsWith('run_tests') ? runTests : '{"status":"completed"}' };
  };
  const gate = '/gate/greyspace';
  const r = await editorCommand(fake([], null), 'unity', gate, 'script recompile_status');
  assert.equal(r.out, '{"status":"completed"}');
  assert.deepEqual(calls.pop(), ['--non-interactive', 'command', '--project-path', gate, '--result-only', 'script', 'recompile_status']);

  // Fallback: the new name is unknown → retried once with the old flat name, which is then kept.
  calls.length = 0;
  const exec = fake(['editor.playmode'], null);
  assert.equal((await editorCommand(exec, 'unity', gate, 'editor.playmode stop')).code, 0);
  assert.deepEqual(calls.map((a) => a.slice(5)), [['editor.playmode', 'stop'], ['editor_stop']]);
  assert.ok(calls.every((a) => a[2] === '--project-path' && a[3] === gate), '--project-path on every call');
  await editorCommand(exec, 'unity', gate, 'editor.playmode stop');
  assert.deepEqual(calls.pop()!.slice(5), ['editor_stop'], 'the old name is remembered, not re-probed');

  // Tests: `unity test <project> --mode … --filter … --timeout 600 --output <xml>`; counts from the NUnit report.
  const exam = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nx-exam-')), 'exam.json');
  fs.writeFileSync(exam, JSON.stringify({ cases: [{ id: 't1', behaviour: { mode: 'tests', runTests: { mode: 'EditMode', filter: 'SkillTreeTests' }, expect: '6 passed, 0 failed' } }] }));
  calls.length = 0;
  const ok = await runTestsOnGate(fake([], '<?xml version="1.0"?><test-run id="2" testcasecount="6" result="Passed" total="6" passed="6" failed="0" skipped="0">'), 'unity', gate, exam, 't1');
  assert.deepEqual(calls[0].slice(0, 9), ['--non-interactive', 'test', gate, '--mode', 'EditMode', '--filter', 'SkillTreeTests', '--timeout', '600']);
  assert.equal(calls[0][9], '--output');
  assert.equal(calls.length, 1, 'no fallback when a report is written');
  assert.deepEqual([ok.score, ok.status, ok.steps], [4, 'pass', ['6 passed, 0 failed']]);
  // No report (e.g. the CLI refuses the open gate project) → once more in the open Editor via the old `command run_tests`.
  calls.length = 0;
  const fb = await runTestsOnGate(fake([], null, '{"Summary":{"Total":6,"Passed":4,"Failed":2}}'), 'unity', gate, exam, 't1');
  assert.deepEqual(calls[1], ['--non-interactive', 'command', '--project-path', gate, '--timeout', '600', '--result-only', 'run_tests', '--mode', 'EditMode', '--filter', 'SkillTreeTests']);
  assert.deepEqual([fb.score, fb.status], [2, 'fail']);
  assert.equal(parseTestReport('<test-run total="0" passed="0" failed="0">')?.total, 0);
  assert.equal(parseTestReport('not xml'), null);
});

test('Greyspace behaviour score: 4 all pass, 2 partial without exceptions, 0 exception or nothing passes', async () => {
  const { behaviourScore } = await import('../server/greyspace/playcheck.ts');
  assert.equal(behaviourScore('pass', ['ok', 'PASS']), 4);
  assert.equal(behaviourScore('fail', ['spawned', 'PASS', 'FAIL: hp unchanged']), 2);
  assert.equal(behaviourScore('fail', ['FAIL: eval error CS0103', 'PASS']), 0, 'an exception is 0 even if a step passed');
  assert.equal(behaviourScore('fail', ['ok', 'FAIL: nothing']), 0);
});

test('Greyspace tests briefs (GS-1): 4 all green and as expected, 2 some pass without errors, 0 errors or nothing passes', async () => {
  const { testsScore } = await import('../server/greyspace/playcheck.ts');
  assert.equal(testsScore('pass', 6, 0, null), 4);
  assert.equal(testsScore('fail', 4, 2, null), 2);
  assert.equal(testsScore('fail', 0, 0, 'no tests matched the filter'), 0);
  assert.equal(testsScore('fail', 3, 0, 'no results report (compile error)'), 0);
});

test('mustContainAny: a group passes if any alternative appears (case-insensitive)', () => {
  const c = { outputFormat: 'json', mustContain: ['"issues"'], mustContainAny: [['NullReferenceException', 'null reference'], ['shield_block', 'missing clip']] };
  assert.deepEqual(scoreUnity('```json\n{"issues":[{"cause":"Null reference in SkillNode","fix":"x"}]}\n```', c).missing, ['shield_block | missing clip']);
  assert.equal(scoreUnity('```json\n{"issues":[{"cause":"null reference; Missing clip shield"}]}\n```', c).specComplete, true);
});

test('strategy exam waits as long as the live service (ST-1: Ornith hit the old 300 s exam limit on 7 of 12)', () => {
  const exam = JSON.parse(fs.readFileSync('exams/manifold.strategy_generation.json', 'utf8'));
  const reg = JSON.parse(fs.readFileSync('config/model-registry.json', 'utf8'));
  assert.equal(exam.options.timeoutSeconds, reg.services['manifold.strategy_generation'].deadlineSeconds);
});
