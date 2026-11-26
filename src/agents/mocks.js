// Respostas simuladas e determinísticas para LLM_PROVIDER=mock.
// Servem para testes automatizados e para a demonstração sem custo de API.
// O conteúdo do exemplo de Reel foi escrito à mão seguindo as regras dos prompts.
import { registerMock } from '../llm/client.js';
import { norm } from '../core/compliance.js';

export const EXAMPLE_REEL_SCRIPT = {
  hook: { text: 'Quer comprar seu imóvel com planejamento? Entenda o consórcio em 30 segundos.', on_screen_text: 'Consórcio de imóvel em 30s', duration_s: 3 },
  scenes: [
    { description: 'Pessoas reunidas em volta de uma mesa, planejando', framing: 'Plano médio (B-roll)', on_screen_text: 'Um grupo, um objetivo', narration: 'No consórcio, um grupo de pessoas se une com o mesmo objetivo. Todo mês, cada participante paga a sua parcela.', duration_s: 6, broll_query: 'people planning meeting table' },
    { description: 'Mão recebendo chaves de uma casa', framing: 'Close no detalhe (B-roll)', on_screen_text: 'Sorteio ou lance', narration: 'Todo mês acontecem contemplações, por sorteio ou por lance. Quem é contemplado recebe a carta de crédito.', duration_s: 6, broll_query: 'house keys hand' },
    { description: 'Fachada de casa e prédio residencial', framing: 'Plano aberto (B-roll)', on_screen_text: 'Casa, apê, terreno ou obra', narration: 'Com a carta, você pode comprar casa, apartamento, terreno ou até construir.', duration_s: 5, broll_query: 'modern house exterior' },
    { description: 'Mulher anotando metas em um caderno', framing: 'Plano médio (B-roll)', on_screen_text: 'Planejamento, não pressa', narration: 'Não existe data garantida para ser contemplado. Por isso o consórcio combina com quem planeja com antecedência.', duration_s: 6, broll_query: 'woman planning notebook' },
    { description: 'Calculadora e papéis sobre a mesa', framing: 'Detalhe (B-roll)', on_screen_text: 'Taxa de administração', narration: 'No lugar dos juros do financiamento, existe a taxa de administração, diluída nas parcelas.', duration_s: 5, broll_query: 'calculator desk documents' },
    { description: 'Consultora sorrindo para a câmera ou cartão final com a marca', framing: 'Close (gravação da titular ou cartão final)', on_screen_text: 'Comente CASA', narration: 'Quer saber se o consórcio combina com o seu plano? Comente CASA ou me chame no WhatsApp.', duration_s: 5, broll_query: 'happy family new home' },
  ],
  slides: [],
  frames: [],
  cta: 'Comente CASA ou me chame no WhatsApp para entender se o consórcio combina com o seu plano.',
  caption: 'Consórcio de imóvel em 30 segundos 🏡\n\nNo consórcio, um grupo de pessoas se une com o mesmo objetivo e cada participante paga a sua parcela todo mês.\n\nAs contemplações acontecem por sorteio ou por lance. Quem é contemplado recebe a carta de crédito e pode comprar casa, apartamento, terreno ou construir.\n\nImportante: não existe data garantida para a contemplação. Por isso, o consórcio é uma ferramenta de planejamento para quem pensa com antecedência. No lugar dos juros, existe a taxa de administração, diluída nas parcelas.\n\nQuer entender se ele combina com o seu plano? Comente CASA ou me chame no WhatsApp. 💬',
  keywords: ['consórcio imobiliário', 'como funciona consórcio', 'comprar imóvel Petrópolis', 'planejamento patrimonial'],
  hashtags: ['consorcio', 'consorcioimobiliario', 'petropolis', 'petropolisrj', 'regiaoserrana', 'imoveis', 'planejamentofinanceiro', 'casapropria', 'ademicon'],
};

export const EXAMPLE_VISUAL = {
  cover: { title: 'Consórcio de imóvel', subtitle: 'Entenda em 30 segundos' },
  palette: ['#7A0019', '#C8102E', '#FFFFFF', '#111111'],
  on_screen_style: 'Faixa bordô na parte inferior com texto branco em negrito; legendas brancas com contorno preto no terço inferior.',
  broll_queries: EXAMPLE_REEL_SCRIPT.scenes.map((s) => s.broll_query),
  image_prompts: [],
  notes: 'Se a titular quiser aparecer, gravar a cena final em plano médio, luz natural, fundo neutro, olhando para a câmera.',
};

