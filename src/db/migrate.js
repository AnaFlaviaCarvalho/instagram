import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { query } from './index.js';

export async function migrate() {
  await query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const dir = path.join(config.root, 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = new Set((await query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const done = [];
  for (const f of files) {
    if (applied.has(f)) continue;
    await query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    done.push(f);
  }
  return done;
}
