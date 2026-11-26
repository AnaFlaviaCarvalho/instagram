// Dashboard + API do Instagram Autopilot.
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { config } from '../config.js';
import { query, one, many } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { audit } from '../core/audit.js';
import { requireRole } from '../core/auth.js';
import { getMode, setMode, getKillSwitch, setKillSwitch, getSetting, setSetting } from '../core/settings.js';
import { spendSummary } from '../core/spend.js';
import { queueStats, enqueue, unblock } from '../queue/queue.js';
import { approve, reject, processInteraction, sendReply, schedulePublish } from '../orchestrator/handlers.js';
import { retryContent, drain } from '../orchestrator/worker.js';
import { TRIGGERS, startInternalScheduler } from '../orchestrator/triggers.js';
import { transition } from '../core/status.js';
import { forwardLeadToCrm, whatsappLink } from '../integrations/crm.js';
import { installMocks } from '../agents/mocks.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use((_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'no-referrer'); next(); });

  // Arquivos de mídia: públicos (a Meta precisa baixar o vídeo), caminhos com UUID.
  app.use('/media/content', express.static(path.join(config.storageDir, 'content'), { index: false, dotfiles: 'deny', fallthrough: false }));
  app.get('/health', async (_req, res) => { await query('SELECT 1'); res.json({ ok: true }); });

  // ---------------- Webhooks oficiais da Meta (comentários)
  app.get('/webhooks/meta', (req, res) => {
    if (req.query['hub.mode'] === 'subscribe' && config.meta.webhookVerifyToken && req.query['hub.verify_token'] === config.meta.webhookVerifyToken) return res.send(req.query['hub.challenge']);
    res.sendStatus(403);
  });
  app.post('/webhooks/meta', async (req, res) => {
    const sig = req.headers['x-hub-signature-256'];
    if (!config.meta.appSecret || !sig) return res.sendStatus(401);
    const expected = `sha256=${crypto.createHmac('sha256', config.meta.appSecret).update(req.rawBody ?? '').digest('hex')}`;
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.sendStatus(401);
    res.sendStatus(200);
    for (const entry of req.body.entry ?? []) {
      for (const ch of entry.changes ?? []) {
        if (ch.field !== 'comments') continue;
        const v = ch.value ?? {};
        await processInteraction({ channel: 'comentario', externalId: v.id, mediaId: v.media?.id, author: v.from?.username, text: v.text ?? '', raw: v }).catch((e) => console.error('[webhook]', e.message));
      }
    }
  });

  const viewer = requireRole('viewer'); const approver = requireRole('approver'); const admin = requireRole('admin');
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const actor = (req) => req.user.email;

  app.get('/', viewer, (_req, res) => res.sendFile(path.join(config.root, 'src', 'dashboard', 'public', 'index.html')));
  app.get('/api/me', viewer, (req, res) => res.json(req.user));

  app.get('/api/overview', viewer, wrap(async (_req, res) => {
    const byStatus = await many('SELECT status, COUNT(*)::int AS n FROM content_items GROUP BY status');
    const pending = await one(`SELECT COUNT(*)::int AS n FROM content_items WHERE status='aguardando_aprovacao'`);
    const blockedJobs = await many(`SELECT id, type, content_id, last_error, updated_at FROM jobs WHERE status IN ('blocked','dead') ORDER BY updated_at DESC LIMIT 20`);
    const published = await many(`SELECT id, theme, format, ig_permalink, published_at, metrics FROM content_items WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 10`);
    const followers = await one('SELECT followers_count, collected_at FROM account_snapshots ORDER BY collected_at DESC LIMIT 1');
    res.json({ mode: await getMode(), killSwitch: await getKillSwitch(), byStatus, pendingApprovals: pending.n, blockedJobs, published, followers, spend: await spendSummary(), queue: await queueStats() });
  }));

  // ---------------- Conteúdos
  app.get('/api/contents', viewer, wrap(async (req, res) => {
    const rows = await many(`SELECT id, theme, objective, pillar, format, status, scheduled_at, approval_status, requires_human_approval, sensitivity_flags,
      pre_authorized, ig_permalink, published_at, last_error, updated_at FROM content_items WHERE ($1::text IS NULL OR status=$1) ORDER BY updated_at DESC LIMIT 200`, [req.query.status ?? null]);
    res.json(rows);
  }));
  app.get('/api/contents/:id', viewer, wrap(async (req, res) => {
    const c = await one('SELECT * FROM content_items WHERE id=$1', [req.params.id]);
    if (!c) return res.status(404).json({ error: 'Não encontrado' });
    const rel = (f) => (f ? `/media/${path.relative(config.storageDir, f).split(path.sep).join('/')}` : null);
    c.preview = { video: rel(c.files?.video), cover: rel(c.files?.cover), image: rel(c.files?.image), slides: (c.files?.slides ?? []).map(rel) };
    res.json({
      content: c,
      history: await many('SELECT * FROM content_status_history WHERE content_id=$1 ORDER BY id', [c.id]),
      assets: await many('SELECT kind, provider, license, author, source_url, created_at FROM media_assets WHERE content_id=$1 ORDER BY created_at', [c.id]),
      attempts: await many('SELECT step, ok, response, created_at FROM publish_attempts WHERE content_id=$1 ORDER BY id', [c.id]),
      jobs: await many('SELECT id, type, status, attempts, last_error, run_after FROM jobs WHERE content_id=$1 ORDER BY id', [c.id]),
      metrics: await many('SELECT collected_at, metrics FROM metrics_snapshots WHERE content_id=$1 ORDER BY collected_at', [c.id]),
    });
  }));
  app.post('/api/contents', approver, wrap(async (req, res) => {
    const { theme, objective = 'alcance', pillar = 'educativo', format = 'reel', scheduled_at = null } = req.body;
    if (!theme) return res.status(400).json({ error: 'Informe o tema' });
    const c = await one(`INSERT INTO content_items(theme, objective, pillar, format, status, scheduled_at) VALUES ($1,$2,$3,$4,'planejado',$5) RETURNING id`, [theme, objective, pillar, format, scheduled_at]);
    await query(`INSERT INTO content_status_history(content_id, to_status, actor, note) VALUES ($1,'planejado',$2,'Criado manualmente')`, [c.id, actor(req)]);
    await enqueue('script', { contentId: c.id, dedupeKey: `script:${c.id}` });
    await audit(actor(req), 'content.create', 'content', c.id, req.body);
    res.status(201).json(c);
  }));
  app.post('/api/contents/:id/approve', approver, wrap(async (req, res) => res.json(await approve(req.params.id, actor(req), req.body.notes ?? null))));
  app.post('/api/contents/:id/reject', approver, wrap(async (req, res) => { await reject(req.params.id, actor(req), req.body.notes ?? null); res.json({ ok: true }); }));
  app.post('/api/contents/:id/request-changes', approver, wrap(async (req, res) => {
    if (!req.body.notes) return res.status(400).json({ error: 'Descreva os ajustes' });
    await reject(req.params.id, actor(req), req.body.notes, { requestChanges: true }); res.json({ ok: true });
  }));
  app.post('/api/contents/:id/preauthorize', admin, wrap(async (req, res) => {
    await query('UPDATE content_items SET pre_authorized=$2 WHERE id=$1', [req.params.id, req.body.value !== false]);
    await audit(actor(req), 'content.preauthorize', 'content', req.params.id, { value: req.body.value !== false }); res.json({ ok: true });
  }));
  app.post('/api/contents/:id/retry', admin, wrap(async (req, res) => { await retryContent(req.params.id, actor(req)); res.json({ ok: true }); }));
  app.post('/api/contents/:id/publish-now', admin, wrap(async (req, res) => {
    const c = await one('SELECT status FROM content_items WHERE id=$1', [req.params.id]);
    if (c?.status === 'agendado') {
      await query(`UPDATE jobs SET run_after=now() WHERE content_id=$1 AND type='publish' AND status='queued'`, [req.params.id]);
      await query('UPDATE content_items SET scheduled_at=now() WHERE id=$1', [req.params.id]);
    } else if (c?.status === 'aprovado') {
      await query('UPDATE content_items SET scheduled_at=now() WHERE id=$1', [req.params.id]);
      const r = await schedulePublish(req.params.id, actor(req));
      if (!r.scheduled) return res.status(409).json({ error: r.reason });
    } else return res.status(409).json({ error: `Conteúdo em "${c?.status}" — aprove antes de publicar` });
    await audit(actor(req), 'content.publish_now', 'content', req.params.id); res.json({ ok: true });
  }));
  app.post('/api/contents/:id/cancel', approver, wrap(async (req, res) => {
    await query(`UPDATE jobs SET status='done', last_error='Cancelado' WHERE content_id=$1 AND status IN ('queued','blocked')`, [req.params.id]);
    await transition(req.params.id, 'cancelado', actor(req), req.body.notes ?? null);
    res.json({ ok: true });
  }));

  // ---------------- Fila
  app.get('/api/jobs', viewer, wrap(async (req, res) => res.json(await many(`SELECT * FROM jobs WHERE ($1::text IS NULL OR status=$1) ORDER BY id DESC LIMIT 200`, [req.query.status ?? null]))));
  app.post('/api/jobs/unblock', admin, wrap(async (req, res) => {
    const n = await unblock({ type: req.body.type ?? null, contentId: req.body.contentId ?? null });
    await audit(actor(req), 'jobs.unblock', 'jobs', null, { n, ...req.body }); res.json({ unblocked: n });
  }));
  app.post('/api/worker/drain', admin, wrap(async (req, res) => res.json(await drain({ max: Math.min(Number(req.body.max ?? 10), 50) }))));

  // ---------------- Controles: modo, kill switch, regras, limites
  app.post('/api/settings/mode', admin, wrap(async (req, res) => { await setMode(req.body.mode, actor(req)); res.json({ mode: await getMode() }); }));
  app.post('/api/kill-switch', approver, wrap(async (req, res) => {
    const activate = req.body.active !== false;
    if (!activate && req.user.role !== 'admin') return res.status(403).json({ error: 'Só admin desativa o botão de interrupção' });
    await setKillSwitch(activate, req.body.reason ?? null, actor(req));
    res.json(await getKillSwitch());
  }));
  const SETTINGS = { 'spend-limits': 'spend_limits', 'automatic-rules': 'automatic_rules', 'confirmed-facts': 'confirmed_facts', 'authorized-stories': 'authorized_stories' };
  app.get('/api/settings', viewer, wrap(async (_req, res) => {
    const out = {}; for (const [k, v] of Object.entries(SETTINGS)) out[k] = await getSetting(v); res.json(out);
  }));
  app.post('/api/settings/:name', admin, wrap(async (req, res) => {
    const key = SETTINGS[req.params.name]; if (!key) return res.status(404).json({ error: 'Configuração desconhecida' });
    await setSetting(key, req.body.value, actor(req)); res.json({ ok: true });
  }));

  // ---------------- Relacionamento e leads
  app.get('/api/interactions', viewer, wrap(async (req, res) => res.json(await many(`SELECT * FROM interactions WHERE ($1::text IS NULL OR reply_status=$1) ORDER BY received_at DESC LIMIT 200`, [req.query.status ?? null]))));
  app.post('/api/interactions/:id/reply', approver, wrap(async (req, res) => res.json(await sendReply(req.params.id, actor(req), req.body.text ?? null))));
  app.post('/api/interactions/:id/ignore', approver, wrap(async (req, res) => { await query(`UPDATE interactions SET reply_status='ignorada' WHERE id=$1`, [req.params.id]); res.json({ ok: true }); }));
  app.get('/api/leads', viewer, wrap(async (_req, res) => res.json(await many('SELECT * FROM leads ORDER BY created_at DESC LIMIT 200'))));
  app.post('/api/leads/:id/consent', approver, wrap(async (req, res) => {
    const { name = null, whatsapp = null, consent_text } = req.body;
    if (!consent_text) return res.status(400).json({ error: 'Registre o texto do consentimento dado pelo lead' });
    const lead = await one(`UPDATE leads SET name=COALESCE($2,name), whatsapp=COALESCE($3,whatsapp), consent_at=now(), consent_text=$4, status='consentido', updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, name, whatsapp, consent_text]);
    await audit(actor(req), 'lead.consent', 'lead', lead.id, { consent_text });
    const crm = await forwardLeadToCrm(lead).catch((e) => ({ error: e.message }));
    if (crm.ok) await query(`UPDATE leads SET status='encaminhado' WHERE id=$1`, [lead.id]);
    const link = whatsappLink(lead.whatsapp, `Olá${lead.name ? `, ${lead.name}` : ''}! Aqui é ${config.profile.name}, do Instagram. Como combinado, vou te explicar como o consórcio pode ajudar no seu plano.`);
    res.json({ lead, crm, whatsapp_link: link });
  }));

  // ---------------- Relatórios, custos, auditoria
  app.get('/api/reports', viewer, wrap(async (_req, res) => res.json(await many('SELECT week_start, markdown, data, created_at FROM reports ORDER BY week_start DESC LIMIT 12'))));
  app.get('/api/spend', viewer, wrap(async (_req, res) => res.json(await spendSummary())));
  app.get('/api/audit', admin, wrap(async (_req, res) => res.json(await many('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300'))));
  app.get('/api/topics', viewer, wrap(async (_req, res) => res.json(await many(`SELECT * FROM research_topics ORDER BY research_date DESC, priority DESC LIMIT 100`))));
  app.get('/api/plans', viewer, wrap(async (_req, res) => res.json(await many(`SELECT * FROM editorial_plans ORDER BY start_date DESC LIMIT 10`))));

  // ---------------- Gatilhos (n8n)
  app.post('/api/triggers/:name', admin, wrap(async (req, res) => {
    const fn = TRIGGERS[req.params.name]; if (!fn) return res.status(404).json({ error: 'Gatilho desconhecido' });
    const r = await fn(req.body ?? {});
    res.json({ enqueued: !!r, job: r ?? null });
  }));

  app.use((err, _req, res, _next) => {
    const status = err.code === 'BAD_STATE' || err.code === 'INVALID_TRANSITION' ? 409 : err.code === 'POLICY' ? 422 : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err.message, code: err.code });
  });
  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (config.llm.provider === 'mock') installMocks();
  await migrate();
  if (process.env.INTERNAL_SCHEDULER === 'true') startInternalScheduler();
  createApp().listen(config.port, () => console.log(`Dashboard em http://localhost:${config.port}`));
}
