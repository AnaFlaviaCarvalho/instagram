// Worker do orquestrador: consome a fila, executa a etapa e trata falhas.
import { query, one } from '../db/index.js';
import { audit } from '../core/audit.js';
import { getKillSwitch } from '../core/settings.js';
import { isBlocking } from '../core/errors.js';
import { transition } from '../core/status.js';
import { claim, complete, fail, recoverStale, enqueue, WORKER_ID } from '../queue/queue.js';
import { HANDLERS } from './handlers.js';

// Status em que cada etapa pode rodar. Se o conteúdo já passou dessa etapa
// (ex.: job repetido após queda do worker), o job é encerrado sem efeito.
export const EXPECTED_STATUS = {
  script: ['planejado'],
  visual: ['roteirizado'],
  video: ['visual_pronto'],
  validate: ['visual_pronto', 'video_pronto'],
  publish: ['agendado', 'publicando', 'aprovado'],
  monitor: ['monitorando', 'concluido'],
};

export async function runJob(job) {
  const handler = HANDLERS[job.type];
  if (!handler) throw new Error(`Tipo de job desconhecido: ${job.type}`);
  if (job.content_id && EXPECTED_STATUS[job.type]) {
    const c = await one('SELECT status FROM content_items WHERE id=$1', [job.content_id]);
    if (!c || !EXPECTED_STATUS[job.type].includes(c.status)) return { skipped: true, reason: `status atual: ${c?.status ?? 'inexistente'}` };
  }
  return handler(job);
}

export async function processOne(types = null) {
  const ks = await getKillSwitch();
  if (ks.active) return { idle: true, killed: true };
  const job = await claim(types);
  if (!job) return { idle: true };
  try {
    const result = await runJob(job);
    await complete(job, result ?? {});
    return { job: job.id, type: job.type, ok: true, result };
  } catch (err) {
    const outcome = await fail(job, err);
    if (job.content_id) {
      await query('UPDATE content_items SET last_error=$2, updated_at=now() WHERE id=$1', [job.content_id, `[${job.type}] ${err.message}`.slice(0, 2000)]);
      if (outcome === 'dead') {
        const c = await one('SELECT status FROM content_items WHERE id=$1', [job.content_id]);
        if (c && !['erro', 'cancelado', 'publicado', 'monitorando', 'concluido'].includes(c.status)) {
          await transition(job.content_id, 'erro', 'sistema', `${job.type}: ${err.message}`.slice(0, 500)).catch(() => {});
        }
      }
    }
    await audit('sistema', `job.${outcome}`, 'job', job.id, { type: job.type, error: err.message, code: err.code, blocking: isBlocking(err) });
    return { job: job.id, type: job.type, ok: false, outcome, error: err.message };
  }
}

// Recupera um conteúdo em "erro": volta ao status anterior e reenfileira a etapa.
export async function retryContent(contentId, user) {
  const c = await one('SELECT status FROM content_items WHERE id=$1', [contentId]);
  if (c?.status !== 'erro') throw new Error('Só conteúdos em "erro" podem ser reprocessados');
  const h = await one(`SELECT from_status FROM content_status_history WHERE content_id=$1 AND to_status='erro' ORDER BY id DESC LIMIT 1`, [contentId]);
  const job = await one(`SELECT type FROM jobs WHERE content_id=$1 AND status='dead' ORDER BY id DESC LIMIT 1`, [contentId]);
  await transition(contentId, h.from_status, user, 'Reprocessamento manual');
  if (job) await enqueue(job.type, { contentId, dedupeKey: `${job.type}:${contentId}` });
  await audit(user, 'content.retry', 'content', contentId, { from: h.from_status, job: job?.type });
}

export async function drain({ types = null, max = 100 } = {}) {
  const results = [];
  for (let i = 0; i < max; i++) {
    const r = await processOne(types);
    if (r.idle) break;
    results.push(r);
  }
  return results;
}

export async function startWorker({ intervalMs = 5000, signal } = {}) {
  console.log(`[worker ${WORKER_ID}] iniciado`);
  let lastRecover = 0;
  while (!signal?.aborted) {
    if (Date.now() - lastRecover > 60000) { await recoverStale(30).catch(() => {}); lastRecover = Date.now(); }
    const r = await processOne().catch((e) => { console.error('[worker] erro inesperado', e); return { idle: true }; });
    if (r.job) console.log(`[worker] job ${r.job} (${r.type}) → ${r.ok ? 'ok' : r.outcome}${r.error ? `: ${r.error}` : ''}`);
    if (r.idle) await new Promise((res) => setTimeout(res, intervalMs));
  }
}
