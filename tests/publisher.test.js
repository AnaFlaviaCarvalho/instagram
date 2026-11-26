import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resetDb, db, createContent, FakeMeta } from './helpers.js';
const { publishContent } = await import('../src/orchestrator/publisher.js');
const { setMode, setKillSwitch } = await import('../src/core/settings.js');
const { config } = await import('../src/config.js');

const videoFile = path.join(config.storageDir, 'fixtures', 'v.mp4');
fs.mkdirSync(path.dirname(videoFile), { recursive: true }); fs.writeFileSync(videoFile, 'x');

async function approved(extra = {}) {
  return createContent({ status: 'publicando', caption: `Legenda ${Math.random()}`, approval_status: 'aprovado', approved_by: 'ana@teste',
    requires_human_approval: false, files: JSON.stringify({ video: videoFile }), ...extra });
}

beforeEach(resetDb);
after(() => db.closePool());

test('modo rascunho nunca publica', async () => {
  const m = new FakeMeta();
  await assert.rejects(publishContent(await approved(), { metaClient: m }), /rascunho/);
  assert.equal(m.calls.length, 0);
});

test('botão de interrupção geral impede publicação', async () => {
  await setMode('aprovacao', 't'); await setKillSwitch(true, 'teste', 't');
  await assert.rejects(publishContent(await approved(), { metaClient: new FakeMeta() }), (e) => e.code === 'KILL_SWITCH');
});

test('sem aprovação, ou conteúdo sensível aprovado só pelo sistema, não publica', async () => {
  await setMode('automatico', 't');
  await assert.rejects(publishContent(await approved({ approval_status: 'pendente' }), { metaClient: new FakeMeta() }), /aprovação/);
  await assert.rejects(publishContent(await approved({ requires_human_approval: true, sensitivity_flags: '{preco}', approved_by: 'sistema:regras_automaticas', pre_authorized: true }), { metaClient: new FakeMeta() }), /humana/);
});

test('modo automático exige pré-autorização', async () => {
  await setMode('automatico', 't');
  await assert.rejects(publishContent(await approved({ approved_by: 'sistema:regras_automaticas' }), { metaClient: new FakeMeta() }), /pré-autorizado/);
  const ok = await publishContent(await approved({ approved_by: 'sistema:regras_automaticas', pre_authorized: true }), { metaClient: new FakeMeta() });
  assert.ok(ok.permalink);
});

test('publica, confirma pela API e devolve o permalink', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta();
  const r = await publishContent(await approved(), { metaClient: m });
  assert.equal(r.mediaId, 'M1');
  assert.equal(r.permalink, 'https://www.instagram.com/reel/M1/');
  assert.deepEqual(m.calls.map((c) => c[0]), ['limit', 'createResumable', 'upload', 'status', 'publish', 'getMedia']);
});

test('falha de rede no media_publish não duplica o post', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta({ failPublishOnce: true });
  const c = await approved();
  const r = await publishContent(c, { metaClient: m });
  assert.equal(r.mediaId, 'M1', 'o post feito antes do erro foi localizado');
  assert.equal(m.media.length, 1);
});

test('nova tentativa com container já publicado recupera o post em vez de recriar', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta();
  const c = await approved();
  await publishContent(c, { metaClient: m });
  const again = await db.one('SELECT * FROM content_items WHERE id=$1', [c.id]); // ig_media_id ainda não gravado (simula queda)
  const r = await publishContent(again, { metaClient: m });
  assert.equal(r.mediaId, 'M1');
  assert.equal(m.calls.filter((x) => x[0] === 'publish').length, 1);
});

test('conteúdo já publicado não é publicado de novo', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta();
  const r = await publishContent(await approved({ ig_media_id: 'M9', ig_permalink: 'https://instagram.com/p/M9' }), { metaClient: m });
  assert.equal(r.alreadyPublished, true);
  assert.equal(m.calls.length, 0);
});

test('sem permalink retornado, não considera publicado', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta();
  m.getMedia = async () => ({ id: 'M1' });
  await assert.rejects(publishContent(await approved(), { metaClient: m }), (e) => e.code === 'NOT_CONFIRMED');
});

test('vídeo ainda processando: tenta de novo depois, sem publicar', async () => {
  await setMode('aprovacao', 't');
  const m = new FakeMeta({ containerStatus: 'IN_PROGRESS' });
  await assert.rejects(publishContent(await approved(), { metaClient: m }), (e) => e.code === 'META_PROCESSING');
  assert.equal(m.calls.filter((x) => x[0] === 'publish').length, 0);
});

test('limite diário de posts é respeitado', async () => {
  await setMode('aprovacao', 't');
  await createContent({ status: 'concluido', published_at: new Date(), ig_media_id: 'A' });
  await createContent({ status: 'concluido', published_at: new Date(), ig_media_id: 'B' });
  await assert.rejects(publishContent(await approved(), { metaClient: new FakeMeta() }), (e) => e.code === 'DAILY_LIMIT');
});
