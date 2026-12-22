BEGIN;

DROP INDEX IF EXISTS ops.idx_approvals_assignee_status;
ALTER TABLE ops.approvals DROP COLUMN IF EXISTS assignee_user_id;

DROP INDEX IF EXISTS crm.idx_orders_assigned_region_manager;
ALTER TABLE crm.orders DROP COLUMN IF EXISTS assigned_region_manager_user_id;

DROP INDEX IF EXISTS crm.idx_opportunities_primary_partner;
DROP INDEX IF EXISTS crm.idx_opportunities_region_manager;
ALTER TABLE crm.opportunities DROP COLUMN IF EXISTS primary_partner_id;
ALTER TABLE crm.opportunities DROP COLUMN IF EXISTS assigned_region_manager_user_id;

COMMIT;
