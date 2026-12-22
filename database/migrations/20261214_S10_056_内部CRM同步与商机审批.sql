BEGIN;

-- 商机区管审批状态。存量商机默认视为已通过，避免影响历史报价、订单和既有列表。
ALTER TABLE crm.opportunities
  ADD COLUMN IF NOT EXISTS approval_status_code text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_id uuid REFERENCES ops.approvals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_submitted_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_approved_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approval_rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ck_opportunities_approval_status'
      AND conrelid = 'crm.opportunities'::regclass
  ) THEN
    ALTER TABLE crm.opportunities
      ADD CONSTRAINT ck_opportunities_approval_status
      CHECK (approval_status_code IN ('pending', 'approved', 'rejected', 'cancelled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_opportunities_approval_status
  ON crm.opportunities(approval_status_code, created_at DESC);

-- 内部 CRM 同步事实：每个 V3 业务对象最多一条同步记录。
CREATE TABLE IF NOT EXISTS integration.internal_crm_sync_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('customer', 'opportunity')),
  source_id uuid NOT NULL,
  source_no text,
  source_name text,
  parent_source_id uuid,
  region_manager_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  internal_crm_user_id text,
  status_code text NOT NULL DEFAULT 'pending'
    CHECK (status_code IN ('pending', 'processing', 'succeeded', 'failed', 'manual')),
  external_id text,
  external_no text,
  external_state text,
  external_state_checked_at timestamptz,
  request_snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  defaults_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempt_at timestamptz,
  succeeded_at timestamptz,
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_internal_crm_sync_claim
  ON integration.internal_crm_sync_records(status_code, next_retry_at, created_at);
CREATE INDEX IF NOT EXISTS idx_internal_crm_sync_external
  ON integration.internal_crm_sync_records(entity_type, external_id);
CREATE INDEX IF NOT EXISTS idx_internal_crm_sync_source
  ON integration.internal_crm_sync_records(entity_type, source_id);

COMMENT ON TABLE integration.internal_crm_sync_records IS
  'V3 向内部联软 CRM 同步最终客户和商机的唯一事实表；每个业务对象最多一条记录。';
COMMENT ON COLUMN integration.internal_crm_sync_records.external_state IS
  '内部 CRM 侧处理状态，例如客户 applying/approved/rejected、商机 created。';
COMMENT ON COLUMN integration.internal_crm_sync_records.defaults_json IS
  '本次同步使用的缺失字段默认值清单，供页面和审计追溯。';

CREATE TABLE IF NOT EXISTS integration.internal_crm_sync_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sync_record_id uuid NOT NULL REFERENCES integration.internal_crm_sync_records(id) ON DELETE CASCADE,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  request_id text NOT NULL,
  status_code text NOT NULL CHECK (status_code IN ('succeeded', 'failed', 'manual')),
  http_status integer,
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  error_summary text,
  response_summary text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (sync_record_id, attempt_no)
);

CREATE INDEX IF NOT EXISTS idx_internal_crm_attempt_record
  ON integration.internal_crm_sync_attempts(sync_record_id, attempt_no DESC);

-- 区管到内部 CRM 用户的显式映射。内部部门编号用于提交客户和商机时的所属部门。
CREATE TABLE IF NOT EXISTS integration.internal_crm_user_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES iam.users(id) ON DELETE CASCADE,
  internal_crm_user_id text NOT NULL,
  internal_crm_username text,
  internal_crm_department_id text,
  status_code text NOT NULL DEFAULT 'active' CHECK (status_code IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (internal_crm_user_id)
);

CREATE INDEX IF NOT EXISTS idx_internal_crm_user_mapping_status
  ON integration.internal_crm_user_mappings(status_code, user_id);

COMMENT ON TABLE integration.internal_crm_user_mappings IS
  'V3 区管到内部联软 CRM 用户的显式映射；同步任务只用这里配置的内部用户编号，不按姓名猜。';

-- 同步任务运行状态。超级管理员可在管理端受控暂停或恢复任务领取。
CREATE TABLE IF NOT EXISTS integration.internal_crm_sync_settings (
  id text PRIMARY KEY CHECK (id = 'default'),
  paused boolean NOT NULL DEFAULT false,
  pause_reason text,
  updated_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO integration.internal_crm_sync_settings (id, paused, pause_reason)
VALUES ('default', false, NULL)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE integration.internal_crm_sync_settings IS
  '内部 CRM 同步任务运行开关；暂停后任务进程不再领取新记录。';

COMMIT;
