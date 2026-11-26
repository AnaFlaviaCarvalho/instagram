#!/usr/bin/env node
// CLI de operação: node src/cli/index.js <comando>
import { config } from '../config.js';
import { migrate } from '../db/migrate.js';
import { closePool, many, one } from '../db/index.js';
import { createUser } from '../core/auth.js';
import { setMode, getMode, setKillSwitch } from '../core/settings.js';
import { spendSummary } from '../core/spend.js';
import { queueStats, unblock } from '../queue/queue.js';
import { startWorker, drain } from '../orchestrator/worker.js';
import { TRIGGERS, startInternalScheduler } from '../orchestrator/triggers.js';
import { approve } from '../orchestrator/handlers.js';
import { installMocks } from '../agents/mocks.js';
import { runExampleReel } from './example-reel.js';

if (config.llm.provider === 'mock') installMocks();

const [cmd, ...args] = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const pos = args.filter((a) => !a.startsWith('--'));

const COMMANDS = {
  async migrate() { console.log('Migrações aplicadas:', (await migrate()).join(', ') || 'nenhuma nova'); },
  async 'user:add'() {
    const [email, name, role = 'admin'] = pos; const password = process.env.NEW_USER_PASSWORD ?? flags.password;
    if (!email || !name || !password) throw new Error('Uso: NEW_USER_PASSWORD=... node src/cli/index.js user:add email "Nome" admin|approver|viewer');
    console.log(await createUser({ email, name, role, password }));
  },
  async worker() {
    await migrate();
    if (process.env.INTERNAL_SCHEDULER === 'true') startInternalScheduler();
    const ac = new AbortController();
    process.on('SIGTERM', () => ac.abort()); process.on('SIGINT', () => ac.abort());
    await startWorker({ signal: ac.signal });
  },
  async drain() { console.log(JSON.stringify(await drain({ max: Number(flags.max ?? 50) }), null, 2)); },
  async mode() { if (pos[0]) await setMode(pos[0], 'cli'); console.log('Modo:', await getMode()); },
  async kill() { await setKillSwitch(pos[0] !== 'off', flags.reason ?? 'CLI', 'cli'); console.log(pos[0] === 'off' ? 'Sistema retomado' : 'Botão de interrupção ATIVADO'); },
  async trigger() { console.log(await TRIGGERS[pos[0]]?.(flags) ?? `Gatilho desconhecido. Use: ${Object.keys(TRIGGERS).join(', ')}`); },
  async approve() { console.log(await approve(pos[0], flags.by ?? 'cli', flags.notes ?? null)); },
  async unblock() { console.log('Liberados:', await unblock({ type: flags.type ?? null })); },
  async status() {
    console.log('Modo:', await getMode());
    console.table(await many('SELECT status, COUNT(*)::int AS n FROM content_items GROUP BY status ORDER BY 1'));
    console.table(await queueStats());
    console.log('Gastos:', await spendSummary());
  },
  async 'example-reel'() { await runExampleReel(flags); },
};

try {
  if (!COMMANDS[cmd]) {
    console.log(`Comandos: ${Object.keys(COMMANDS).join(', ')}`);
  } else {
    await COMMANDS[cmd]();
  }
} catch (e) {
  console.error('Erro:', e.message); process.exitCode = 1;
} finally {
  if (cmd !== 'worker') await closePool();
}
void one;
