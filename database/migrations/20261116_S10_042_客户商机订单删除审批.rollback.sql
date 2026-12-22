-- 回滚客户、商机、订单软删除字段与索引。
-- 已归档记录不会因回滚被物理删除。

DROP INDEX IF EXISTS ops.idx_approvals_business_deletion;
DROP INDEX IF EXISTS crm.idx_orders_deleted_at;
DROP INDEX IF EXISTS crm.idx_opportunities_deleted_at;
DROP INDEX IF EXISTS crm.idx_registrations_deleted_at;
DROP INDEX IF EXISTS crm.idx_customers_deleted_at;

DROP INDEX IF EXISTS crm.ux_customers_normalized_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_normalized_active
  ON crm.customers(normalized_name)
  WHERE status_code <> 'merged';

ALTER TABLE crm.orders
  DROP COLUMN IF EXISTS delete_approval_id,
  DROP COLUMN IF EXISTS delete_reason,
  DROP COLUMN IF EXISTS deleted_by_user_id,
  DROP COLUMN IF EXISTS deleted_at;

ALTER TABLE crm.opportunities
  DROP COLUMN IF EXISTS delete_approval_id,
  DROP COLUMN IF EXISTS delete_reason,
  DROP COLUMN IF EXISTS deleted_by_user_id,
  DROP COLUMN IF EXISTS deleted_at;

ALTER TABLE crm.registrations
  DROP COLUMN IF EXISTS delete_approval_id,
  DROP COLUMN IF EXISTS delete_reason,
  DROP COLUMN IF EXISTS deleted_by_user_id,
  DROP COLUMN IF EXISTS deleted_at;

ALTER TABLE crm.customers
  DROP COLUMN IF EXISTS delete_approval_id,
  DROP COLUMN IF EXISTS delete_reason,
  DROP COLUMN IF EXISTS deleted_by_user_id,
  DROP COLUMN IF EXISTS deleted_at;
