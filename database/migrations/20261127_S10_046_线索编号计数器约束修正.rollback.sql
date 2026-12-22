-- S10.46 回退：恢复不包含 lead 的计数器文档类型约束。
-- 执行前必须确认已无线索计数器数据，否则 ADD CONSTRAINT 会失败。

BEGIN;

DELETE FROM crm.business_number_counters WHERE document_type = 'lead';

ALTER TABLE crm.business_number_counters
  DROP CONSTRAINT IF EXISTS business_number_counters_document_type_check;

ALTER TABLE crm.business_number_counters
  ADD CONSTRAINT business_number_counters_document_type_check
  CHECK (document_type IN ('registration', 'quote', 'order', 'opportunity'));

COMMIT;
