// Cliente da API oficial da Meta (Instagram API com login do Facebook / Graph API).
// Usa somente endpoints oficiais e token de acesso: nunca senha, nunca automação de navegador.
// Documentação: Instagram Platform → Content Publishing, Insights, Comment Moderation.
import fs from 'node:fs';
import { config, requireConfig } from '../config.js';
import { IntegrationUnavailableError, AutopilotError } from '../core/errors.js';

export class MetaApiError extends AutopilotError {
  constructor(message, { status, fbError, retryable }) {
    super(message, 'META_API', { status, fbError, retryable });
  }
}

const REDACT = (s) => String(s).replace(/access_token=[^&\s]+/g, 'access_token=***');

export class MetaClient {
  constructor({ fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), cfg = config.meta } = {}) {
    this.fetch = fetchImpl;
    this.sleep = sleep;
    this.cfg = cfg;
  }

  ensureConfigured() {
    try {
      requireConfig([
        { name: 'META_IG_USER_ID', value: this.cfg.igUserId },
        { name: 'META_ACCESS_TOKEN', value: this.cfg.accessToken },
      ], 'meta');
    } catch (e) { throw new IntegrationUnavailableError('meta', e.message); }
  }

  url(path, params = {}) {
    const u = new URL(`${this.cfg.graphHost}/${this.cfg.graphVersion}/${path.replace(/^\//, '')}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    u.searchParams.set('access_token', this.cfg.accessToken);
    return u;
  }

  async call(method, path, params = {}) {
    this.ensureConfigured();
    const u = this.url(path, method === 'GET' ? params : {});
    const init = { method };
    if (method !== 'GET') {
      init.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      init.body = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString();
    }
    let res;
    try {
      res = await this.fetch(u, init);
    } catch (e) {
      throw new MetaApiError(`Falha de rede ao chamar a Meta (${method} ${path}): ${e.message}`, { retryable: true, status: 0 });
    }
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
    if (!res.ok || body.error) {
      const fe = body.error ?? {};
      // 190 = token inválido/expirado; 10/200/3 = permissão → exige ação humana
      if ([190, 102, 10, 200, 3].includes(fe.code) || res.status === 401 || res.status === 403) {
        throw new IntegrationUnavailableError('meta', `Meta recusou as credenciais/permissões (código ${fe.code ?? res.status}): ${fe.message ?? 'sem detalhe'}. Gere um novo token ou revise as permissões do App.`);
      }
      const retryable = res.status >= 500 || res.status === 429 || [1, 2, 4, 17, 32, 613, 9007].includes(fe.code) || fe.is_transient === true;
      throw new MetaApiError(`Erro da Meta (${method} ${REDACT(path)}): ${fe.message ?? res.status}`, { status: res.status, fbError: fe, retryable });
    }
    return body;
  }

  // ----- Publicação -----
  createReelContainer({ caption, videoUrl, coverUrl, shareToFeed = true, thumbOffsetMs }) {
    return this.call('POST', `${this.cfg.igUserId}/media`, { media_type: 'REELS', video_url: videoUrl, caption, cover_url: coverUrl, share_to_feed: shareToFeed, thumb_offset: thumbOffsetMs });
  }
  createResumableReelContainer({ caption, coverUrl, shareToFeed = true, thumbOffsetMs }) {
    return this.call('POST', `${this.cfg.igUserId}/media`, { media_type: 'REELS', upload_type: 'resumable', caption, cover_url: coverUrl, share_to_feed: shareToFeed, thumb_offset: thumbOffsetMs });
  }
  async uploadResumable(containerId, filePath, uri) {
    this.ensureConfigured();
    const data = fs.readFileSync(filePath);
    const target = uri ?? `${this.cfg.uploadHost}/ig-api-upload/${this.cfg.graphVersion}/${containerId}`;
    const res = await this.fetch(target, { method: 'POST', headers: { Authorization: `OAuth ${this.cfg.accessToken}`, offset: '0', file_size: String(data.length) }, body: data });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.success === false) throw new MetaApiError(`Falha no upload do vídeo: ${body.debug_info?.message ?? res.status}`, { status: res.status, retryable: res.status >= 500 });
    return body;
  }
  createImageContainer({ imageUrl, caption, isCarouselItem = false }) {
    return this.call('POST', `${this.cfg.igUserId}/media`, { image_url: imageUrl, caption: isCarouselItem ? undefined : caption, is_carousel_item: isCarouselItem || undefined });
  }
  createCarouselContainer({ childrenIds, caption }) {
    return this.call('POST', `${this.cfg.igUserId}/media`, { media_type: 'CAROUSEL', children: childrenIds.join(','), caption });
  }
  getContainerStatus(containerId) { return this.call('GET', containerId, { fields: 'status_code,status' }); }
  publishContainer(containerId) { return this.call('POST', `${this.cfg.igUserId}/media_publish`, { creation_id: containerId }); }
  getMedia(mediaId) { return this.call('GET', mediaId, { fields: 'id,permalink,timestamp,media_type,media_product_type,caption' }); }
  listRecentMedia(limit = 10) { return this.call('GET', `${this.cfg.igUserId}/media`, { fields: 'id,caption,timestamp,permalink', limit }); }
  getPublishingLimit() { return this.call('GET', `${this.cfg.igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' }); }

  async waitForContainer(containerId, { attempts = 20, intervalMs = 15000 } = {}) {
    let last;
    for (let i = 0; i < attempts; i++) {
      last = await this.getContainerStatus(containerId);
      if (['FINISHED', 'PUBLISHED', 'ERROR', 'EXPIRED'].includes(last.status_code)) return last;
      await this.sleep(intervalMs);
    }
    return last;
  }

  // ----- Métricas -----
  getAccount() { return this.call('GET', this.cfg.igUserId, { fields: 'username,followers_count,media_count' }); }
  async getMediaInsights(mediaId, isReel) {
    const metrics = ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'total_interactions'];
    if (isReel) metrics.push('ig_reels_avg_watch_time', 'ig_reels_video_view_total_time');
    const body = await this.call('GET', `${mediaId}/insights`, { metric: metrics.join(',') });
    const out = {};
    for (const m of body.data ?? []) out[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? null;
    return { metrics: out, raw: body };
  }

  // ----- Comentários -----
  listComments(mediaId) { return this.call('GET', `${mediaId}/comments`, { fields: 'id,text,username,timestamp', limit: 50 }); }
  replyToComment(commentId, message) { return this.call('POST', `${commentId}/replies`, { message }); }
}

export const meta = new MetaClient();
