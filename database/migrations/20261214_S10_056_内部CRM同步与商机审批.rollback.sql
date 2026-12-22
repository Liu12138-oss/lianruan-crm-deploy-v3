BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'crm'
      AND table_name = 'opportunities'
      AND column_name = 'approval_status_code'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM crm.opportunities
      WHERE approval_status_code <> 'approved'
    ) THEN
      RAISE EXCEPTION 'S10_056_ROLLBACK_BLOCKED: 存在非已通过状态的商机审批记录，禁止回退后丢失审批状态。';
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS integration.internal_crm_sync_settings;
DROP TABLE IF EXISTS integration.internal_crm_user_mappings;
DROP TABLE IF EXISTS integration.internal_crm_sync_attempts;
DROP TABLE IF EXISTS integration.internal_crm_sync_records;

DROP INDEX IF EXISTS crm.idx_opportunities_approval_status;
ALTER TABLE crm.opportunities
  DROP CONSTRAINT IF EXISTS ck_opportunities_approval_status,
  DROP COLUMN IF EXISTS approval_rejection_reason,
  DROP COLUMN IF EXISTS approval_approved_by_user_id,
  DROP COLUMN IF EXISTS approval_submitted_by_user_id,
  DROP COLUMN IF EXISTS approval_completed_at,
  DROP COLUMN IF EXISTS approval_submitted_at,
  DROP COLUMN IF EXISTS approval_id,
  DROP COLUMN IF EXISTS approval_status_code;

COMMIT;
