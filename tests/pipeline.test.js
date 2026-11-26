import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resetDb, db, createContent } from './helpers.js';
const { registerMock } = await import('../src/llm/client.js');
const { EXAMPLE_REEL_SCRIPT } = await import('../src/agents/mocks.js');
const { enqueue } = await import('../src/queue/queue.js');
const { drain } = await import('../src/orchestrator/worker.js');
const { approve, reject, processInteraction } = await import('../src/orchestrator/handlers.js');
const { setMode } = await import('../src/core/settings.js');
const { probe } = await import('../src/video/ffmpeg.js');
const { recordUsage, assertBudget } = await import('../src/core/spend.js');
const { TRIGGERS } = await import('../src/orchestrator/triggers.js');

// Roteiro curto para o teste rodar rápido (9 s).
const SHORT = { ...structuredClone(EXAMPLE_REEL_SCRIPT), scenes: EXAMPLE_REEL_SCRIPT.scenes.slice(0, 2).map((s) => ({ ...s, duration_s: 3 })) };
registerMock('copywriter', async (input) => (/PROIBIDO/.test(input) ? { ...SHORT, caption: 'Contemplação garantida em 30 dias!' } : SHORT));

beforeEach(resetDb);
after(() => db.closePool());

const statusOf = async (id) => (await db.one('SELECT status FROM content_items WHERE id=$1', [id])).status;

test('fluxo completo: pauta → roteiro → visual → vídeo real → validação → aguardando aprovação', async () => {
  const c = await createContent({ theme: 'Como funciona o consórcio de imóvel' });
  await enqueue('script', { contentId: c.id, dedupeKey: `script:${c.id}` });
  const steps = await drain();
  assert.deepEqual(steps.map((s) => [s.type, s.ok]), [['script', true], ['visual', true], ['video', true], ['validate', true]]);
  const row = await db.one('SELECT * FROM content_items WHERE id=$1', [c.id]);
  assert.equal(row.status, 'aguardando_aprovacao');
  assert.equal(row.requires_human_approval, true, 'fala de lance/taxa → exige humano');
  assert.ok(row.sensitivity_flags.includes('condicoes'));
  const info = await probe(row.files.video);
  assert.equal(info.video.width, 1080); assert.equal(info.video.height, 1920);
  assert.equal(info.video.codec, 'h264'); assert.equal(info.audio.codec, 'aac');
  assert.ok(Math.abs(info.duration - 9) < 0.2);
  assert.ok(fs.existsSync(row.files.cover));
  const assets = await db.many('SELECT kind, license FROM media_assets WHERE content_id=$1', [c.id]);
  assert.ok(assets.every((a) => a.license), 'toda mídia tem licença registrada');
  const hist = await db.many('SELECT to_status FROM content_status_history WHERE content_id=$1 ORDER BY id', [c.id]);
  assert.deepEqual(hist.map((h) => h.to_status), ['roteirizado', 'visual_pronto', 'video_pronto', 'validado', 'aguardando_aprovacao']);
});

test('aprovação: no modo rascunho não agenda; no modo aprovação agenda a publicação', async () => {
  const a = await createContent({ status: 'aguardando_aprovacao' });
  assert.equal((await approve(a.id, 'ana@teste')).scheduled, false);
  assert.equal(await statusOf(a.id), 'aprovado');
  await setMode('aprovacao', 't');
  const b = await createContent({ status: 'aguardando_aprovacao' });
  assert.equal((await approve(b.id, 'ana@teste')).scheduled, true);
  assert.equal(await statusOf(b.id), 'agendado');
  assert.ok(await db.one(`SELECT id FROM jobs WHERE content_id=$1 AND type='publish' AND status='queued'`, [b.id]));
});

