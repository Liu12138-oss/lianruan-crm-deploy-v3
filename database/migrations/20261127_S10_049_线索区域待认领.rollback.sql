-- 回滚 S10.49：区域未分派线索恢复为无需认领。
BEGIN;

DROP INDEX IF EXISTS crm.idx_leads_region_unassigned;

UPDATE crm.leads
SET claim_status_code = 'not_required',
    updated_at = now()
WHERE partner_id IS NULL
  AND claim_status_code = 'unclaimed';

COMMIT;
