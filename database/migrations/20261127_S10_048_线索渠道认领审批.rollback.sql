-- 回滚 S10.48：撤销线索认领字段、索引、审批提醒与订阅。已存在的业务线索和审批记录不删除。
BEGIN;

DELETE FROM message.event_subscriptions
WHERE subscription_code IN ('m1_lead_claim_pending', 'm1_lead_claim_processed');

DELETE FROM message.templates
WHERE template_code IN ('m1_lead_claim_pending_in_app', 'm1_lead_claim_processed_in_app');

DELETE FROM message.reminder_templates
WHERE template_code IN ('m1_lead_claim_pending', 'm1_lead_claim_result');

DROP INDEX IF EXISTS uq_approvals_lead_claim_pending;
DROP INDEX IF EXISTS idx_leads_claim_status;

ALTER TABLE crm.leads DROP CONSTRAINT IF EXISTS crm_leads_claim_status_check;
ALTER TABLE crm.leads
  DROP COLUMN IF EXISTS claim_reject_reason,
  DROP COLUMN IF EXISTS claimed_at,
  DROP COLUMN IF EXISTS claim_approval_id,
  DROP COLUMN IF EXISTS claim_requested_at,
  DROP COLUMN IF EXISTS claim_requested_by_user_id,
  DROP COLUMN IF EXISTS claim_status_code;

COMMIT;