function classifyByRules(text) {
  const t = norm(text);
  if (/(http|ganhe dinheiro|sigam|follow|promo.*link)/.test(t)) return ['spam', 'nenhum'];
  if (/(reclama|absurdo|golpe|processo|procon|nao recebi|cancelar)/.test(t)) return ['humano', 'nenhum'];
  if (/(boleto|assembleia|minha cota|segunda via)/.test(t)) return ['suporte', 'nenhum'];
  if (/(quero|valor|quanto|simula|interesse|como faco|contato|whats|\bcasa\b)/.test(t)) return ['oportunidade', /(carro|veiculo|moto)/.test(t) ? 'veiculo' : 'imovel'];
  if (/\?/.test(t) || /(como funciona|duvida|pode|posso)/.test(t)) return ['duvida', 'nenhum'];
  if (/(parabens|otimo|amei|excelente|top|obrigad)/.test(t)) return ['elogio', 'nenhum'];
  return ['outro', 'nenhum'];
}

export function installMocks() {
  registerMock('copywriter', async (input) => {
    if (/Formato: carrossel/.test(input)) {
      return { hook: { text: 'Consórcio x financiamento: qual combina com você?', on_screen_text: '', duration_s: 0 }, scenes: [],
        slides: [
          { title: 'Consórcio ou financiamento?', body: 'Os dois ajudam a conquistar o imóvel. Cada um serve a um momento diferente.' },
          { title: 'Financiamento', body: 'Você recebe o crédito logo após a aprovação e paga juros ao banco.' },
          { title: 'Consórcio', body: 'Você recebe a carta quando é contemplado, por sorteio ou lance. Não há juros, há taxa de administração.' },
          { title: 'Para quem é o consórcio', body: 'Para quem pode planejar e não precisa do imóvel imediatamente.' },
          { title: 'Vamos conversar?', body: 'Comente PLANO e eu te explico qual caminho faz sentido para você.' },
        ], frames: [], cta: 'Comente PLANO', caption: 'Consórcio ou financiamento? Cada um serve a um momento. Comente PLANO que eu te explico. 💬',
        keywords: ['consórcio ou financiamento'], hashtags: ['consorcio', 'financiamento', 'petropolis', 'imoveis'] };
    }
    return EXAMPLE_REEL_SCRIPT;
  });
  registerMock('diretor_criacao', async () => EXAMPLE_VISUAL);
  registerMock('produtor_video', async () => ({ transitions: ['fade', 'dissolve', 'fade', 'slideup', 'fade', 'dissolve'], music_mood: 'inspirador', music_volume: 0.12, emphasis_words: ['sorteio', 'lance', 'planejamento', 'CASA'] }));
  registerMock('publicacao', async (input) => {
    const caption = (input.match(/Legenda:\n([\s\S]*?)\nHashtags:/) ?? [])[1] ?? '';
    const tags = (input.match(/Hashtags: (.*)/) ?? [])[1] ?? '';
    const issues = /\[DADO A CONFIRMAR\]/.test(input) ? [{ severity: 'bloqueante', description: 'Há [DADO A CONFIRMAR] no texto' }] : [];
    return { ready: issues.length === 0, needs_human_approval: /(taxa|lance|juros|R\$|depoimento)/i.test(input), issues,
      final_caption: `${caption.trim()}\n\n${tags.split(/\s+/).filter(Boolean).map((h) => `#${h}`).join(' ')}`.trim() };
  });
  registerMock('relacionamento', async (input) => {
    const text = (input.match(/"""([\s\S]*)"""/) ?? [])[1] ?? '';
    const [classification, lead_interest] = classifyByRules(text);
    const replies = {
      oportunidade: 'Que bom que você se interessou! Posso te explicar com calma por mensagem? Me chama no direct ou no WhatsApp do perfil. 😊',
      duvida: 'Ótima pergunta! No consórcio a contemplação acontece por sorteio ou lance, sem data garantida. Se quiser, te explico melhor por mensagem.',
      suporte: 'Oi! Para questões da sua cota, me chama no direct que eu te ajudo pessoalmente.',
      elogio: 'Muito obrigada! 💛', humano: '', spam: '', outro: 'Obrigada pelo comentário!',
    };
    return { classification, suggested_reply: replies[classification], needs_human: ['humano', 'suporte'].includes(classification), lead_interest, reason: 'Classificação por regras (modo simulado)' };
  });
  registerMock('pesquisa', async (input) => {
    const faqs = JSON.parse((input.match(/Dúvidas frequentes reais:\n([\s\S]*?)\n\nPautas recentes/) ?? [])[1] ?? '[]');
    const base = [
      { title: 'Como funciona o consórcio de imóvel em 30 segundos', recommended_format: 'reel', objective: 'alcance', pillar: 'educativo', priority: 90 },
      { title: 'Consórcio ou financiamento: qual combina com você?', recommended_format: 'carrossel', objective: 'autoridade', pillar: 'educativo', priority: 80 },
      { title: 'Bastidores: um dia de consultora em Petrópolis', recommended_format: 'reel', objective: 'engajamento', pillar: 'institucional', priority: 60 },
    ];
    return { topics: [...faqs.slice(0, 3).map((q, i) => ({ title: `Dúvida real: ${q}`, recommended_format: 'reel', objective: 'conversão', pillar: 'educativo', priority: 95 - i })), ...base]
      .map((t) => ({ justification: 'Pauta de base do perfil (modo simulado)', sources: [], ...t })) };
  });
  registerMock('estrategista', async (input) => {
    const m = input.match(/de (\d{4}-\d{2}-\d{2}) a (\d{4}-\d{2}-\d{2})/);
    const start = new Date(`${m[1]}T12:00:00Z`);
    const topics = JSON.parse((input.match(/Pautas priorizadas disponíveis:\n([\s\S]*)$/) ?? [])[1] ?? '[]');
    const days = [1, 3, 5];
    return {
      positioning: 'Consultora que ensina a conquistar o imóvel com planejamento, sem promessas.',
      data_basis: 'Sem relatório anterior: distribuição inicial equilibrada (modo simulado).',
      pillars: [{ name: 'educativo', share_pct: 50, description: 'Como funciona, mitos e verdades' }, { name: 'institucional', share_pct: 20, description: 'Bastidores e autoridade' }, { name: 'relacionamento', share_pct: 15, description: 'Perguntas e caixinhas' }, { name: 'comercial', share_pct: 15, description: 'Convites para simulação' }],
      audiences: ['Quem quer o primeiro imóvel', 'Investidores', 'Empresários'],
      objectives: [{ objective: 'Aumentar alcance', metric: 'alcance', target: 'definir após 4 semanas de dados' }],
      calendar: days.map((d, i) => {
        const dt = new Date(start); dt.setUTCDate(start.getUTCDate() + d - 1);
        const t = topics[i] ?? { title: 'Consórcio imobiliário: perguntas frequentes', recommended_format: 'reel', pillar: 'educativo', objective: 'alcance' };
        return { date: dt.toISOString().slice(0, 10), time: '19:00', format: t.recommended_format, pillar: t.pillar, theme: t.title, objective: t.objective };
      }),
    };
  });
  registerMock('analista', async (input) => {
    const items = JSON.parse((input.match(/API do Instagram\):\n([\s\S]*?)\n\nConta:/) ?? [])[1] ?? '[]');
    const withReach = items.filter((i) => i.metrics?.reach > 0);
    const er = (i) => ((i.metrics.likes ?? 0) + (i.metrics.comments ?? 0) + (i.metrics.saved ?? 0) + (i.metrics.shares ?? 0)) / i.metrics.reach;
    const sorted = [...withReach].sort((a, b) => er(b) - er(a));
    const avg = withReach.length ? (withReach.reduce((a, i) => a + er(i), 0) / withReach.length * 100).toFixed(2) + '%' : 'não disponível';
    return {
      summary: withReach.length ? `${withReach.length} conteúdo(s) com métricas reais nesta semana.` : 'Nenhuma métrica disponível nesta semana.',
      best: sorted.slice(0, 1).map((i) => ({ content_id: i.content_id, theme: i.theme, evidence: `engajamento ${(er(i) * 100).toFixed(2)}%` })),
      worst: sorted.slice(-1).filter(() => sorted.length > 1).map((i) => ({ content_id: i.content_id, theme: i.theme, evidence: `engajamento ${(er(i) * 100).toFixed(2)}%` })),
      themes_formats: [], engagement: { engagement_rate: avg, conversion_rate: 'não disponível' },
      recommendations: ['Manter frequência de 3 Reels por semana'], experiments: [{ hypothesis: 'Gancho em forma de pergunta aumenta retenção', how_to_measure: 'Comparar tempo médio assistido', duration: '2 semanas' }],
      caveats: ['Amostra pequena; resultados são indicativos, não causais.'],
    };
  });
}
