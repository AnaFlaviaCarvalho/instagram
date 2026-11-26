// Handlers da fila: cada tipo de job executa uma etapa e enfileira a próxima.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { query, one, many } from '../db/index.js';
import { audit } from '../core/audit.js';
import { transition, getContent } from '../core/status.js';
import { analyzeCompliance, validateReelScript, validateCaption } from '../core/compliance.js';
import { getMode, getSetting } from '../core/settings.js';
import { AutopilotError } from '../core/errors.js';
import { enqueue } from '../queue/queue.js';
import * as agents from '../agents/index.js';
import { findBroll, download } from '../integrations/stock.js';
import { getNarration } from '../integrations/tts.js';
import { renderReel, renderCover, renderSlide, checkReelSpecs } from '../video/render.js';
import { publishContent } from './publisher.js';
import { meta } from '../integrations/meta.js';

export const contentDir = (id) => path.join(config.storageDir, 'content', id);
const handle = () => [config.profile.handle ? `@${config.profile.handle.replace(/^@/, '')}` : config.profile.name, config.profile.city].filter(Boolean).join(' · ');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: config.timezone });

async function registerAsset(contentId, kind, provider, file, license, extra = {}) {
  await query('INSERT INTO media_assets(content_id, kind, provider, source_url, license, author, path, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [contentId, kind, provider, extra.source_url ?? null, license, extra.author ?? null, file, extra.metadata ?? {}]);
}

// ---------------------------------------------------------------- Pesquisa
export async function research(job) {
  const date = job.payload.date ?? today();
  const faqs = (await many(`SELECT text FROM interactions WHERE classification='duvida' AND received_at > now() - interval '30 days' ORDER BY received_at DESC LIMIT 20`)).map((r) => r.text);
  const recentTopics = (await many(`SELECT title FROM research_topics WHERE research_date > now() - interval '21 days'`)).map((r) => r.title);
  const lastReport = await one('SELECT data FROM reports ORDER BY week_start DESC LIMIT 1');
  const out = await agents.researcher.run({ date, sources: job.payload.sources ?? [], faqs, recentTopics, performance: lastReport?.data?.summary });
  let n = 0;
  for (const t of out.topics) {
    const r = await query(`INSERT INTO research_topics(research_date, title, justification, recommended_format, objective, pillar, priority, sources)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (research_date, title) DO NOTHING`,
      [date, t.title, t.justification, t.recommended_format, t.objective, t.pillar, t.priority, JSON.stringify(t.sources ?? [])]);
    n += r.rowCount;
  }
  return { topics: n };
}

// ---------------------------------------------------------------- Planejamento
export async function plan(job) {
  const period = job.payload.period ?? 'semanal';
  const start = job.payload.startDate ?? today();
  const days = period === 'mensal' ? 30 : 7;
  const end = new Date(new Date(`${start}T12:00:00Z`).getTime() + (days - 1) * 86400000).toISOString().slice(0, 10);
  const topics = await many(`SELECT id, title, recommended_format, objective, pillar, priority FROM research_topics WHERE status='nova' ORDER BY priority DESC, created_at DESC LIMIT 15`);
  const lastReport = await one('SELECT data FROM reports ORDER BY week_start DESC LIMIT 1');
  const rules = await getSetting('automatic_rules');
  const strategy = await agents.strategist.run({ period, startDate: start, endDate: end, lastReport: lastReport?.data, topics, rules });
  const planRow = await one(`INSERT INTO editorial_plans(period, start_date, end_date, strategy) VALUES ($1,$2,$3,$4)
    ON CONFLICT (period, start_date) DO UPDATE SET strategy=EXCLUDED.strategy RETURNING id`, [period, start, end, strategy]);
  const created = [];
  for (const item of strategy.calendar) {
    const topic = topics.find((t) => t.title === item.theme);
    const exists = await one('SELECT id FROM content_items WHERE plan_id=$1 AND theme=$2', [planRow.id, item.theme]);
    if (exists) continue;
    const scheduledAt = new Date(`${item.date}T${item.time || '19:00'}:00-03:00`);
    const c = await one(`INSERT INTO content_items(plan_id, topic_id, theme, objective, pillar, format, status, scheduled_at)
      VALUES ($1,$2,$3,$4,$5,$6,'planejado',$7) RETURNING id`, [planRow.id, topic?.id ?? null, item.theme, item.objective, item.pillar, item.format, scheduledAt]);
    if (topic) await query(`UPDATE research_topics SET status='usada' WHERE id=$1`, [topic.id]);
    await query(`INSERT INTO content_status_history(content_id, to_status, actor, note) VALUES ($1,'planejado','estrategista','Criado pelo planejamento')`, [c.id]);
    if (item.format !== 'story') await enqueue('script', { contentId: c.id, dedupeKey: `script:${c.id}` });
    created.push(c.id);
  }
  return { plan: planRow.id, contents: created.length };
}

// ---------------------------------------------------------------- Roteiro
export async function script(job) {
  const c = await getContent(job.content_id);
  const facts = (await getSetting('confirmed_facts')) ?? [];
  const stories = (await getSetting('authorized_stories')) ?? [];
  const s = await agents.copywriter.run(c, { facts, authorizedStories: stories }, c.id);
  const hashtags = (s.hashtags ?? []).map((h) => h.replace(/^#/, '')).slice(0, 30);
  await transition(c.id, 'roteirizado', 'copywriter', null, { script: s, caption: s.caption, cta: s.cta, hashtags, keywords: s.keywords ?? [] });
  await enqueue('visual', { contentId: c.id, dedupeKey: `visual:${c.id}` });
  return { ok: true };
}

// ---------------------------------------------------------------- Criação visual
export async function visual(job) {
  const c = await getContent(job.content_id);
  const v = await agents.creativeDirector.run(c, c.id);
  const dir = contentDir(c.id); fs.mkdirSync(dir, { recursive: true });
  const files = { ...(c.files ?? {}) };
  if (c.format === 'carrossel') {
    const slides = c.script.slides ?? [];
    files.slides = [];
    for (const [i, s] of slides.entries()) {
      const f = await renderSlide({ title: s.title, body: s.body, index: i + 1, total: slides.length, out: path.join(dir, `slide-${i + 1}.jpg`), handle: handle() });
      files.slides.push(f);
      await registerAsset(c.id, 'slide', 'local_ffmpeg', f, 'Gerado localmente pelo sistema');
    }
  } else if (c.format === 'imagem') {
    files.image = await renderCover({ title: v.cover.title, subtitle: v.cover.subtitle, out: path.join(dir, 'imagem.jpg'), handle: handle() });
    await registerAsset(c.id, 'cover', 'local_ffmpeg', files.image, 'Gerado localmente pelo sistema');
  }
  await transition(c.id, 'visual_pronto', 'diretor_criacao', null, { visual: v, files });
  await enqueue(c.format === 'reel' ? 'video' : 'validate', { contentId: c.id, dedupeKey: `${c.format === 'reel' ? 'video' : 'validate'}:${c.id}` });
  return { ok: true };
}

// ---------------------------------------------------------------- Vídeo
export async function video(job) {
  const c = await getContent(job.content_id);
  const dir = contentDir(c.id); fs.mkdirSync(path.join(dir, 'broll'), { recursive: true });
  // B-roll: gancho reaproveita a busca da primeira cena.
  const queries = [c.visual?.broll_queries?.[0] ?? c.script.scenes[0]?.broll_query, ...c.script.scenes.map((s, i) => c.visual?.broll_queries?.[i] ?? s.broll_query)];
  const clips = [];
  for (const [i, q] of queries.entries()) {
    const found = q ? await findBroll(q) : null;
    if (!found) { clips.push(null); continue; }
    const f = await download(found.url, path.join(dir, 'broll', `clip-${i}.mp4`));
    await registerAsset(c.id, 'broll', found.provider, f, found.license, { source_url: found.page, author: found.author, metadata: { query: q } });
    clips.push({ scene: i, file: f, provider: found.provider, license: found.license });
  }
  const narration = await getNarration(c, dir);
  if (narration.file) await registerAsset(c.id, 'narration', narration.kind, narration.file, narration.license);
  const editPlan = await agents.videoProducer.plan(c, clips.filter(Boolean), narration.kind, c.id);
  const r = await renderReel({ script: c.script, visual: c.visual, editPlan, clips: clips.map((x) => x?.file ?? null), narration, outDir: dir, handle: handle() });
  const specErrors = checkReelSpecs(r.info);
  if (specErrors.length) throw new AutopilotError(`Vídeo fora da especificação: ${specErrors.join('; ')}`, 'VIDEO_SPEC');
  await registerAsset(c.id, 'final_video', 'local_ffmpeg', r.video, 'Montagem própria', { metadata: r.info });
  await registerAsset(c.id, 'cover', 'local_ffmpeg', r.cover, 'Gerado localmente pelo sistema');
  if (!config.media.musicFile) await registerAsset(c.id, 'music', 'local_ffmpeg', r.music, 'Trilha original gerada localmente');
  else await registerAsset(c.id, 'music', 'trilha_licenciada', r.music, config.media.musicLicense || 'Licença informada pela titular');
  const files = { ...(c.files ?? {}), video: r.video, cover: r.cover, subtitles: r.subtitles, narration: narration.file, narration_kind: narration.kind, edit_plan: editPlan, duration: r.info.duration };
  await transition(c.id, 'video_pronto', 'produtor_video', `Narração: ${narration.kind}; B-roll: ${clips.filter(Boolean).length}/${clips.length}`, { files });
  await enqueue('validate', { contentId: c.id, dedupeKey: `validate:${c.id}` });
  return { video: r.video, duration: r.info.duration };
}

// ---------------------------------------------------------------- Validação + roteamento para aprovação
export async function validate(job) {
  const c = await getContent(job.content_id);
  const comp = analyzeCompliance(c);
  const errors = [...validateCaption(c.caption)];
  if (c.format === 'reel') errors.push(...validateReelScript(c.script));
  const review = await agents.prepublishReviewer.run(c, c.id);
  const blocking = review.issues.filter((i) => i.severity === 'bloqueante').map((i) => i.description);
  const requiresHuman = comp.requiresHumanApproval || review.needs_human_approval;
  const validation = { compliance: comp, errors, review, checked_at: new Date().toISOString() };
  const flags = [...new Set([...comp.flags, ...(review.needs_human_approval && !comp.flags.length ? ['revisao_ia'] : [])])];
  if (comp.blocked || errors.length || blocking.length) {
    const reason = [...comp.violations, ...errors, ...blocking].join('; ');
    await query('UPDATE content_items SET validation=$2, sensitivity_flags=$3, requires_human_approval=true, last_error=$4 WHERE id=$1', [c.id, validation, flags, reason]);
    await transition(c.id, 'bloqueado', 'validacao', reason);
    await audit('validacao', 'content.blocked', 'content', c.id, { reason });
    return { blocked: reason };
  }
  // A legenda final revisada só substitui a original se ainda contiver as hashtags.
  await transition(c.id, 'validado', 'validacao', null, { validation, sensitivity_flags: flags, requires_human_approval: requiresHuman, last_error: null });
  const mode = await getMode();
  const rules = (await getSetting('automatic_rules')) ?? {};
  const autoOk = mode === 'automatico' && !requiresHuman && c.pre_authorized
    && (!rules.allowed_formats || rules.allowed_formats.includes(c.format))
    && (!rules.allowed_pillars || !c.pillar || rules.allowed_pillars.includes(c.pillar));
  if (autoOk) {
    await transition(c.id, 'aprovado', 'sistema', 'Aprovado pelas regras do modo automático', { approval_status: 'aprovado', approved_by: 'sistema:regras_automaticas', approved_at: new Date() });
    await schedulePublish(c.id, 'sistema');
  } else {
    await transition(c.id, 'aguardando_aprovacao', 'validacao', requiresHuman ? `Exige aprovação humana: ${flags.join(', ')}` : 'Aguardando aprovação');
  }
  return { requiresHuman, flags };
}

// ---------------------------------------------------------------- Aprovação humana (chamada pelo dashboard/CLI)
export async function approve(contentId, user, notes = null) {
  const c = await getContent(contentId);
  if (c.status !== 'aguardando_aprovacao') throw new AutopilotError(`Conteúdo está em "${c.status}", não em aguardando aprovação`, 'BAD_STATE');
  await transition(contentId, 'aprovado', user, notes, { approval_status: 'aprovado', approved_by: user, approved_at: new Date(), approval_notes: notes });
  await audit(user, 'content.approved', 'content', contentId, { notes });
  return schedulePublish(contentId, user);
}
export async function reject(contentId, user, notes, { requestChanges = false } = {}) {
  const c = await getContent(contentId);
  if (!['aguardando_aprovacao', 'bloqueado', 'aprovado', 'agendado'].includes(c.status)) throw new AutopilotError(`Conteúdo em "${c.status}" não pode ser reprovado`, 'BAD_STATE');
  await query(`UPDATE jobs SET status='done', last_error='Cancelado por reprovação' WHERE content_id=$1 AND type='publish' AND status IN ('queued','blocked')`, [contentId]);
  if (requestChanges) {
    // Volta ao roteirista com as observações da aprovação.
    await transition(contentId, 'planejado', user, notes, { approval_status: 'ajustes', approval_notes: notes, approved_by: null, approved_at: null });
    await enqueue('script', { contentId, dedupeKey: `script:${contentId}` });
  } else if (['aprovado', 'agendado', 'bloqueado'].includes(c.status)) {
    await transition(contentId, 'cancelado', user, notes, { approval_status: 'reprovado', approval_notes: notes });
  } else {
    await transition(contentId, 'reprovado', user, notes, { approval_status: 'reprovado', approval_notes: notes });
  }
  await audit(user, requestChanges ? 'content.changes_requested' : 'content.rejected', 'content', contentId, { notes });
}

export async function schedulePublish(contentId, actor) {
  const mode = await getMode();
  const c = await getContent(contentId);
  if (mode === 'rascunho') return { scheduled: false, reason: 'Modo rascunho: aprovado, mas não será publicado' };
  const runAfter = c.scheduled_at && new Date(c.scheduled_at) > new Date() ? c.scheduled_at : new Date();
  await transition(contentId, 'agendado', actor, `Publicação em ${new Date(runAfter).toLocaleString('pt-BR', { timeZone: config.timezone })}`);
  await enqueue('publish', { contentId, runAfter, dedupeKey: `publish:${contentId}`, maxAttempts: 6 });
  return { scheduled: true, runAfter };
}

// ---------------------------------------------------------------- Publicação
export async function publish(job) {
  const c = await getContent(job.content_id);
  if (c.ig_media_id) return { alreadyPublished: true };
  if (!['agendado', 'publicando', 'aprovado'].includes(c.status)) throw new AutopilotError(`Conteúdo em "${c.status}" não pode ser publicado`, 'BAD_STATE');
  if (c.status !== 'publicando') await transition(c.id, 'publicando', 'publicacao');
  const r = await publishContent(await getContent(c.id));
  await transition(c.id, 'publicado', 'publicacao', r.permalink, { ig_media_id: r.mediaId, ig_permalink: r.permalink, published_at: r.timestamp ? new Date(r.timestamp) : new Date(), last_error: null });
  await transition(c.id, 'monitorando', 'sistema');
  // Coleta de métricas em 1 h, 24 h, 72 h e 7 dias
  for (const [h, last] of [[1, false], [24, false], [72, false], [168, true]]) {
    await enqueue('monitor', { contentId: c.id, runAfter: new Date(Date.now() + h * 3600000), payload: { final: last }, dedupeKey: `monitor:${c.id}:${h}` });
  }
  return r;
}

// ---------------------------------------------------------------- Monitoramento
export async function monitor(job) {
  const c = await getContent(job.content_id);
  if (!c.ig_media_id) throw new AutopilotError('Conteúdo sem ID de mídia', 'BAD_STATE');
  const { metrics, raw } = await meta.getMediaInsights(c.ig_media_id, c.format === 'reel');
  await query('INSERT INTO metrics_snapshots(content_id, ig_media_id, metrics, raw) VALUES ($1,$2,$3,$4)', [c.id, c.ig_media_id, metrics, raw]);
  await query('UPDATE content_items SET metrics=$2, updated_at=now() WHERE id=$1', [c.id, { ...metrics, collected_at: new Date().toISOString() }]);
  if (job.payload.final && c.status === 'monitorando') await transition(c.id, 'concluido', 'analista');
  return metrics;
}

export async function accountSnapshot() {
  const a = await meta.getAccount();
  await query('INSERT INTO account_snapshots(followers_count, media_count, raw) VALUES ($1,$2,$3)', [a.followers_count ?? null, a.media_count ?? null, a]);
  return a;
}

// ---------------------------------------------------------------- Relacionamento
export async function processInteraction({ channel, externalId, mediaId, author, text, raw }) {
  const existing = await one('SELECT id FROM interactions WHERE external_id=$1', [externalId]);
  if (existing) return { duplicate: true };
  const content = mediaId ? await one('SELECT id, theme FROM content_items WHERE ig_media_id=$1', [mediaId]) : null;
  // Se a classificação falhar (kill switch, orçamento, API fora), o comentário é guardado para atendimento humano.
  const a = await agents.engagementAgent.run({ text, author, channel, postTheme: content?.theme })
    .catch((e) => ({ classification: null, suggested_reply: '', needs_human: true, lead_interest: 'nenhum', reason: `Não classificado: ${e.message}` }));
  let leadId = null;
  if (a.classification === 'oportunidade') {
    const lead = await one(`INSERT INTO leads(ig_username, interest, source_content) VALUES ($1,$2,$3) RETURNING id`, [author, a.lead_interest, content?.id ?? null]);
    leadId = lead.id;
  }
  const status = a.needs_human || a.classification === 'humano' ? 'humano' : a.classification === 'spam' ? 'ignorada' : 'pendente';
  await query(`INSERT INTO interactions(channel, external_id, ig_media_id, content_id, author_username, text, classification, suggested_reply, reply_status, lead_id, raw)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (external_id) DO NOTHING`,
    [channel, externalId, mediaId, content?.id ?? null, author, text, a.classification, a.suggested_reply, status, leadId, raw ?? null]);
  return a;
}

export async function comments() {
  const recent = await many(`SELECT ig_media_id FROM content_items WHERE ig_media_id IS NOT NULL AND published_at > now() - interval '14 days'`);
  let n = 0;
  for (const { ig_media_id: mediaId } of recent) {
    const list = await meta.listComments(mediaId);
    for (const cm of list.data ?? []) {
      const r = await processInteraction({ channel: 'comentario', externalId: cm.id, mediaId, author: cm.username, text: cm.text, raw: cm });
      if (!r.duplicate) n++;
    }
  }
  return { new: n };
}

// Respostas só saem após aprovação humana no dashboard.
export async function sendReply(interactionId, user, textOverride = null) {
  const it = await one('SELECT * FROM interactions WHERE id=$1', [interactionId]);
  if (!it) throw new Error('Interação não encontrada');
  if (it.reply_status === 'enviada') return { already: true };
  if (it.channel !== 'comentario') throw new AutopilotError('Respostas a mensagens diretas devem ser enviadas pelo app do Instagram', 'UNSUPPORTED');
  const message = textOverride ?? it.suggested_reply;
  const r = await meta.replyToComment(it.external_id, message);
  await query(`UPDATE interactions SET reply_status='enviada', suggested_reply=$2 WHERE id=$1`, [interactionId, message]);
  await audit(user, 'interaction.reply_sent', 'interaction', interactionId, { replyId: r.id });
  return r;
}

// ---------------------------------------------------------------- Relatório semanal
export async function report(job) {
  const weekStart = job.payload.weekStart ?? new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const items = await many(`SELECT c.id AS content_id, c.theme, c.format, c.pillar, c.published_at, c.ig_permalink, c.metrics
    FROM content_items c WHERE c.published_at >= $1::date AND c.published_at < $1::date + 7 ORDER BY c.published_at`, [weekStart]);
  const leads = await many(`SELECT source_content, interest, status FROM leads WHERE created_at >= $1::date AND created_at < $1::date + 7`, [weekStart]);
  const acc = await many(`SELECT followers_count, collected_at FROM account_snapshots WHERE collected_at >= $1::date - 1 AND collected_at < $1::date + 8 ORDER BY collected_at`, [weekStart]);
  const account = acc.length ? { followers_start: acc[0].followers_count, followers_end: acc[acc.length - 1].followers_count } : { followers: 'não disponível' };
  const data = await agents.analyst.run({ weekStart, items, account, leads });
  const md = renderReportMarkdown(weekStart, data, items);
  await query(`INSERT INTO reports(week_start, data, markdown) VALUES ($1,$2,$3) ON CONFLICT (week_start) DO UPDATE SET data=EXCLUDED.data, markdown=EXCLUDED.markdown, created_at=now()`, [weekStart, data, md]);
  return { weekStart, items: items.length };
}

export function renderReportMarkdown(weekStart, d, items) {
  const li = (a) => (a.length ? a.map((x) => `- ${x}`).join('\n') : '- (nenhum)');
  return `# Relatório semanal — semana de ${weekStart}

${d.summary}

**Publicações na semana:** ${items.length}
**Engajamento médio:** ${d.engagement.engagement_rate} · **Conversão:** ${d.engagement.conversion_rate}

## Melhores conteúdos
${li(d.best.map((b) => `${b.theme} — ${b.evidence}`))}

## Piores conteúdos
${li(d.worst.map((b) => `${b.theme} — ${b.evidence}`))}

## Temas e formatos com potencial
${li(d.themes_formats.map((t) => `${t.item} — ${t.evidence}`))}

## Recomendações para a próxima semana
${li(d.recommendations)}

## Experimentos
${li(d.experiments.map((e) => `${e.hypothesis} (medir: ${e.how_to_measure}; duração: ${e.duration})`))}

## Limitações dos dados
${li(d.caveats)}
`;
}

export const HANDLERS = { research, plan, script, visual, video, validate, publish, monitor, comments, report, account: accountSnapshot };
