BEGIN;

-- 内部 CRM 用户目录缓存。只保存区管映射需要的非敏感字段，不保存手机号、密码、OTP 密钥或薪资信息。
CREATE TABLE IF NOT EXISTS integration.internal_crm_directory_users (
  internal_crm_user_id text PRIMARY KEY,
  display_name text NOT NULL,
  email text,
  department_id text,
  department_name text,
  status_code text,
  usable boolean NOT NULL DEFAULT true,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_internal_crm_directory_department
  ON integration.internal_crm_directory_users(department_id);

COMMENT ON TABLE integration.internal_crm_directory_users IS
  '从内部 CRM 读取的用户目录缓存，只保留映射所需的最少字段，不保存敏感信息。';

ALTER TABLE integration.internal_crm_sync_settings
  ADD COLUMN IF NOT EXISTS directory_sync_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS directory_last_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS directory_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS directory_sync_error text;

-- 升级后由任务进程自动执行一次用户目录同步，便于管理页直接显示内部 CRM 用户。
UPDATE integration.internal_crm_sync_settings
SET directory_sync_requested_at = COALESCE(directory_sync_requested_at, now())
WHERE id = 'default'
  AND directory_synced_at IS NULL;

COMMIT;
