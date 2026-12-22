-- S10.46 修正：业务编号计数器原约束只放行报备、报价、订单和商机，
-- 导致线索编号函数写入 lead 时触发 business_number_counters_document_type_check。
-- 本迁移仅扩展文档类型白名单，不改变任何既有编号规则或数据。

BEGIN;

ALTER TABLE crm.business_number_counters
  DROP CONSTRAINT IF EXISTS business_number_counters_document_type_check;

ALTER TABLE crm.business_number_counters
  ADD CONSTRAINT business_number_counters_document_type_check
  CHECK (document_type IN ('registration', 'quote', 'order', 'opportunity', 'lead'));

COMMENT ON CONSTRAINT business_number_counters_document_type_check ON crm.business_number_counters
  IS '业务编号计数器支持的文档类型：报备、报价、订单、商机、线索。';

COMMIT;
