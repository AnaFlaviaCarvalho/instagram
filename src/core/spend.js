// Controle de gastos com APIs: registra cada chamada paga e bloqueia novas
// chamadas quando o limite diário ou mensal é atingido.
import { one, query } from '../db/index.js';
import { getSetting } from './settings.js';
import { BudgetExceededError } from './errors.js';

export async function spentSince(interval) {
  const r = await one(`SELECT COALESCE(SUM(cost_usd),0)::float AS total FROM api_usage WHERE created_at >= date_trunc($1, now())`, [interval]);
  return r.total;
}
export async function assertBudget(estimatedUsd = 0) {
  const limits = (await getSetting('spend_limits')) ?? { monthly_usd: 40, daily_usd: 5 };
  const [day, month] = await Promise.all([spentSince('day'), spentSince('month')]);
  if (limits.daily_usd != null && day + estimatedUsd > limits.daily_usd) throw new BudgetExceededError(`diário US$ ${day.toFixed(2)} de US$ ${limits.daily_usd}`);
  if (limits.monthly_usd != null && month + estimatedUsd > limits.monthly_usd) throw new BudgetExceededError(`mensal US$ ${month.toFixed(2)} de US$ ${limits.monthly_usd}`);
  return { day, month, limits };
}
export async function recordUsage(provider, operation, units, costUsd, contentId = null) {
  await query('INSERT INTO api_usage(provider, operation, units, cost_usd, content_id) VALUES ($1,$2,$3,$4,$5)',
    [provider, operation, units, costUsd, contentId]);
}
export async function spendSummary() {
  const limits = await getSetting('spend_limits');
  const byProvider = (await query(`SELECT provider, ROUND(SUM(cost_usd)::numeric, 4)::float AS usd, COUNT(*)::int AS calls
     FROM api_usage WHERE created_at >= date_trunc('month', now()) GROUP BY provider ORDER BY usd DESC`)).rows;
  return { limits, today: await spentSince('day'), month: await spentSince('month'), byProvider };
}
