import pg from 'pg';
import { config } from '../config.js';

let pool;
export function getPool() {
  if (!pool) pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
  return pool;
}
export const query = (text, params) => getPool().query(text, params);
export async function one(text, params) { const r = await query(text, params); return r.rows[0] ?? null; }
export async function many(text, params) { return (await query(text, params)).rows; }

export async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
export async function closePool() { if (pool) { await pool.end(); pool = undefined; } }
