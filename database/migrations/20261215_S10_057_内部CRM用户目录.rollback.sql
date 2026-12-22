BEGIN;

ALTER TABLE integration.internal_crm_sync_settings
  DROP COLUMN IF EXISTS directory_sync_error,
  DROP COLUMN IF EXISTS directory_synced_at,
  DROP COLUMN IF EXISTS directory_last_attempt_at,
  DROP COLUMN IF EXISTS directory_sync_requested_at;

DROP TABLE IF EXISTS integration.internal_crm_directory_users;

COMMIT;
