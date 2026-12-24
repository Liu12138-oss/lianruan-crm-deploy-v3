-- 回滚 S10.60：删除渠道商合作状态与期限字段、约束和索引。
-- 不修改既有审批、删除和业务数据。

BEGIN;

DROP INDEX IF EXISTS channel.idx_partners_cooperation_end_date;
DROP INDEX IF EXISTS channel.idx_partners_cooperation_status;

ALTER TABLE channel.partners
  DROP CONSTRAINT IF EXISTS partners_cooperation_date_range_check;

ALTER TABLE channel.partners
  DROP CONSTRAINT IF EXISTS partners_cooperation_status_code_check;

ALTER TABLE channel.partners
  DROP COLUMN IF EXISTS cooperation_end_date,
  DROP COLUMN IF EXISTS cooperation_start_date,
  DROP COLUMN IF EXISTS cooperation_status_code;

COMMIT;
