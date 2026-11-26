// Fila de produção persistida no PostgreSQL.
// - Reserva com FOR UPDATE SKIP LOCKED: vários workers sem pegar o mesmo job.
// - dedupe_key: o mesmo passo não fica ativo duas vezes (ex.: "publish:<id>").
// - Locks antigos (worker morreu) são recuperados por recoverStale().
// - Erros bloqueantes (credencial ausente, kill switch, orçamento) viram "blocked",
//   não consomem tentativas e esperam ação humana.
import os from 'node:os';
import { query, one } from '../db/index.js';
import { isBlocking } from '../core/errors.js';

export const WORKER_ID = `${os.hostname()}:${process.pid}`;

export async function enqueue(type, { contentId = null, payload = {}, runAfter = null, dedupeKey = null, maxAttempts = 5 } = {}) {
  const r = await query(
    `INSERT INTO jobs(type, content_id, payload, run_after, dedupe_key, max_attempts)
     VALUES ($1,$2,$3, COALESCE($4, now()), $5, $6)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','running','blocked') DO NOTHING
     RETURNING *`,
    [type, contentId, payload, runAfter, dedupeKey, maxAttempts],
  );
  return r.rows[0] ?? null; // null = já existe um job ativo com a mesma chave
}

export async function claim(types = null, workerId = WORKER_ID) {
  return one(
    `UPDATE jobs SET status='running', locked_by=$1, locked_at=now(), attempts=attempts+1, updated_at=now()
     WHERE id = (
       SELECT id FROM jobs WHERE status='queued' AND run_after <= now()
         AND ($2::text[] IS NULL OR type = ANY($2))
       ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING *`,
    [workerId, types],
  );
}

export async function complete(job, result = {}) {
  await query(`UPDATE jobs SET status='done', result=$2, locked_by=NULL, locked_at=NULL, updated_at=now() WHERE id=$1`, [job.id, result]);
}

export function backoffSeconds(attempt) { return Math.min(3600, 30 * 2 ** Math.max(0, attempt - 1)); }

export async function fail(job, err) {
  const msg = String(err?.message ?? err).slice(0, 2000);
  if (isBlocking(err)) {
    // Não gasta tentativa: devolve a tentativa consumida e espera intervenção.
    await query(`UPDATE jobs SET status='blocked', attempts=GREATEST(attempts-1,0), last_error=$2, locked_by=NULL, locked_at=NULL, updated_at=now() WHERE id=$1`, [job.id, msg]);
    return 'blocked';
  }
  if (job.attempts >= job.max_attempts) {
    await query(`UPDATE jobs SET status='dead', last_error=$2, locked_by=NULL, locked_at=NULL, updated_at=now() WHERE id=$1`, [job.id, msg]);
    return 'dead';
  }
  await query(
    `UPDATE jobs SET status='queued', last_error=$2, run_after=now() + ($3 || ' seconds')::interval, locked_by=NULL, locked_at=NULL, updated_at=now() WHERE id=$1`,
    [job.id, msg, String(backoffSeconds(job.attempts))],
  );
  return 'retry';
}

// Jobs "running" há mais de N minutos (worker caiu) voltam para a fila.
export async function recoverStale(minutes = 30) {
  const r = await query(
    `UPDATE jobs SET status='queued', locked_by=NULL, locked_at=NULL, last_error='Recuperado após interrupção', updated_at=now()
     WHERE status='running' AND locked_at < now() - ($1 || ' minutes')::interval RETURNING id`, [String(minutes)]);
  return r.rowCount;
}

// Libera jobs bloqueados (após configurar a credencial ou desligar o kill switch).
export async function unblock({ type = null, contentId = null } = {}) {
  const r = await query(
    `UPDATE jobs SET status='queued', run_after=now(), updated_at=now()
     WHERE status='blocked' AND ($1::text IS NULL OR type=$1) AND ($2::uuid IS NULL OR content_id=$2) RETURNING id`,
    [type, contentId]);
  return r.rowCount;
}

export async function queueStats() {
  return (await query(`SELECT type, status, COUNT(*)::int AS n FROM jobs GROUP BY type, status ORDER BY type, status`)).rows;
}
