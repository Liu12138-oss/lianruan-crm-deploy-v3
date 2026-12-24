-- S10.60 渠道商合作状态与期限
-- 新增独立合作状态和当前合作级别起止日期；不修改既有审批、删除和业务数据。

BEGIN;

ALTER TABLE channel.partners
  ADD COLUMN IF NOT EXISTS cooperation_status_code text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS cooperation_start_date date,
  ADD COLUMN IF NOT EXISTS cooperation_end_date date;

ALTER TABLE channel.partners
  DROP CONSTRAINT IF EXISTS partners_cooperation_status_code_check;

ALTER TABLE channel.partners
  ADD CONSTRAINT partners_cooperation_status_code_check
  CHECK (cooperation_status_code IN ('active', 'deprecated'));

ALTER TABLE channel.partners
  DROP CONSTRAINT IF EXISTS partners_cooperation_date_range_check;

ALTER TABLE channel.partners
  ADD CONSTRAINT partners_cooperation_date_range_check
  CHECK (
    (cooperation_start_date IS NULL AND cooperation_end_date IS NULL)
    OR (
      cooperation_start_date IS NOT NULL
      AND cooperation_end_date IS NOT NULL
      AND cooperation_start_date <= cooperation_end_date
    )
  );

CREATE INDEX IF NOT EXISTS idx_partners_cooperation_status
  ON channel.partners (cooperation_status_code)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_partners_cooperation_end_date
  ON channel.partners (cooperation_end_date)
  WHERE deleted_at IS NULL;

COMMIT;
