-- S10.47：建立线索与商机的稳定双向关联。
-- 线索转客户报备并同时报备商机后，报备审批通过时自动创建商机并写入来源线索。

BEGIN;

ALTER TABLE crm.opportunities
  ADD COLUMN IF NOT EXISTS source_lead_id uuid REFERENCES crm.leads(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_opportunities_source_lead
  ON crm.opportunities(source_lead_id, created_at DESC)
  WHERE source_lead_id IS NOT NULL;

-- 兼容上线前已由线索转报备、但商机尚未写入来源线索的历史数据。
-- 优先按线索 UUID 匹配，其次按线索编号匹配，避免把无效文本强转为 UUID。
UPDATE crm.opportunities opportunity
SET source_lead_id = matched_lead.id
FROM crm.registrations registration
JOIN LATERAL (
  SELECT lead.id
  FROM crm.leads lead
  WHERE lead.id::text = registration.extra_json->>'leadId'
     OR lead.lead_no = registration.extra_json->>'leadNo'
  ORDER BY CASE WHEN lead.id::text = registration.extra_json->>'leadId' THEN 0 ELSE 1 END,
           lead.created_at ASC
  LIMIT 1
) matched_lead ON true
WHERE opportunity.registration_id = registration.id
  AND opportunity.source_lead_id IS NULL;

COMMENT ON COLUMN crm.opportunities.source_lead_id
  IS '商机来源线索；由线索转客户报备并同时报备商机时写入，用于线索与商机双向追溯。';

COMMIT;