test('pedir ajustes devolve ao roteirista com as observações', async () => {
  const c = await createContent({ status: 'aguardando_aprovacao' });
  await reject(c.id, 'ana@teste', 'Trocar o gancho', { requestChanges: true });
  const row = await db.one('SELECT status, approval_notes FROM content_items WHERE id=$1', [c.id]);
  assert.deepEqual([row.status, row.approval_notes], ['planejado', 'Trocar o gancho']);
  assert.ok(await db.one(`SELECT id FROM jobs WHERE content_id=$1 AND type='script' AND status='queued'`, [c.id]));
});

test('promessa proibida bloqueia o conteúdo na validação', async () => {
  const c = await createContent({ format: 'carrossel', theme: 'PROIBIDO' });
  registerMock('copywriter', async () => ({ ...SHORT, scenes: [], slides: [{ title: 'Capa', body: 'Texto' }], hook: { text: 'x', on_screen_text: '', duration_s: 0 }, caption: 'Contemplação garantida em 30 dias!' }));
  await enqueue('script', { contentId: c.id });
  await drain();
  const row = await db.one('SELECT status, last_error FROM content_items WHERE id=$1', [c.id]);
  assert.equal(row.status, 'bloqueado');
  assert.match(row.last_error, /contemplação/i);
  registerMock('copywriter', async () => SHORT);
});

test('modo automático aprova sozinho só o que foi pré-autorizado e não é sensível', async () => {
  await setMode('automatico', 't');
  registerMock('copywriter', async () => ({ ...SHORT, scenes: [], slides: [{ title: 'Bastidores', body: 'Como organizo meu dia' }, { title: 'Fim', body: 'Me acompanhe' }], hook: { text: 'x', on_screen_text: '', duration_s: 0 }, caption: 'Bastidores do meu dia de trabalho em Petrópolis.', hashtags: ['petropolis'] }));
  const c = await createContent({ format: 'carrossel', pillar: 'institucional', pre_authorized: true });
  await enqueue('script', { contentId: c.id }); await drain({ types: ['script', 'visual', 'video', 'validate'] });
  assert.equal(await statusOf(c.id), 'agendado');
  const d = await createContent({ format: 'carrossel', pillar: 'institucional', pre_authorized: false });
  await enqueue('script', { contentId: d.id }); await drain({ types: ['script', 'visual', 'video', 'validate'] });
  assert.equal(await statusOf(d.id), 'aguardando_aprovacao');
  registerMock('copywriter', async () => SHORT);
});

test('pesquisa e planejamento criam conteúdos com dedupe por período', async () => {
  assert.ok(await TRIGGERS.research());
  assert.equal(await TRIGGERS.research(), null, 'mesmo dia não duplica');
  await drain({ types: ['research'] });
  await TRIGGERS.plan({ startDate: '2026-11-30' });
  await drain({ types: ['plan'] });
  const n = await db.one(`SELECT COUNT(*)::int AS n FROM content_items WHERE status='planejado'`);
  assert.equal(n.n, 3);
});

test('comentário com interesse vira lead sem consentimento e resposta pendente de aprovação', async () => {
  const r = await processInteraction({ channel: 'comentario', externalId: 'c1', author: 'maria', text: 'Quero saber quanto fica uma carta para casa' });
  assert.equal(r.classification, 'oportunidade');
  const it = await db.one(`SELECT reply_status, lead_id FROM interactions WHERE external_id='c1'`);
  assert.equal(it.reply_status, 'pendente');
  const lead = await db.one('SELECT status, consent_at FROM leads WHERE id=$1', [it.lead_id]);
  assert.deepEqual([lead.status, lead.consent_at], ['novo', null]);
  assert.equal((await processInteraction({ channel: 'comentario', externalId: 'c1', author: 'maria', text: 'repetido' })).duplicate, true);
});

test('limite de gastos bloqueia novas chamadas pagas', async () => {
  await recordUsage('anthropic', 'teste', {}, 4.99);
  await assertBudget(0);
  await recordUsage('anthropic', 'teste', {}, 0.5);
  await assert.rejects(assertBudget(0.05), (e) => e.code === 'BUDGET_EXCEEDED');
});
