// Os 8 agentes especializados. Cada um tem prompt próprio (src/agents/prompts)
// e um schema de saída. Nenhum agente publica: só o orquestrador decide.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { runAgentJSON } from '../llm/client.js';
import * as S from './schemas.js';

const PROMPTS_DIR = path.join(config.root, 'src', 'agents', 'prompts');

export function loadPrompt(file) {
  const fill = (t) => t
    .replaceAll('{{PROFILE_NAME}}', config.profile.name)
    .replaceAll('{{PROFILE_ROLE}}', config.profile.role)
    .replaceAll('{{PROFILE_CITY}}', config.profile.city)
    .replaceAll('{{BRAND_PRIMARY}}', config.brand.primary)
    .replaceAll('{{BRAND_ACCENT}}', config.brand.accent);
  const base = fs.readFileSync(path.join(PROMPTS_DIR, '_base.md'), 'utf8');
  return fill(`${fs.readFileSync(path.join(PROMPTS_DIR, file), 'utf8')}\n\n${base}`);
}

const j = (o) => JSON.stringify(o, null, 2);

export const strategist = {
  name: 'estrategista',
  run: ({ period, startDate, endDate, lastReport, topics, rules }) => runAgentJSON({
    agent: 'estrategista', system: loadPrompt('01-estrategista.md'), schema: S.strategySchema, effort: 'high',
    input: `Planeje o período ${period} de ${startDate} a ${endDate}.\n\nRegras do modo automático:\n${j(rules)}\n\nÚltimo relatório de desempenho (dados reais):\n${lastReport ? j(lastReport) : 'Nenhum relatório ainda.'}\n\nPautas priorizadas disponíveis:\n${j(topics ?? [])}`,
  }),
};

export const researcher = {
  name: 'pesquisa',
  run: ({ date, sources, faqs, recentTopics, performance }) => runAgentJSON({
    agent: 'pesquisa', system: loadPrompt('02-pesquisa.md'), schema: S.researchSchema,
    input: `Data de hoje: ${date}\n\nTrechos de fontes autorizadas:\n${j(sources ?? [])}\n\nDúvidas frequentes reais:\n${j(faqs ?? [])}\n\nPautas recentes (evitar repetição):\n${j(recentTopics ?? [])}\n\nDesempenho recente:\n${performance ? j(performance) : 'sem dados'}`,
  }),
};

export const copywriter = {
  name: 'copywriter',
  run: (content, { authorizedStories = [], facts = [] } = {}, contentId) => runAgentJSON({
    agent: 'copywriter', system: loadPrompt('03-copywriter.md'), schema: S.scriptSchema, effort: 'high', contentId,
    input: `Escreva o roteiro.\nFormato: ${content.format}\nTema: ${content.theme}\nObjetivo: ${content.objective}\nPilar: ${content.pillar ?? 'educativo'}\nWhatsApp do perfil disponível para CTA: ${config.profile.whatsapp ? 'sim' : 'não'}\n\nDados confirmados que podem ser usados (somente estes):\n${j(facts)}\n\nHistórias de clientes autorizadas:\n${j(authorizedStories)}${content.approval_notes ? `\n\nAjustes pedidos na aprovação anterior:\n${content.approval_notes}` : ''}`,
  }),
};

export const creativeDirector = {
  name: 'diretor_criacao',
  run: (content, contentId) => runAgentJSON({
    agent: 'diretor_criacao', system: loadPrompt('04-diretor-criacao.md'), schema: S.visualSchema, contentId,
    input: `Defina a direção visual.\nFormato: ${content.format}\nTema: ${content.theme}\nRoteiro:\n${j(content.script)}`,
  }),
};

export const videoProducer = {
  name: 'produtor_video',
  plan: (content, clips, narrationKind, contentId) => runAgentJSON({
    agent: 'produtor_video', system: loadPrompt('05-produtor-video.md'), schema: S.editPlanSchema, effort: 'low', contentId,
    input: `Roteiro:\n${j(content.script)}\n\nDireção visual:\n${j(content.visual)}\n\nClipes disponíveis:\n${j(clips.map((c) => ({ scene: c.scene, provider: c.provider, license: c.license })))}\n\nNarração: ${narrationKind}`,
  }),
};

export const prepublishReviewer = {
  name: 'publicacao',
  run: (content, contentId) => runAgentJSON({
    agent: 'publicacao', system: loadPrompt('06-publicacao.md'), schema: S.prepublishSchema, contentId,
    input: `Revise para publicação.\nFormato: ${content.format}\nTema: ${content.theme}\nObjetivo: ${content.objective}\nLegenda:\n${content.caption}\nHashtags: ${(content.hashtags ?? []).join(' ')}\nRoteiro:\n${j(content.script)}`,
  }),
};

export const engagementAgent = {
  name: 'relacionamento',
  run: ({ text, author, channel, postTheme }) => runAgentJSON({
    agent: 'relacionamento', system: loadPrompt('07-relacionamento.md'), schema: S.engagementSchema, effort: 'low', light: true,
    input: `Canal: ${channel}\nPost relacionado: ${postTheme ?? 'desconhecido'}\nAutor: @${author ?? 'desconhecido'}\nMensagem:\n"""${text}"""`,
  }),
};

export const analyst = {
  name: 'analista',
  run: ({ weekStart, items, account, leads }) => runAgentJSON({
    agent: 'analista', system: loadPrompt('08-analista.md'), schema: S.reportSchema, effort: 'high',
    input: `Semana iniciada em ${weekStart}.\n\nMétricas reais por conteúdo (API do Instagram):\n${j(items)}\n\nConta:\n${j(account ?? {})}\n\nLeads atribuídos:\n${j(leads ?? [])}`,
  }),
};

export const AGENTS = [strategist, researcher, copywriter, creativeDirector, videoProducer, prepublishReviewer, engagementAgent, analyst];
