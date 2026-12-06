import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openAiStub, sleep } from './helpers.ts';
import { beginCall, endCall } from '../server/services/activeWork.ts';
import { enqueue, lineup } from '../server/services/machineQueue.ts';
import type { ModelProvider } from '../shared/types.ts';

// Owner, 6 Dec: products go first. A chat turn on the Mac waits while a product call runs on the Mac (LM Studio and
// Ollama share its memory, so they are one machine), and starts as soon as the call ends.
test('a chat turn waits for a product call on the same machine, then runs', async () => {
  const stub = await openAiStub({ ps: [{ name: 'stub-model', size_vram: 1e9 }] });
  try {
    const mac = { id: 'ollama-macbook', name: 'Mac Ollama', type: 'ollama', baseUrl: stub.origin, status: 'online' } as unknown as ModelProvider;
    const product = beginCall('greyspace.unity_code', 'lmstudio-macbook', 'poolside/laguna-s-2.1');
    let ran = false;
    const job = enqueue({ chatId: 'c1', n: 0, i: 0, label: 'turn', provider: mac, model: 'stub-model', run: async () => { ran = true; } });
    await sleep(300);
    assert.equal(ran, false, 'held while the product call runs');
    assert.match(lineup()[0].parked?.reason ?? '', /products go first/);
    endCall(product);
    await job;
    assert.ok(ran, 'ran once the product call ended');
  } finally { stub.close(); }
});
