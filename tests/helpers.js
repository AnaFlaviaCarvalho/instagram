// Ambiente de teste: banco separado, LLM simulado, sem provedores externos.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://autopilot:autopilot@localhost:5432/autopilot_test';
process.env.LLM_PROVIDER = 'mock';
process.env.STOCK_PROVIDER = 'local';
process.env.TTS_PROVIDER = 'none';
process.env.STORAGE_DIR = process.env.TEST_STORAGE_DIR ?? 'storage/test';
process.env.META_IG_USER_ID = '1784000000000';
process.env.META_ACCESS_TOKEN = 'token-de-teste';
process.env.INTERNAL_API_TOKEN = 'token-interno-teste';
process.env.META_APP_SECRET = 'segredo-app-teste';
// Nenhum teste fala com a Meta de verdade: qualquer chamada real cai numa porta fechada local.
process.env.META_GRAPH_HOST = 'http://127.0.0.1:9';
process.env.META_UPLOAD_HOST = 'http://127.0.0.1:9';

const { migrate } = await import('../src/db/migrate.js');
const db = await import('../src/db/index.js');
const { installMocks } = await import('../src/agents/mocks.js');
installMocks();

export async function resetDb() {
  await migrate();
  await db.query(`TRUNCATE jobs, content_status_history, publish_attempts, media_assets, metrics_snapshots, interactions, leads,
    content_items, research_topics, editorial_plans, reports, api_usage, audit_log, account_snapshots, users RESTART IDENTITY CASCADE`);
  await db.query(`UPDATE settings SET value='"rascunho"' WHERE key='mode'`);
  await db.query(`UPDATE settings SET value='{"active": false}' WHERE key='kill_switch'`);
  await db.query(`UPDATE settings SET value='{"monthly_usd": 40, "daily_usd": 5}' WHERE key='spend_limits'`);
  await db.query(`UPDATE settings SET value='{"allowed_formats": ["reel","carrossel","imagem"], "allowed_pillars": ["educativo","institucional","relacionamento"], "max_posts_per_day": 2, "require_pre_authorization": true}' WHERE key='automatic_rules'`);
}

export async function createContent(fields = {}) {
  const f = { theme: 'Tema de teste', objective: 'alcance', pillar: 'educativo', format: 'reel', status: 'planejado', ...fields };
  const cols = Object.keys(f); const vals = Object.values(f);
  return db.one(`INSERT INTO content_items(${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
}

// Cliente falso da Meta que registra as chamadas e simula a API.
export class FakeMeta {
  constructor({ failPublishOnce = false, containerStatus = 'FINISHED' } = {}) {
    this.calls = []; this.media = []; this.failPublishOnce = failPublishOnce; this.containerStatus = containerStatus; this.containers = new Map(); this.n = 0;
  }
  ensureConfigured() {}
  log(m, a) { this.calls.push([m, a]); }
  async getPublishingLimit() { this.log('limit'); return { data: [{ quota_usage: 0, config: { quota_total: 50 } }] }; }
  async createReelContainer(a) { this.log('createReel', a); const id = `C${++this.n}`; this.containers.set(id, { status: this.containerStatus, caption: a.caption }); return { id }; }
  async createResumableReelContainer(a) { this.log('createResumable', a); const id = `C${++this.n}`; this.containers.set(id, { status: this.containerStatus, caption: a.caption }); return { id, uri: `https://rupload.example/${id}` }; }
  async uploadResumable(id) { this.log('upload', id); return { success: true }; }
  async getContainerStatus(id) { this.log('status', id); return { status_code: this.containers.get(id)?.status ?? 'EXPIRED' }; }
  async waitForContainer(id) { return this.getContainerStatus(id); }
  async publishContainer(id) {
    this.log('publish', id);
    const c = this.containers.get(id);
    const mediaId = `M${this.media.length + 1}`;
    this.media.push({ id: mediaId, caption: c.caption, timestamp: new Date().toISOString(), permalink: `https://www.instagram.com/reel/${mediaId}/` });
    c.status = 'PUBLISHED';
    if (this.failPublishOnce) { this.failPublishOnce = false; throw Object.assign(new Error('timeout de rede'), { code: 'META_API', retryable: true }); }
    return { id: mediaId };
  }
  async listRecentMedia() { this.log('recent'); return { data: [...this.media].reverse() }; }
  async getMedia(id) { this.log('getMedia', id); return this.media.find((m) => m.id === id) ?? {}; }
}

export { db };
