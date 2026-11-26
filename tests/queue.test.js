import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, db } from './helpers.js';
const { enqueue, claim, fail, complete, recoverStale, unblock } = await import('../src/queue/queue.js');
const { IntegrationUnavailableError } = await import('../src/core/errors.js');

beforeEach(resetDb);
after(() => db.closePool());

test('dedupe: o mesmo passo não fica ativo duas vezes', async () => {
  assert.ok(await enqueue('publish', { dedupeKey: 'publish:x' }));
  assert.equal(await enqueue('publish', { dedupeKey: 'publish:x' }), null);
  const j = await claim();
  await complete(j);
  assert.ok(await enqueue('publish', { dedupeKey: 'publish:x' }), 'após concluir, pode enfileirar de novo');
});

test('dois workers não pegam o mesmo job', async () => {
  await enqueue('a'); await enqueue('b');
  const [x, y, z] = await Promise.all([claim(null, 'w1'), claim(null, 'w2'), claim(null, 'w3')]);
  const ids = [x, y, z].filter(Boolean).map((j) => j.id);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
});

test('falha comum: nova tentativa com backoff; esgotou: dead', async () => {
  await enqueue('x', { maxAttempts: 2 });
  let j = await claim();
  assert.equal(await fail(j, new Error('boom')), 'retry');
  await db.query(`UPDATE jobs SET run_after=now()`);
  j = await claim();
  assert.equal(await fail(j, new Error('boom')), 'dead');
});

test('integração indisponível bloqueia sem gastar tentativa e pode ser liberada', async () => {
  await enqueue('publish');
  const j = await claim();
  assert.equal(await fail(j, new IntegrationUnavailableError('meta')), 'blocked');
  const row = await db.one('SELECT status, attempts FROM jobs WHERE id=$1', [j.id]);
  assert.deepEqual([row.status, row.attempts], ['blocked', 0]);
  assert.equal(await unblock({ type: 'publish' }), 1);
  assert.ok(await claim());
});

test('jobs travados por worker que caiu são recuperados', async () => {
  await enqueue('video');
  const j = await claim();
  await db.query(`UPDATE jobs SET locked_at = now() - interval '2 hours' WHERE id=$1`, [j.id]);
  assert.equal(await recoverStale(30), 1);
  assert.ok(await claim());
});
