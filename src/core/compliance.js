// Regras de conformidade comercial e regulatória.
// 1) Detecta temas sensíveis que exigem aprovação humana (preços, condições,
//    comparações financeiras, depoimentos, alegações de resultado, promoções).
// 2) Bloqueia promessas proibidas (contemplação garantida, lucro, crédito aprovado).
// A detecção é deliberadamente conservadora: na dúvida, exige humano.

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const SENSITIVE_RULES = [
  { flag: 'preco', label: 'Preço ou valor', re: /(r\$\s?\d|\d+\s?(mil|reais)\b|valor da (carta|parcela)|carta de credito de \d)/ },
  { flag: 'condicoes', label: 'Condições de consórcio', re: /(parcela|taxa de administracao|taxa adm|fundo de reserva|prazo de \d+|\d+\s?meses|\blance|reajuste|incc|ipca|seguro prestamista)/ },
  { flag: 'promocao', label: 'Promoção ou oferta', re: /(promocao|desconto|oferta|so hoje|ultimas vagas|condicao especial|black friday|campanha comercial)/ },
  { flag: 'comparacao_financeira', label: 'Comparação financeira', re: /(financiamento|juros|economia de|economiz|mais barato|custo total|\bcet\b|versus|\bvs\.?\s)/ },
  { flag: 'depoimento', label: 'Depoimento ou história de cliente', re: /(depoimento|minha cliente|meu cliente|cliente (que|dela|nosso|nossa)|historia (real|de cliente)|caso real|foi contemplad)/ },
  { flag: 'alegacao_resultado', label: 'Alegação de resultado', re: /(rentabilidade|\brende\b|retorno de \d|valoriz|investimento seguro|\d+\s?%)/ },
];

export const FORBIDDEN_RULES = [
  { label: 'Promessa de contemplação', re: /(contemplacao garantida|garant\w* (a |sua )?contemplacao|contemplad\w* (rapido|na hora|em \d+ (dias|mes))|certeza de (ser )?contemplad)/ },
  { label: 'Promessa de lucro ou rentabilidade', re: /(lucro garantido|rentabilidade garantida|retorno garantido|ganho garantido|sem risco)/ },
  { label: 'Promessa de aprovação de crédito', re: /(credito aprovado|aprovacao garantida|sem analise de credito|aprovacao imediata)/ },
  { label: 'Consórcio apresentado como "sem juros" sem citar a taxa de administração', re: /\bsem juros\b(?![^.]*taxa de administracao)/ },
  { label: 'Pressão comercial indevida', re: /(ultima chance|so ate hoje|corre que acaba)/ },
];

export function collectText(content) {
  const s = content.script ?? {};
  const parts = [content.theme, content.caption, content.cta, s.hook?.text, s.hook?.on_screen_text, s.cta, s.caption,
    ...(s.scenes ?? []).flatMap((x) => [x.narration, x.on_screen_text, x.description]),
    ...(s.slides ?? []).flatMap((x) => [x.title, x.body]),
    ...(s.frames ?? []).flatMap((x) => [x.text]),
  ];
  return norm(parts.filter(Boolean).join(' \n '));
}

export function analyzeCompliance(content) {
  const text = collectText(content);
  const flags = SENSITIVE_RULES.filter((r) => r.re.test(text)).map((r) => r.flag);
  const violations = FORBIDDEN_RULES.filter((r) => r.re.test(text)).map((r) => r.label);
  if (['comercial', 'campanha'].includes(norm(content.pillar))) flags.push('conteudo_comercial');
  return { flags, violations, requiresHumanApproval: flags.length > 0, blocked: violations.length > 0 };
}

// Validação estrutural de um roteiro de Reel conforme o briefing.
export function validateReelScript(script) {
  const errors = [];
  if (!script) return ['Roteiro ausente'];
  if (!script.hook?.text) errors.push('Gancho inicial ausente');
  if ((script.hook?.duration_s ?? 99) > 3) errors.push('Gancho deve durar no máximo 3 segundos');
  if (!Array.isArray(script.scenes) || script.scenes.length < 2) errors.push('Desenvolvimento precisa de ao menos 2 cenas');
  for (const [i, sc] of (script.scenes ?? []).entries()) {
    if (!sc.narration) errors.push(`Cena ${i + 1} sem narração`);
    if (!sc.framing) errors.push(`Cena ${i + 1} sem enquadramento`);
    if (!sc.on_screen_text) errors.push(`Cena ${i + 1} sem texto na tela`);
  }
  if (!script.cta) errors.push('Chamada para ação ausente');
  if (!script.caption) errors.push('Legenda ausente');
  if (!Array.isArray(script.hashtags) || script.hashtags.length === 0) errors.push('Hashtags ausentes');
  if ((script.hashtags ?? []).length > 30) errors.push('O Instagram aceita no máximo 30 hashtags');
  const total = (script.hook?.duration_s ?? 0) + (script.scenes ?? []).reduce((a, s) => a + (s.duration_s ?? 0), 0);
  if (total > 90) errors.push(`Duração total ${total}s acima de 90s`);
  if (total < 5) errors.push(`Duração total ${total}s abaixo de 5s`);
  return errors;
}

export function validateCaption(caption) {
  const errors = [];
  if (!caption) errors.push('Legenda vazia');
  if ((caption ?? '').length > 2200) errors.push('Legenda acima de 2.200 caracteres (limite do Instagram)');
  if (((caption ?? '').match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) errors.push('Mais de 30 hashtags na legenda');
  return errors;
}
