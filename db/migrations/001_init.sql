-- Instagram Autopilot — esquema inicial
-- Todas as tabelas usam timestamps com fuso horário. Datas exibidas no fuso America/Sao_Paulo.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Configurações globais (modo de operação, botão de interrupção, limites)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT
);

-- ---------------------------------------------------------------------------
-- Usuários do dashboard e controle de acesso
-- role: admin (tudo), approver (aprova/reprova), viewer (somente leitura)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin','approver','viewer')),
  password_hash  TEXT NOT NULL,
  active         BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Planejamento editorial (Agente 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS editorial_plans (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period       TEXT NOT NULL CHECK (period IN ('semanal','mensal')),
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  strategy     JSONB NOT NULL,          -- posicionamento, pilares, objetivos
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period, start_date)
);

-- ---------------------------------------------------------------------------
-- Pautas priorizadas (Agente 2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS research_topics (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  research_date      DATE NOT NULL,
  title              TEXT NOT NULL,
  justification      TEXT NOT NULL,
  recommended_format TEXT NOT NULL,
  objective          TEXT NOT NULL,
  pillar             TEXT,
  priority           INT NOT NULL DEFAULT 50,
  sources            JSONB NOT NULL DEFAULT '[]',   -- fontes consultadas (somente autorizadas)
  status             TEXT NOT NULL DEFAULT 'nova' CHECK (status IN ('nova','usada','descartada')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (research_date, title)
);

-- ---------------------------------------------------------------------------
-- Conteúdo: o registro central acompanhado pelo orquestrador
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS content_items (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id                 UUID REFERENCES research_topics(id),
  plan_id                  UUID REFERENCES editorial_plans(id),
  theme                    TEXT NOT NULL,
  objective                TEXT NOT NULL,
  pillar                   TEXT,
  format                   TEXT NOT NULL CHECK (format IN ('reel','carrossel','story','imagem')),
  status                   TEXT NOT NULL DEFAULT 'pauta',
  scheduled_at             TIMESTAMPTZ,
  script                   JSONB,                  -- roteiro estruturado (Agente 3)
  caption                  TEXT,
  cta                      TEXT,
  hashtags                 TEXT[] NOT NULL DEFAULT '{}',
  keywords                 TEXT[] NOT NULL DEFAULT '{}',
  visual                   JSONB,                  -- direção de arte (Agente 4)
  files                    JSONB NOT NULL DEFAULT '{}', -- {video, cover, slides[], narration, subtitles}
  validation               JSONB,                  -- resultado da validação automática
  sensitivity_flags        TEXT[] NOT NULL DEFAULT '{}',
  requires_human_approval  BOOLEAN NOT NULL DEFAULT true,
  approval_status          TEXT NOT NULL DEFAULT 'pendente'
                             CHECK (approval_status IN ('pendente','aprovado','reprovado','ajustes')),
  approved_by              TEXT,
  approved_at              TIMESTAMPTZ,
  approval_notes           TEXT,
  pre_authorized           BOOLEAN NOT NULL DEFAULT false, -- autorizado previamente para o modo automático
  ig_container_id          TEXT,
  ig_media_id              TEXT UNIQUE,
  ig_permalink             TEXT,
  published_at             TIMESTAMPTZ,
  publish_attempts         INT NOT NULL DEFAULT 0,
  metrics                  JSONB NOT NULL DEFAULT '{}',
  last_error               TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT content_status_valid CHECK (status IN (
    'pauta','planejado','roteirizado','visual_pronto','video_pronto','validado',
    'aguardando_aprovacao','aprovado','agendado','publicando','publicado',
    'monitorando','concluido','reprovado','bloqueado','erro','cancelado'))
);
CREATE INDEX IF NOT EXISTS content_items_status_idx ON content_items(status);
CREATE INDEX IF NOT EXISTS content_items_scheduled_idx ON content_items(scheduled_at);

-- Histórico de transições de status
CREATE TABLE IF NOT EXISTS content_status_history (
  id          BIGSERIAL PRIMARY KEY,
  content_id  UUID NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  actor       TEXT NOT NULL,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Fila de produção (recuperável, sem duplicidade)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jobs (
  id            BIGSERIAL PRIMARY KEY,
  type          TEXT NOT NULL,
  content_id    UUID REFERENCES content_items(id) ON DELETE CASCADE,
  payload       JSONB NOT NULL DEFAULT '{}',
  status        TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','running','done','failed','dead','blocked')),
  attempts      INT NOT NULL DEFAULT 0,
  max_attempts  INT NOT NULL DEFAULT 5,
  run_after     TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_by     TEXT,
  locked_at     TIMESTAMPTZ,
  dedupe_key    TEXT,
  result        JSONB,
  last_error    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Um mesmo passo não pode estar ativo duas vezes (ex.: publicar o mesmo conteúdo)
CREATE UNIQUE INDEX IF NOT EXISTS jobs_dedupe_active_idx
  ON jobs(dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','running','blocked');
CREATE INDEX IF NOT EXISTS jobs_ready_idx ON jobs(status, run_after);

-- ---------------------------------------------------------------------------
-- Mídia e direitos de uso
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS media_assets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id   UUID REFERENCES content_items(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,       -- broll, narration, music, cover, slide, final_video, subtitles
  provider     TEXT NOT NULL,       -- pexels, pixabay, elevenlabs, gravacao_titular, local_ffmpeg
  source_url   TEXT,
  license      TEXT NOT NULL,       -- licença/autorização registrada
  author       TEXT,
  path         TEXT NOT NULL,
  metadata     JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Tentativas de publicação (auditoria detalhada da Graph API)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS publish_attempts (
  id            BIGSERIAL PRIMARY KEY,
  content_id    UUID NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  step          TEXT NOT NULL,      -- container, upload, status, publish, verify
  ok            BOOLEAN NOT NULL,
  request       JSONB,
  response      JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Relacionamento e leads (Agente 7) — LGPD: consentimento explícito
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ig_username     TEXT,
  name            TEXT,
  whatsapp        TEXT,
  interest        TEXT,             -- imovel, veiculo, servicos, outro
  source_content  UUID REFERENCES content_items(id),
  consent_at      TIMESTAMPTZ,      -- sem consentimento, não há encaminhamento
  consent_text    TEXT,
  status          TEXT NOT NULL DEFAULT 'novo'
                    CHECK (status IN ('novo','consentido','encaminhado','em_atendimento','descartado')),
  crm_ref         TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS interactions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel          TEXT NOT NULL CHECK (channel IN ('comentario','dm')),
  external_id      TEXT NOT NULL UNIQUE,  -- id do comentário/mensagem na Meta
  ig_media_id      TEXT,
  content_id       UUID REFERENCES content_items(id),
  author_username  TEXT,
  text             TEXT NOT NULL,
  classification   TEXT CHECK (classification IN ('duvida','oportunidade','suporte','humano','spam','elogio','outro')),
  suggested_reply  TEXT,
  reply_status     TEXT NOT NULL DEFAULT 'pendente'
                     CHECK (reply_status IN ('pendente','aprovada','enviada','ignorada','humano')),
  lead_id          UUID REFERENCES leads(id),
  received_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw              JSONB
);

-- ---------------------------------------------------------------------------
-- Métricas reais (Agente 8) — somente dados vindos da API
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS metrics_snapshots (
  id            BIGSERIAL PRIMARY KEY,
  content_id    UUID REFERENCES content_items(id) ON DELETE CASCADE,
  ig_media_id   TEXT NOT NULL,
  collected_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  metrics       JSONB NOT NULL,     -- exatamente o que a API retornou, normalizado
  raw           JSONB
);
CREATE INDEX IF NOT EXISTS metrics_media_idx ON metrics_snapshots(ig_media_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS account_snapshots (
  id               BIGSERIAL PRIMARY KEY,
  collected_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  followers_count  INT,
  media_count      INT,
  raw              JSONB
);

CREATE TABLE IF NOT EXISTS reports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start  DATE NOT NULL UNIQUE,
  data        JSONB NOT NULL,
  markdown    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Custos de API e limites de gasto
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_usage (
  id          BIGSERIAL PRIMARY KEY,
  provider    TEXT NOT NULL,
  operation   TEXT NOT NULL,
  units       JSONB NOT NULL DEFAULT '{}',
  cost_usd    NUMERIC(12,6) NOT NULL DEFAULT 0,
  content_id  UUID REFERENCES content_items(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_usage_month_idx ON api_usage(created_at);

-- ---------------------------------------------------------------------------
-- Histórico de ações (auditoria)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   TEXT,
  details     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_log(created_at DESC);

-- ---------------------------------------------------------------------------
-- Valores padrão seguros
-- ---------------------------------------------------------------------------
INSERT INTO settings(key, value) VALUES
  ('mode', '"rascunho"'),
  ('kill_switch', '{"active": false, "reason": null}'),
  ('spend_limits', '{"monthly_usd": 40, "daily_usd": 5}'),
  ('automatic_rules', '{"allowed_formats": ["reel","carrossel","imagem"], "allowed_pillars": ["educativo","institucional","relacionamento"], "max_posts_per_day": 2, "require_pre_authorization": true}')
ON CONFLICT (key) DO NOTHING;
