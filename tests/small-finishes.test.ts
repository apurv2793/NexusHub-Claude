import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { productRules } from '../shared/products.ts';
import { cleanTemplate } from '../shared/chatTemplates.ts';

// Small finishes (28 Nov): New chat's saved templates (a plain JSON file; delete = Trash) and a product's own rules
// for the Move to… dialog (read from its services' data rules).
const srv = testServer(3947);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-small-'));
const file = path.join(dir, 'chat-templates.json'), trash = path.join(dir, 'trash');
before(() => srv.start({ NEXUSHUB_CHAT_TEMPLATES_FILE: file, NEXUSHUB_TRASH_DIR: trash }));
after(() => srv.stop());
const T = '/api/v1/workspace/templates';
const setup = { mode: 'debate', seats: [{ key: 'cloud:claude', model: 'opus', role: 'For' }, { key: 'ollama-macbook/qwen3', role: 'Against' }], judge: 'you', rounds: 4, review: 'auto', autoSend: true };

test('cleanTemplate keeps the launcher setup and refuses what is not one', () => {
  const ok = cleanTemplate({ name: '  Duel at night ', setup });
  assert.ok(typeof ok !== 'string');
  assert.equal(ok.name, 'Duel at night');
  assert.deepEqual(ok.setup.seats[0], { key: 'cloud:claude', model: 'opus', role: 'For' });
  assert.equal(ok.setup.rounds, 4);
  assert.match(String(cleanTemplate({ name: '', setup })), /name/i);
  assert.match(String(cleanTemplate({ name: 'x', setup: { ...setup, mode: 'loud' } })), /run type/i);
  assert.match(String(cleanTemplate({ name: 'x', setup: { ...setup, seats: [] } })), /seat/i);
  assert.match(String(cleanTemplate({ name: 'x', setup: { ...setup, rounds: 99 } })), /rounds/i);
});

test('save a template, list it, same name replaces it, delete moves it to the Trash', async () => {
  assert.deepEqual((await call(srv.base, 'GET', T)).body.templates, []);
  const a = await call(srv.base, 'POST', T, { name: 'Night debate', setup });
  assert.equal(a.status, 200);
  assert.equal(a.body.template.name, 'Night debate');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).templates.length, 1, 'kept in the plain file');
  assert.equal((await call(srv.base, 'POST', T, { name: 'Bad', setup: { ...setup, seats: [] } })).status, 400);
  const b = await call(srv.base, 'POST', T, { name: 'night debate', setup: { ...setup, rounds: 2 } });
  assert.equal(b.body.templates.length, 1, 'same name (any case) replaces the old one');
  assert.equal(b.body.templates[0].setup.rounds, 2);
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith('chat-template-')), 'the replaced one went to the Trash');
  const id = b.body.template.id;
  const before = fs.readdirSync(trash).length;
  const d = await call(srv.base, 'DELETE', `${T}/${id}`);
  assert.equal(d.status, 200);
  assert.deepEqual(d.body.templates, []);
  assert.equal(fs.readdirSync(trash).length, before + 1, 'a copy went to the Trash');
  assert.equal((await call(srv.base, 'DELETE', `${T}/${id}`)).status, 404);
});

test("productRules reads a product's own rules from its services, first sentence each, no repeats", () => {
  const svc = [
    { id: 'manifold.supervisor', dataRule: 'Paper money only. No live orders.' },
    { id: 'manifold.validator', dataRule: 'Paper money only.' },
    { id: 'manifold.heartbeat', dataRule: 'No model sees the keys.' },
    { id: 'ashbound.engine', dataRule: 'Engine code stays in its repo.' },
    { id: 'nexushub.content_video', notes: 'CineForge pipeline', dataRule: 'Frames are kept 30 days.' },
  ];
  assert.deepEqual(productRules('Manifold', svc), ['Paper money only']);
  assert.deepEqual(productRules('ashbound', svc), ['Engine code stays in its repo']);
  assert.deepEqual(productRules('CineForge', svc), ['Frames are kept 30 days']);
  assert.deepEqual(productRules('SIDESHOW', svc), []);
  assert.deepEqual(productRules('Nope', svc), []);
});
