// JSON Schemas das respostas dos agentes (saída estruturada).
const str = { type: 'string' };
const int = { type: 'integer' };
const num = { type: 'number' };
const bool = { type: 'boolean' };
const arr = (items) => ({ type: 'array', items });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const strategySchema = obj({
  positioning: str,
  data_basis: str,
  pillars: arr(obj({ name: str, share_pct: int, description: str })),
  audiences: arr(str),
  objectives: arr(obj({ objective: str, metric: str, target: str })),
  calendar: arr(obj({ date: str, time: str, format: { type: 'string', enum: ['reel', 'carrossel', 'story', 'imagem'] }, pillar: str, theme: str, objective: str })),
});

export const researchSchema = obj({
  topics: arr(obj({
    title: str, justification: str,
    recommended_format: { type: 'string', enum: ['reel', 'carrossel', 'story', 'imagem'] },
    objective: str, pillar: str, priority: int,
    sources: arr(obj({ title: str, url: str })),
  })),
});

export const scriptSchema = obj({
  hook: obj({ text: str, on_screen_text: str, duration_s: num }),
  scenes: arr(obj({ description: str, framing: str, on_screen_text: str, narration: str, duration_s: num, broll_query: str })),
  slides: arr(obj({ title: str, body: str })),
  frames: arr(obj({ text: str, sticker: str })),
  cta: str,
  caption: str,
  keywords: arr(str),
  hashtags: arr(str),
});

export const visualSchema = obj({
  cover: obj({ title: str, subtitle: str }),
  palette: arr(str),
  on_screen_style: str,
  broll_queries: arr(str),
  image_prompts: arr(str),
  notes: str,
});

export const editPlanSchema = obj({
  transitions: arr({ type: 'string', enum: ['fade', 'dissolve', 'slideleft', 'slideup', 'circleopen'] }),
  music_mood: str,
  music_volume: num,
  emphasis_words: arr(str),
});

export const prepublishSchema = obj({
  ready: bool,
  needs_human_approval: bool,
  issues: arr(obj({ severity: { type: 'string', enum: ['bloqueante', 'atencao'] }, description: str })),
  final_caption: str,
});

export const engagementSchema = obj({
  classification: { type: 'string', enum: ['duvida', 'oportunidade', 'suporte', 'humano', 'spam', 'elogio', 'outro'] },
  suggested_reply: str,
  needs_human: bool,
  lead_interest: { type: 'string', enum: ['imovel', 'veiculo', 'servicos', 'nenhum'] },
  reason: str,
});

export const reportSchema = obj({
  summary: str,
  best: arr(obj({ content_id: str, theme: str, evidence: str })),
  worst: arr(obj({ content_id: str, theme: str, evidence: str })),
  themes_formats: arr(obj({ item: str, evidence: str })),
  engagement: obj({ engagement_rate: str, conversion_rate: str }),
  recommendations: arr(str),
  experiments: arr(obj({ hypothesis: str, how_to_measure: str, duration: str })),
  caveats: arr(str),
});

export { int };
