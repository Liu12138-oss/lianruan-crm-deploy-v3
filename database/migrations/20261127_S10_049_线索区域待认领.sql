-- S10.49：区域未分派线索纳入渠道认领池。
-- 区管/超管在区域内新建线索但尚未指定渠道时，本区域渠道可见并申请认领，仍由所属区管审批。

BEGIN;

UPDATE crm.leads
SET claim_status_code = 'unclaimed',
    updated_at = now()
WHERE partner_id IS NULL
  AND owner_user_id IS NULL
  AND claim_status_code = 'not_required'
  AND status_code IN ('pending_followup', 'following');

CREATE INDEX IF NOT EXISTS idx_leads_region_unassigned
  ON crm.leads(region_id, created_at DESC)
  WHERE partner_id IS NULL;

COMMIT;
