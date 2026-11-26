// Configuração central. Todos os segredos vêm de variáveis de ambiente (.env),
// nunca do código ou do banco.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// Carregador mínimo de .env (sem dependência externa). Não sobrescreve o ambiente.
export function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv();

const env = (k, d = undefined) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);
const bool = (k, d = false) => { const v = env(k); return v === undefined ? d : ['1', 'true', 'sim', 'yes'].includes(String(v).toLowerCase()); };
const num = (k, d) => { const v = env(k); return v === undefined ? d : Number(v); };

export const config = {
  root: ROOT,
  timezone: env('TZ_DISPLAY', 'America/Sao_Paulo'),
  databaseUrl: env('DATABASE_URL', 'postgres://autopilot:autopilot@localhost:5432/autopilot'),
  storageDir: path.resolve(ROOT, env('STORAGE_DIR', 'storage')),
  port: num('PORT', 3000),
  publicBaseUrl: env('PUBLIC_BASE_URL'), // URL pública HTTPS onde /media é servido (necessária para a Meta baixar o vídeo)
  internalApiToken: env('INTERNAL_API_TOKEN'), // usado pelo n8n para chamar a API

  profile: {
    name: env('PROFILE_NAME', 'Consultora Ademicon'),
    handle: env('PROFILE_HANDLE', ''),
    city: env('PROFILE_CITY', 'Petrópolis/RJ'),
    whatsapp: env('PROFILE_WHATSAPP', ''), // apenas dígitos, ex. 5524999999999
    role: env('PROFILE_ROLE', 'consultora e supervisora de consórcios Ademicon'),
  },

  llm: {
    provider: env('LLM_PROVIDER', 'anthropic'), // anthropic | mock
    model: env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
    effort: env('ANTHROPIC_EFFORT', 'medium'),
    // Modelo opcional para tarefas simples (classificação de comentários). Vazio = mesmo modelo.
    lightModel: env('ANTHROPIC_MODEL_LIGHT'),
    // preços por 1M tokens (USD) para controle de gastos
    inputPricePerM: num('LLM_INPUT_PRICE_PER_M', 4),
    outputPricePerM: num('LLM_OUTPUT_PRICE_PER_M', 20),
  },

  meta: {
    graphVersion: env('META_GRAPH_VERSION', 'v23.0'),
    graphHost: env('META_GRAPH_HOST', 'https://graph.facebook.com'),
    uploadHost: env('META_UPLOAD_HOST', 'https://rupload.facebook.com'),
    igUserId: env('META_IG_USER_ID'),
    accessToken: env('META_ACCESS_TOKEN'),
    appSecret: env('META_APP_SECRET'),
    webhookVerifyToken: env('META_WEBHOOK_VERIFY_TOKEN'),
  },

  media: {
    stockProvider: env('STOCK_PROVIDER', 'pexels'), // pexels | pixabay | local
    pexelsKey: env('PEXELS_API_KEY'),
    pixabayKey: env('PIXABAY_API_KEY'),
    ttsProvider: env('TTS_PROVIDER', 'none'), // elevenlabs | gravacao | none
    elevenKey: env('ELEVENLABS_API_KEY'),
    elevenVoiceId: env('ELEVENLABS_VOICE_ID'),
    elevenModel: env('ELEVENLABS_MODEL', 'eleven_multilingual_v2'),
    // A voz da titular só é usada com consentimento expresso registrado.
    voiceConsent: bool('VOICE_CONSENT_CONFIRMED', false),
    voiceConsentRef: env('VOICE_CONSENT_REF', ''),
    recordingsDir: env('RECORDINGS_DIR', path.join(ROOT, 'storage', 'gravacoes')),
    musicFile: env('MUSIC_FILE'), // trilha licenciada fornecida; se vazia, usa trilha gerada localmente
    musicLicense: env('MUSIC_LICENSE', ''),
    fontFile: env('FONT_FILE', path.join(ROOT, 'assets', 'fonts', 'Montserrat-800.ttf')),
    fontFileRegular: env('FONT_FILE_REGULAR', path.join(ROOT, 'assets', 'fonts', 'Montserrat-500.ttf')),
    fontsDir: path.join(ROOT, 'assets', 'fonts'),
  },

  crm: {
    webhookUrl: env('CRM_WEBHOOK_URL'),
    webhookSecret: env('CRM_WEBHOOK_SECRET'),
  },

  brand: {
    primary: env('BRAND_PRIMARY', '#7A0019'),   // bordô
    accent: env('BRAND_ACCENT', '#C8102E'),     // vermelho
    light: '#FFFFFF',
    dark: '#111111',
    // Logo oficial só entra se a titular fornecer o arquivo autorizado.
    logoFile: env('BRAND_LOGO_FILE'),
  },
};

export function requireConfig(keys, integration) {
  const missing = keys.filter((k) => !k.value);
  if (missing.length) {
    const names = missing.map((k) => k.name).join(', ');
    const err = new Error(`Integração "${integration}" indisponível: configure ${names} no .env`);
    err.code = 'INTEGRATION_UNAVAILABLE';
    err.integration = integration;
    throw err;
  }
}
