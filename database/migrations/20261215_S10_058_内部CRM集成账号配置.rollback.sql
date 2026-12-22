BEGIN;

ALTER TABLE integration.internal_crm_sync_settings
  DROP COLUMN IF EXISTS credential_configured_by_user_id,
  DROP COLUMN IF EXISTS credential_configured_at,
  DROP COLUMN IF EXISTS credential_version,
  DROP COLUMN IF EXISTS internal_crm_password_auth_tag,
  DROP COLUMN IF EXISTS internal_crm_password_nonce,
  DROP COLUMN IF EXISTS internal_crm_password_cipher_text,
  DROP COLUMN IF EXISTS internal_crm_username;

COMMIT;
