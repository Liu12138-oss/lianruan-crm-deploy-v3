-- 回滚 S10.51：仅移除本次新增的约束、索引和字段，不删除任何线索业务数据。

BEGIN;

DROP INDEX IF EXISTS crm.idx_leads_province_city_district;
DROP INDEX IF EXISTS crm.idx_leads_partner_dispatch;
DROP INDEX IF EXISTS crm.idx_leads_industry;
DROP INDEX IF EXISTS crm.idx_leads_value_region;
DROP INDEX IF EXISTS crm.idx_leads_status_updated;

ALTER TABLE crm.leads DROP CONSTRAINT IF EXISTS leads_security_demand_amount_check;
ALTER TABLE crm.leads DROP CONSTRAINT IF EXISTS leads_value_level_check;

ALTER TABLE crm.leads
  DROP COLUMN IF EXISTS value_level,
  DROP COLUMN IF EXISTS tender_info_json,
  DROP COLUMN IF EXISTS key_signals_json,
  DROP COLUMN IF EXISTS security_demand_amount,
  DROP COLUMN IF EXISTS pricing_strategy,
  DROP COLUMN IF EXISTS district,
  DROP COLUMN IF EXISTS city,
  DROP COLUMN IF EXISTS province,
  DROP COLUMN IF EXISTS customer_qualification,
  DROP COLUMN IF EXISTS enterprise_scale,
  DROP COLUMN IF EXISTS industry;

COMMIT;
