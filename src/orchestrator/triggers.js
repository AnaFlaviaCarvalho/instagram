// Gatilhos agendados (chamados pelo n8n ou pelo agendador interno).
// Cada gatilho usa uma chave de deduplicação por período: chamar duas vezes não duplica.
import { config } from '../config.js';
import { enqueue, recoverStale } from '../queue/queue.js';

const day = () => new Date().toLocaleDateString('en-CA', { timeZone: config.timezone });
function mondayOf(d = new Date()) {
  const local = new Date(new Date(d).toLocaleString('en-US', { timeZone: config.timezone }));
  const dow = (local.getDay() + 6) % 7; local.setDate(local.getDate() - dow);
  return local.toISOString().slice(0, 10);
}
const hourKey = () => new Date().toISOString().slice(0, 13);

export const TRIGGERS = {
  research: (p = {}) => enqueue('research', { payload: { date: day(), sources: p.sources ?? [] }, dedupeKey: `research:${day()}` }),
  plan: (p = {}) => enqueue('plan', { payload: { period: p.period ?? 'semanal', startDate: p.startDate ?? mondayOf() }, dedupeKey: `plan:${p.period ?? 'semanal'}:${p.startDate ?? mondayOf()}` }),
  report: (p = {}) => {
    const lastMonday = new Date(`${mondayOf()}T12:00:00Z`); lastMonday.setUTCDate(lastMonday.getUTCDate() - 7);
    const weekStart = p.weekStart ?? lastMonday.toISOString().slice(0, 10);
    return enqueue('report', { payload: { weekStart }, dedupeKey: `report:${weekStart}` });
  },
  comments: () => enqueue('comments', { dedupeKey: `comments:${hourKey()}:${Math.floor(new Date().getMinutes() / 15)}` }),
  account: () => enqueue('account', { dedupeKey: `account:${day()}` }),
  recover: async () => ({ recovered: await recoverStale(30) }),
};

// Agendador interno opcional (para quem não usar o n8n). Verifica a cada minuto.
export function startInternalScheduler() {
  const ran = new Set();
  const tick = async () => {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: config.timezone }));
    const h = now.getHours(); const m = now.getMinutes(); const dow = now.getDay();
    const once = async (key, fn) => { if (!ran.has(key)) { ran.add(key); await fn().catch((e) => console.error('[agendador]', key, e.message)); } };
    const d = day();
    if (h === 7 && m < 5) await once(`research:${d}`, TRIGGERS.research);
    if (dow === 1 && h === 8 && m < 5) await once(`report:${d}`, TRIGGERS.report);
    if (dow === 1 && h === 9 && m < 5) await once(`plan:${d}`, TRIGGERS.plan);
    if (h === 23 && m < 5) await once(`account:${d}`, TRIGGERS.account);
    if (m % 15 === 0) await once(`comments:${d}:${h}:${m}`, TRIGGERS.comments);
  };
  console.log('[agendador interno] ativo');
  return setInterval(tick, 60000);
}
