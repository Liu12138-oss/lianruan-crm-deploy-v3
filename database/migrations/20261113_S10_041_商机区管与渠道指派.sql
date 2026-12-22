BEGIN;

-- 区管销售是商机到订单的定向审批责任人；渠道账号、超管账号不能作为候选人。
ALTER TABLE crm.opportunities
  ADD COLUMN IF NOT EXISTS assigned_region_manager_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_partner_id uuid REFERENCES channel.partners(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_opportunities_region_manager
  ON crm.opportunities (region_id, assigned_region_manager_user_id);

CREATE INDEX IF NOT EXISTS idx_opportunities_primary_partner
  ON crm.opportunities (primary_partner_id);

-- 订单在创建时从商机复制区管销售，后续审批待办和消息接收人按此字段定向解析。
ALTER TABLE crm.orders
  ADD COLUMN IF NOT EXISTS assigned_region_manager_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_assigned_region_manager
  ON crm.orders (assigned_region_manager_user_id, status_code);

-- 审批主档保存当前节点责任人，存量审批保持为空并继续使用原有角色/区域解析。
ALTER TABLE ops.approvals
  ADD COLUMN IF NOT EXISTS assignee_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_approvals_assignee_status
  ON ops.approvals (assignee_user_id, status_code);

COMMIT;
