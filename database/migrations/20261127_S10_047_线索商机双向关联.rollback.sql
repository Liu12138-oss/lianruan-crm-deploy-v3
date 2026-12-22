-- S10.47 回退：仅移除商机来源线索字段和索引，不删除任何线索、商机或报备数据。

BEGIN;

DROP INDEX IF EXISTS crm.idx_opportunities_source_lead;
ALTER TABLE crm.opportunities DROP COLUMN IF EXISTS source_lead_id;

COMMIT;
