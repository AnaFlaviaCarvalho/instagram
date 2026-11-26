// Agente 6 — Publicação. Fluxo idempotente pela Instagram Content Publishing API:
//   container → (upload) → aguarda FINISHED → media_publish → confirma via GET /{media-id}.
// Garantias:
// - Nunca marca como publicado sem o ID e o permalink retornados pela API.
// - Retentativas não duplicam: o ID do container é salvo antes de publicar; numa
//   nova tentativa, se o container já está PUBLISHED, o post é recuperado em vez de recriado.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { query } from '../db/index.js';
import { audit } from '../core/audit.js';
import { assertNotKilled, getMode, getSetting } from '../core/settings.js';
import { PolicyError, IntegrationUnavailableError, AutopilotError } from '../core/errors.js';
import { meta as defaultMeta } from '../integrations/meta.js';

const logAttempt = (contentId, step, ok, request, response) =>
  query('INSERT INTO publish_attempts(content_id, step, ok, request, response) VALUES ($1,$2,$3,$4,$5)', [contentId, step, ok, request ?? null, response ?? null]);

export function publicUrl(file) {
  if (!config.publicBaseUrl) return null;
  const rel = path.relative(config.storageDir, file).split(path.sep).map(encodeURIComponent).join('/');
  return `${config.publicBaseUrl.replace(/\/$/, '')}/media/${rel}`;
}

// Regras que valem em qualquer caminho de publicação (inclusive chamadas manuais).
export async function assertPublishAllowed(content) {
  await assertNotKilled();
  const mode = await getMode();
  if (mode === 'rascunho') throw new PolicyError('Modo rascunho: o sistema não publica. Mude para "aprovação" ou "automático" no dashboard.');
  if (content.approval_status !== 'aprovado') throw new PolicyError('Conteúdo sem aprovação.');
  if (content.requires_human_approval && (!content.approved_by || content.approved_by.startsWith('sistema'))) {
    throw new PolicyError(`Conteúdo sensível (${content.sensitivity_flags.join(', ')}) exige aprovação humana.`);
  }
  if (mode === 'aprovacao' && (!content.approved_by || content.approved_by.startsWith('sistema'))) {
    throw new PolicyError('Modo aprovação: é preciso aprovação humana antes de publicar.');
  }
  if (mode === 'automatico' && content.approved_by?.startsWith('sistema')) {
    const rules = (await getSetting('automatic_rules')) ?? {};
    if (rules.require_pre_authorization !== false && !content.pre_authorized) throw new PolicyError('Modo automático: conteúdo não foi pré-autorizado.');
    if (rules.allowed_formats && !rules.allowed_formats.includes(content.format)) throw new PolicyError(`Modo automático: formato ${content.format} não permitido.`);
    if (rules.allowed_pillars && content.pillar && !rules.allowed_pillars.includes(content.pillar)) throw new PolicyError(`Modo automático: pilar ${content.pillar} não permitido.`);
  }
  const rules = (await getSetting('automatic_rules')) ?? {};
  if (rules.max_posts_per_day) {
    const r = await query(`SELECT COUNT(*)::int AS n FROM content_items WHERE published_at >= date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'`);
    if (r.rows[0].n >= rules.max_posts_per_day) throw new AutopilotError(`Limite diário de ${rules.max_posts_per_day} posts atingido; nova tentativa mais tarde.`, 'DAILY_LIMIT');
  }
}

async function createContainer(content, metaClient) {
  const files = content.files ?? {};
  const caption = content.caption;
  if (content.format === 'reel') {
    if (!files.video || !fs.existsSync(files.video)) throw new AutopilotError('Arquivo do Reel não encontrado', 'MISSING_FILE');
    const coverUrl = files.cover ? publicUrl(files.cover) : undefined;
    const videoUrl = publicUrl(files.video);
    if (videoUrl) {
      const r = await metaClient.createReelContainer({ caption, videoUrl, coverUrl, thumbOffsetMs: coverUrl ? undefined : 1000 });
      await logAttempt(content.id, 'container', true, { videoUrl, coverUrl }, r);
      return r.id;
    }
    const r = await metaClient.createResumableReelContainer({ caption, coverUrl, thumbOffsetMs: coverUrl ? undefined : 1000 });
    await logAttempt(content.id, 'container', true, { upload_type: 'resumable' }, r);
    const up = await metaClient.uploadResumable(r.id, files.video, r.uri);
    await logAttempt(content.id, 'upload', true, { bytes: fs.statSync(files.video).size }, up);
    return r.id;
  }
  // Imagens e carrosséis exigem URL pública (a API não aceita upload direto de imagem).
  if (!config.publicBaseUrl) throw new IntegrationUnavailableError('public_url', 'Configure PUBLIC_BASE_URL (HTTPS público) para publicar imagens e carrosséis.');
  if (content.format === 'imagem') {
    const r = await metaClient.createImageContainer({ imageUrl: publicUrl(files.image ?? files.cover), caption });
    await logAttempt(content.id, 'container', true, {}, r);
    return r.id;
  }
  if (content.format === 'carrossel') {
    const children = [];
    for (const slide of files.slides ?? []) {
      const c = await metaClient.createImageContainer({ imageUrl: publicUrl(slide), isCarouselItem: true });
      children.push(c.id);
    }
    const r = await metaClient.createCarouselContainer({ childrenIds: children, caption });
    await logAttempt(content.id, 'container', true, { children }, r);
    return r.id;
  }
  throw new PolicyError(`Formato ${content.format} não é publicado automaticamente (stories são feitos pela titular).`);
}

