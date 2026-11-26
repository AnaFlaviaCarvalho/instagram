// Cliente de LLM dos agentes (Claude via SDK oficial da Anthropic).
// - Saída estruturada (JSON Schema) para cada agente, validada pela API.
// - Fallback do lado do servidor em caso de recusa ("fallbacks: default").
// - Registro de custo e bloqueio por limite de gastos antes de cada chamada.
// - Provedor "mock" para testes e demonstração sem custo. O mock nunca é usado
//   em produção sem estar explicitamente configurado em LLM_PROVIDER=mock.
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { assertBudget, recordUsage } from '../core/spend.js';
import { assertNotKilled } from '../core/settings.js';
import { IntegrationUnavailableError, AutopilotError } from '../core/errors.js';

let client;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new IntegrationUnavailableError('anthropic', 'Configure ANTHROPIC_API_KEY no .env para ativar os agentes de IA');
  }
  if (!client) client = new Anthropic({ maxRetries: 3 });
  return client;
}

const mocks = new Map();
export function registerMock(agent, fn) { mocks.set(agent, fn); }

export function estimateCostUsd(usage) {
  const input = (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) * 1.25 + (usage?.cache_read_input_tokens ?? 0) * 0.1;
  return (input * config.llm.inputPricePerM + (usage?.output_tokens ?? 0) * config.llm.outputPricePerM) / 1e6;
}

/**
 * Executa um agente e devolve JSON validado pelo schema.
 * @param {object} p
 * @param {string} p.agent  nome do agente (para custo e mock)
 * @param {string} p.system prompt do agente (estável → cacheável)
 * @param {string} p.input  tarefa/contexto da chamada
 * @param {object} p.schema JSON Schema da resposta
 */
export async function runAgentJSON({ agent, system, input, schema, contentId = null, maxTokens = 16000, effort, light = false }) {
  await assertNotKilled();
  if (config.llm.provider === 'mock') {
    const fn = mocks.get(agent);
    if (!fn) throw new AutopilotError(`Sem resposta simulada registrada para o agente ${agent}`, 'NO_MOCK');
    const out = await fn(input);
    await recordUsage('mock-llm', agent, { input_chars: input.length }, 0, contentId);
    return out;
  }
  await assertBudget(0.05);
  const c = getClient();
  const model = light && config.llm.lightModel ? config.llm.lightModel : config.llm.model;
  // Fallback do lado do servidor em caso de recusa: suportado nos modelos Opus 5.x, Sonnet 5.5 e Fable.
  const fallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
  const resp = await c.beta.messages.create({
    model,
    max_tokens: maxTokens,
    ...fallback,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: effort ?? config.llm.effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: input }],
  });
  await recordUsage('anthropic', agent, resp.usage ?? {}, estimateCostUsd(resp.usage), contentId);
  if (resp.stop_reason === 'refusal') {
    throw new AutopilotError(`O modelo recusou a tarefa do agente ${agent}: ${resp.stop_details?.explanation ?? 'sem detalhe'}`, 'LLM_REFUSAL');
  }
  if (resp.stop_reason === 'max_tokens') throw new AutopilotError(`Resposta do agente ${agent} truncada (max_tokens)`, 'LLM_TRUNCATED');
  const text = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new AutopilotError(`Resposta do agente ${agent} não é JSON válido`, 'LLM_BAD_JSON');
  }
}
