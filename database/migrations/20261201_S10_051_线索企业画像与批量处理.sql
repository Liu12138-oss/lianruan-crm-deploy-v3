-- S10.51：线索宽表与企业画像字段，支撑六项区域指标、批量派发和批量导入。
-- 所有字段可空并带默认值，不改动既有线索、报备、商机和订单数据。

BEGIN;

ALTER TABLE crm.leads
  ADD COLUMN IF NOT EXISTS industry text,
  ADD COLUMN IF NOT EXISTS enterprise_scale text,
  ADD COLUMN IF NOT EXISTS customer_qualification text,
  ADD COLUMN IF NOT EXISTS province text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS pricing_strategy text,
  ADD COLUMN IF NOT EXISTS security_demand_amount numeric(14, 2),
  ADD COLUMN IF NOT EXISTS key_signals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS tender_info_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS value_level text NOT NULL DEFAULT 'unrated';

ALTER TABLE crm.leads
  DROP CONSTRAINT IF EXISTS leads_value_level_check;

ALTER TABLE crm.leads
  ADD CONSTRAINT leads_value_level_check
  CHECK (value_level IN ('unrated', 'high', 'medium', 'low'));

ALTER TABLE crm.leads
  DROP CONSTRAINT IF EXISTS leads_security_demand_amount_check;

ALTER TABLE crm.leads
  ADD CONSTRAINT leads_security_demand_amount_check
  CHECK (security_demand_amount IS NULL OR security_demand_amount >= 0);

-- 列表默认按更新时间倒序，指标按区域聚合；补齐常用组合索引，避免切换页面反复全表扫描。
CREATE INDEX IF NOT EXISTS idx_leads_status_updated
  ON crm.leads(status_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_value_region
  ON crm.leads(value_level, region_id);
CREATE INDEX IF NOT EXISTS idx_leads_industry
  ON crm.leads(industry);
CREATE INDEX IF NOT EXISTS idx_leads_partner_dispatch
  ON crm.leads(partner_id, claim_status_code, region_id);
CREATE INDEX IF NOT EXISTS idx_leads_province_city_district
  ON crm.leads(province, city, district);

COMMENT ON COLUMN crm.leads.industry IS '线索企业所属行业，用于列表筛选和客户报备带入。';
COMMENT ON COLUMN crm.leads.enterprise_scale IS '线索企业规模区间，用于列表展示和客户报备带入。';
COMMENT ON COLUMN crm.leads.customer_qualification IS '客户资质，例如上市、国企央企、民营等。';
COMMENT ON COLUMN crm.leads.province IS '企业所在省，展示和筛选字段；业务归属仍以 region_id 为准。';
COMMENT ON COLUMN crm.leads.city IS '企业所在市，展示和筛选字段。';
COMMENT ON COLUMN crm.leads.district IS '企业所在区县，展示和筛选字段。';
COMMENT ON COLUMN crm.leads.pricing_strategy IS '定价策略标签，用于线索研判展示。';
COMMENT ON COLUMN crm.leads.security_demand_amount IS '安全需求预估金额，单位万元。';
COMMENT ON COLUMN crm.leads.key_signals_json IS '关键信号数组，元素包含类型、内容、级别。';
COMMENT ON COLUMN crm.leads.tender_info_json IS '招标信息，包含状态、标题、编号、链接。';
COMMENT ON COLUMN crm.leads.value_level IS '价值等级：unrated 待定、high 高价值、medium 中价值、low 低价值。';

COMMIT;