// Procura entre os posts recentes um com a mesma legenda (recuperação após falha de rede no media_publish).
async function findPublishedByCaption(content, metaClient, since) {
  const recent = await metaClient.listRecentMedia(10);
  return (recent.data ?? []).find((m) => m.caption?.trim() === content.caption?.trim() && (!since || new Date(m.timestamp) >= new Date(since.getTime() - 120000)));
}

export async function publishContent(content, { metaClient = defaultMeta, waitOpts } = {}) {
  if (content.ig_media_id) {
    return { alreadyPublished: true, mediaId: content.ig_media_id, permalink: content.ig_permalink };
  }
  await assertPublishAllowed(content);
  metaClient.ensureConfigured();

  const limit = await metaClient.getPublishingLimit().catch(() => null);
  const usage = limit?.data?.[0];
  if (usage && usage.config?.quota_total && usage.quota_usage >= usage.config.quota_total) {
    throw new AutopilotError('Limite de publicações da API em 24 h atingido; nova tentativa mais tarde.', 'API_QUOTA');
  }

  let containerId = content.ig_container_id;
  let mediaId = null;
  if (containerId) {
    const st = await metaClient.getContainerStatus(containerId);
    await logAttempt(content.id, 'status', true, { containerId }, st);
    if (st.status_code === 'PUBLISHED') {
      const found = await findPublishedByCaption(content, metaClient);
      if (found) mediaId = found.id;
      else throw new AutopilotError('Container consta como publicado, mas o post não foi localizado. Verificação humana necessária.', 'NEEDS_HUMAN');
    } else if (['ERROR', 'EXPIRED'].includes(st.status_code)) {
      containerId = null; // cria outro
    }
  }
  if (!mediaId && !containerId) {
    containerId = await createContainer(content, metaClient);
    await query('UPDATE content_items SET ig_container_id=$2, publish_attempts=publish_attempts+1, updated_at=now() WHERE id=$1', [content.id, containerId]);
  }
  if (!mediaId) {
    const st = await metaClient.waitForContainer(containerId, waitOpts);
    await logAttempt(content.id, 'status', st?.status_code === 'FINISHED', { containerId }, st);
    if (st?.status_code === 'ERROR' || st?.status_code === 'EXPIRED') {
      await query('UPDATE content_items SET ig_container_id=NULL WHERE id=$1', [content.id]);
      throw new AutopilotError(`A Meta rejeitou o arquivo: ${st.status ?? st.status_code}`, 'META_CONTAINER_ERROR');
    }
    if (st?.status_code !== 'FINISHED') throw new AutopilotError('Vídeo ainda em processamento na Meta; nova tentativa em seguida.', 'META_PROCESSING');
    const startedAt = new Date();
    try {
      const pub = await metaClient.publishContainer(containerId);
      await logAttempt(content.id, 'publish', true, { containerId }, pub);
      mediaId = pub.id;
    } catch (e) {
      await logAttempt(content.id, 'publish', false, { containerId }, { error: e.message });
      // Resultado incerto: confere se o post saiu antes de qualquer nova tentativa.
      const found = await findPublishedByCaption(content, metaClient, startedAt).catch(() => null);
      if (!found) throw e;
      mediaId = found.id;
    }
  }

  // Confirmação obrigatória pela API.
  const media = await metaClient.getMedia(mediaId);
  await logAttempt(content.id, 'verify', !!media?.id, { mediaId }, media);
  if (!media?.id || !media.permalink) throw new AutopilotError('Publicação não confirmada pela API (sem permalink).', 'NOT_CONFIRMED');
  await audit('publicacao', 'content.published', 'content', content.id, { mediaId: media.id, permalink: media.permalink });
  return { mediaId: media.id, permalink: media.permalink, timestamp: media.timestamp };
}
