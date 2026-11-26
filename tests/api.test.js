import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { resetDb, db, createContent } from './helpers.js';
const { createApp } = await import('../src/dashboard/server.js');
const { createUser } = await import('../src/core/auth.js');

let server; let base;
const auth = (u, p) => ({ Authorization: `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}` });
const call = (path, { method = 'GET', headers = {}, body } = {}) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });

before(async () => {
  await resetDb();
  await createUser({ email: 'ver@teste', name: 'Leitura', role: 'viewer', password: 'senha-forte-123' });
  await createUser({ email: 'ana@teste', name: 'Ana', role: 'approver', password: 'senha-forte-456' });
  server = createApp().listen(0); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.closePool(); });

test('sem login: 401; senha errada: 401', async () => {
  assert.equal((await call('/api/overview')).status, 401);
  assert.equal((await call('/api/overview', { headers: auth('ana@teste', 'errada') })).status, 401);
});

test('leitura não aprova; aprovadora aprova', async () => {
  const c = await createContent({ status: 'aguardando_aprovacao' });
  assert.equal((await call(`/api/contents/${c.id}/approve`, { method: 'POST', headers: auth('ver@teste', 'senha-forte-123'), body: {} })).status, 403);
  const r = await call(`/api/contents/${c.id}/approve`, { method: 'POST', headers: auth('ana@teste', 'senha-forte-456'), body: {} });
  assert.equal(r.status, 200);
  assert.equal((await db.one('SELECT approved_by FROM content_items WHERE id=$1', [c.id])).approved_by, 'ana@teste');
});

test('aprovadora não muda o modo nem desliga o botão de interrupção', async () => {
  const h = auth('ana@teste', 'senha-forte-456');
  assert.equal((await call('/api/settings/mode', { method: 'POST', headers: h, body: { mode: 'automatico' } })).status, 403);
  assert.equal((await call('/api/kill-switch', { method: 'POST', headers: h, body: { active: true, reason: 'teste' } })).status, 200);
  assert.equal((await call('/api/kill-switch', { method: 'POST', headers: h, body: { active: false } })).status, 403);
});

test('token interno (n8n) dispara gatilhos', async () => {
  const r = await call('/api/triggers/account', { method: 'POST', headers: { Authorization: 'Bearer token-interno-teste' }, body: {} });
  assert.equal(r.status, 200);
  assert.equal((await call('/api/triggers/account', { method: 'POST', headers: { Authorization: 'Bearer errado' }, body: {} })).status, 401);
});

test('webhook da Meta exige assinatura válida', async () => {
  const body = JSON.stringify({ entry: [{ changes: [{ field: 'comments', value: { id: 'wc1', text: 'Como funciona?', from: { username: 'joao' }, media: { id: 'X' } } }] }] });
  const bad = await fetch(base + '/webhooks/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=00' }, body });
  assert.equal(bad.status, 401);
  const sig = `sha256=${crypto.createHmac('sha256', 'segredo-app-teste').update(body).digest('hex')}`;
  const ok = await fetch(base + '/webhooks/meta', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig }, body });
  assert.equal(ok.status, 200);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(await db.one(`SELECT id FROM interactions WHERE external_id='wc1'`));
});
