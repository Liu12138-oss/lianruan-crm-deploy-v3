-- 客户、商机、订单软删除与区管删除审批。
-- 仅增加归档字段和查询索引，不物理删除任何业务数据。

ALTER TABLE crm.customers
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES iam.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_approval_id uuid REFERENCES ops.approvals(id);

ALTER TABLE crm.registrations
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES iam.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_approval_id uuid REFERENCES ops.approvals(id);

ALTER TABLE crm.opportunities
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES iam.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_approval_id uuid REFERENCES ops.approvals(id);

ALTER TABLE crm.orders
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES iam.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_approval_id uuid REFERENCES ops.approvals(id);

COMMENT ON COLUMN crm.customers.deleted_at IS '客户归档时间；非空表示已软删除。';
COMMENT ON COLUMN crm.customers.deleted_by_user_id IS '执行客户归档的用户。';
COMMENT ON COLUMN crm.customers.delete_reason IS '客户删除原因。';
COMMENT ON COLUMN crm.customers.delete_approval_id IS '区管删除申请对应的审批编号；超管直接删除时为空。';
COMMENT ON COLUMN crm.registrations.deleted_at IS '客户报备归档时间；客户归档时同步写入。';
COMMENT ON COLUMN crm.opportunities.deleted_at IS '商机归档时间；非空表示已软删除。';
COMMENT ON COLUMN crm.orders.deleted_at IS '订单归档时间；非空表示已软删除。';

-- 归档客户不再占用客户名称，允许后续重新报备同名客户。
DROP INDEX IF EXISTS crm.ux_customers_normalized_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_normalized_active
  ON crm.customers(normalized_name)
  WHERE status_code <> 'merged' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_deleted_at ON crm.customers(deleted_at);
CREATE INDEX IF NOT EXISTS idx_registrations_deleted_at ON crm.registrations(deleted_at);
CREATE INDEX IF NOT EXISTS idx_opportunities_deleted_at ON crm.opportunities(deleted_at);
CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON crm.orders(deleted_at);
CREATE INDEX IF NOT EXISTS idx_approvals_business_deletion
  ON ops.approvals(status_code, created_at DESC)
  WHERE approval_type_code = 'business_deletion';
