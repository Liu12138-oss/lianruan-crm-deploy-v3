BEGIN;

-- 内部 CRM 集成账号配置。密码只保存 AES-256-GCM 密文，页面和环境变量均不保存明文。
ALTER TABLE integration.internal_crm_sync_settings
  ADD COLUMN IF NOT EXISTS internal_crm_username text,
  ADD COLUMN IF NOT EXISTS internal_crm_password_cipher_text text,
  ADD COLUMN IF NOT EXISTS internal_crm_password_nonce text,
  ADD COLUMN IF NOT EXISTS internal_crm_password_auth_tag text,
  ADD COLUMN IF NOT EXISTS credential_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credential_configured_at timestamptz,
  ADD COLUMN IF NOT EXISTS credential_configured_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN integration.internal_crm_sync_settings.internal_crm_username IS
  '超级管理员在页面维护的内部 CRM 集成账号用户名；未配置时回退环境变量。';
COMMENT ON COLUMN integration.internal_crm_sync_settings.internal_crm_password_cipher_text IS
  '内部 CRM 集成账号密码的 AES-256-GCM 密文，禁止保存明文。';
COMMENT ON COLUMN integration.internal_crm_sync_settings.credential_version IS
  '集成账号配置版本号；每次页面保存递增，任务进程据此热加载新凭据。';

COMMIT;
