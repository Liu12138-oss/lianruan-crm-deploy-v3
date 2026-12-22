-- S10.40：CRM 业务事件向第三方系统外发。
-- 本迁移只新增独立的 Webhook 事实域和发件箱查询索引，不改变 ops.outbox_events 既有状态语义。

BEGIN;

CREATE TABLE IF NOT EXISTS integration.webhook_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  effective_at timestamptz,
  state_changed_at timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 1 CHECK (row_version > 0),
  updated_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO integration.webhook_settings (id, enabled, effective_at, state_changed_at)
VALUES (1, false, NULL, now())
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS integration.webhook_event_settings (
  event_code text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  effective_at timestamptz,
  state_changed_at timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 1 CHECK (row_version > 0),
  updated_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO integration.webhook_event_settings (event_code, enabled, effective_at, state_changed_at)
VALUES
  ('crm.registration.approved', false, NULL, now()),
  ('crm.customer.created', false, NULL, now()),
  ('crm.customer.updated', false, NULL, now()),
  ('crm.opportunity.created', false, NULL, now()),
  ('crm.opportunity.updated', false, NULL, now()),
  ('crm.opportunity.stage.changed', false, NULL, now()),
  ('crm.opportunity.won', false, NULL, now()),
  ('crm.opportunity.lost', false, NULL, now()),
  ('crm.opportunity.followup.created', false, NULL, now()),
  ('crm.order.confirmed', false, NULL, now()),
  ('crm.order.status.changed', false, NULL, now())
ON CONFLICT (event_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS integration.webhook_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_name text NOT NULL,
  protocol text NOT NULL CHECK (protocol IN ('http', 'https')),
  ip text NOT NULL,
  port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
  path text NOT NULL CHECK (path LIKE '/%'),
  cipher_text text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  secret_version integer NOT NULL DEFAULT 1 CHECK (secret_version > 0),
  status_code text NOT NULL DEFAULT 'disabled'
    CHECK (status_code IN ('enabled', 'paused', 'disabled')),
  status_reason text,
  effective_at timestamptz,
  state_changed_at timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 1 CHECK (row_version > 0),
  failed_delivery_count integer NOT NULL DEFAULT 0 CHECK (failed_delivery_count >= 0),
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_http_status integer,
  last_error_summary text,
  created_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  updated_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_webhook_targets_endpoint
  ON integration.webhook_targets (protocol, ip, port, path);
CREATE INDEX IF NOT EXISTS idx_webhook_targets_status
  ON integration.webhook_targets (status_code, effective_at, created_at);

CREATE TABLE IF NOT EXISTS integration.webhook_activation_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_type text NOT NULL CHECK (scope_type IN ('global', 'event', 'target')),
  scope_key text NOT NULL DEFAULT '',
  enabled boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_webhook_activation_history_scope
  ON integration.webhook_activation_history (scope_type, scope_key, changed_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS integration.webhook_event_consumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_event_id uuid NOT NULL UNIQUE
    REFERENCES ops.outbox_events(id) ON DELETE RESTRICT,
  event_code text NOT NULL,
  event_version integer NOT NULL CHECK (event_version > 0),
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL,
  envelope_json jsonb,
  payload_sha256 char(64) NOT NULL,
  status_code text NOT NULL
    CHECK (status_code IN ('materialized', 'ignored', 'contract_error')),
  target_count integer NOT NULL DEFAULT 0 CHECK (target_count >= 0),
  error_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_webhook_event_consumptions_code_created
  ON integration.webhook_event_consumptions (event_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_event_consumptions_status_created
  ON integration.webhook_event_consumptions (status_code, created_at DESC);

CREATE TABLE IF NOT EXISTS integration.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_consumption_id uuid NOT NULL
    REFERENCES integration.webhook_event_consumptions(id) ON DELETE RESTRICT,
  target_id uuid NOT NULL
    REFERENCES integration.webhook_targets(id) ON DELETE RESTRICT,
  source_event_id uuid NOT NULL
    REFERENCES ops.outbox_events(id) ON DELETE RESTRICT,
  event_code text NOT NULL,
  status_code text NOT NULL DEFAULT 'pending'
    CHECK (status_code IN ('pending', 'retry_wait', 'processing', 'succeeded', 'failed', 'paused')),
  resume_status_code text CHECK (resume_status_code IN ('pending', 'retry_wait')),
  paused_reason text,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_request_id text,
  last_http_status integer,
  last_error_summary text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_consumption_id, target_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_claim
  ON integration.webhook_deliveries (status_code, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_target_status
  ON integration.webhook_deliveries (target_id, status_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_paused
  ON integration.webhook_deliveries (status_code, paused_reason, target_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event
  ON integration.webhook_deliveries (source_event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_created
  ON integration.webhook_deliveries (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS integration.webhook_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL
    REFERENCES integration.webhook_deliveries(id) ON DELETE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  request_id text NOT NULL UNIQUE,
  status_code text NOT NULL CHECK (status_code IN ('succeeded', 'retry_wait', 'failed')),
  http_status integer,
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  error_summary text,
  response_summary text,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (delivery_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_webhook_delivery_attempts_delivery
  ON integration.webhook_delivery_attempts (delivery_id, attempt_number DESC);

CREATE TABLE IF NOT EXISTS integration.webhook_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_id uuid NOT NULL
    REFERENCES integration.webhook_targets(id) ON DELETE RESTRICT,
  status_code text NOT NULL DEFAULT 'queued'
    CHECK (status_code IN ('queued', 'processing', 'succeeded', 'failed')),
  envelope_json jsonb NOT NULL,
  request_id text UNIQUE,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  locked_until timestamptz,
  last_http_status integer,
  result_summary text,
  created_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_webhook_tests_claim
  ON integration.webhook_tests (status_code, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_tests_target_created
  ON integration.webhook_tests (target_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_outbox_webhook_scan
  ON ops.outbox_events (event_type, created_at, id);

COMMENT ON TABLE integration.webhook_settings IS '业务事件外发全局单例设置，默认关闭。';
COMMENT ON TABLE integration.webhook_event_settings IS '首期 11 类业务事件的人工勾选状态和生效时间。';
COMMENT ON TABLE integration.webhook_targets IS '第三方 Webhook 目标；HMAC 密钥仅保存 AES-256-GCM 密文。';
COMMENT ON TABLE integration.webhook_activation_history IS '全局、事件类型和目标的启停历史，用于准确判断事件发生时的订阅状态。';
COMMENT ON TABLE integration.webhook_event_consumptions IS '发件箱事件在 Webhook 域的不可变消费事实。';
COMMENT ON TABLE integration.webhook_deliveries IS '事件与目标组合的独立投递事实。';
COMMENT ON TABLE integration.webhook_delivery_attempts IS '每次 HTTP 投递尝试的脱敏结果。';
COMMENT ON TABLE integration.webhook_tests IS '超级管理员发起的单次目标试发记录。';

COMMIT;
