import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { chatNeeds, needsToAlert, sortNeeds, type Need } from '../shared/needs.ts';

// Phase 10 (HM-2, HM-3, FG-1, owner 25 Nov): one feed of what waits for the owner. "⛔ Stopping a run" first (longest
// waiting first), "☕ When you have time" below; each item has an area (Chats / Projects / Models). The frame's badge and
// counter show the stopping count; only stopping items may alert the phone, once each, while fresh.
const T = (min: number) => new Date(Date.parse('2026-11-27T08:00:00.000Z') - min * 60_000).toISOString();
const ans = (x: Record<string, unknown>) => ({ seat: 's1', role: 'AI', round: 1, key: 'local:ollama-macbook/x', label: 'X', kind: 'local', state: 'done', prompt: 'P', text: 'T', by: 'model', ms: 1, machine: null, error: null, kept: false, ...x });
const chat = (id: string, x: Record<string, unknown>, entries: unknown[]) => ({ id, title: `Chat ${id}`, mode: 'single', slots: [], rounds: 1, judge: null, projectId: null, movedAt: null, createdAt: T(90), updatedAt: T(10), entries, ...x });
const CHATS = [
  chat('qwen', { projectId: 'p1' }, [{ q: 'Q', at: T(50), answers: [ans({ key: 'cloud:alibaba', label: 'Qwen', kind: 'cloud', state: 'paste', text: null, sentAt: T(40) })] }]),
  chat('claude', {}, [{ q: 'Q', at: T(30), answers: [ans({ key: 'cloud:claude', label: 'Claude', kind: 'cloud', state: 'pending', text: null })] }]),
  chat('recipe', {}, [{ q: 'Q', at: T(70), recipeWait: 'Decide: keep the draft or send it back', answers: [ans({})] }]),
  chat('debate', { mode: 'debate', rounds: 2, review: 'each' }, [{ q: 'Q', at: T(20), answers: [ans({ role: 'For', round: 1 }), ans({ role: 'Against', round: 1 }), ans({ role: 'For', round: 2, state: 'pending', prompt: null, text: null })] }]),
  chat('auto', { mode: 'debate', rounds: 2, review: 'auto' }, [{ q: 'Q', at: T(20), answers: [ans({ role: 'For', round: 1 }), ans({ role: 'For', round: 2, state: 'pending', prompt: null, text: null })] }]),
  chat('fine', {}, [{ q: 'Q', at: T(5), answers: [ans({})] }]),
  chat('notyet', {}, [{ q: 'Q', at: T(5), answers: [ans({ key: 'cloud:alibaba', kind: 'cloud', state: 'paste', prompt: null, text: null })] }]),
];

test('chat items: what stops a run, in which area, longest waiting first', () => {
  const items = sortNeeds(chatNeeds(CHATS as never, [{ id: 'p1', name: 'Proj' }]));
  assert.deepEqual(items.map((n) => [n.key.split(':')[0], n.chatId, n.area, n.stops]), [
    ['recipe_wait', 'recipe', 'chats', true],
    ['turn_waiting', 'qwen', 'projects', true],
    ['claude_send', 'claude', 'chats', true],
    ['round_review', 'debate', 'chats', true],
  ]);
  assert.match(items[1].title, /Qwen's turn waits for you/);
  assert.match(items[1].why, /typed in its terminal: press Enter there/);
  assert.equal(items[1].link, '/chats/c/qwen');
  assert.match(items[3].title, /Round 1 is done/);
});

test('phone alerts: stopping items only, once each, only while fresh', () => {
  const now = Date.parse('2026-11-27T08:00:00.000Z');
  const n = (key: string, stops: boolean, min: number): Need => ({ key, stops, area: 'chats', at: T(min), title: key, why: '', link: '/' });
  const r = needsToAlert([n('a', true, 5), n('b', false, 1), n('c', true, 90), n('d', true, 2)], ['d'], now);
  assert.deepEqual(r.send.map((x) => x.key), ['a'], 'not when-you-have-time, not stale (over 30 min), not twice');
  assert.deepEqual(r.alerted.sort(), ['a', 'c', 'd'], 'a stale stopping item is remembered without alerting');
});

const srv = testServer(3923);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-needs-'));
before(async () => {
  fs.writeFileSync(path.join(dir, 'workspace.json'), JSON.stringify({ undo: null, projects: [{ id: 'p1', name: 'Proj', goal: 'g', done: '', deadline: '', team: [], runType: 'single', machines: [], toolbelt: 'all', folder: '', rules: [], product: null, movedAt: null, createdAt: T(90), updatedAt: T(90) }], chats: CHATS }));
  await srv.start({ NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_RUNS_DIR: path.join(dir, 'runs') });
});
after(() => srv.stop());

test('one feed for Home and the frame: the badge count is the Home "Stopping a run" count', async () => {
  const f = (await call(srv.base, 'GET', '/api/v1/needs')).body;
  const stopping = f.items.filter((x: any) => x.stops);
  assert.equal(f.stopping, stopping.length);
  assert.equal(f.stopping, 4);
  assert.ok(f.items.slice(0, 4).every((x: any) => x.stops), 'stopping items first');
  const today = (await call(srv.base, 'GET', '/api/v1/today')).body.needsYou;
  assert.equal(today.filter((x: any) => x.stops).length, f.stopping, 'Home reads the same items');
  assert.ok(today.every((x: any) => typeof x.stops === 'boolean' && ['chats', 'projects', 'models', 'settings'].includes(x.area)), 'every item says whether it stops a run and where it belongs');
});
