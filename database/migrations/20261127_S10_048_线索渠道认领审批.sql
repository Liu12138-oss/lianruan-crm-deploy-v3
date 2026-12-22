-- S10.48：线索分派渠道后的个人认领审批。
-- 内部管理员可将线索分派给渠道；渠道员工必须申请转为本人线索，由所属区管审批通过后才能跟进和转客户报备。

BEGIN;

ALTER TABLE crm.leads
  ADD COLUMN IF NOT EXISTS claim_status_code text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS claim_requested_by_user_id uuid REFERENCES iam.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claim_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS claim_approval_id uuid REFERENCES ops.approvals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS claim_reject_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'crm_leads_claim_status_check'
      AND conrelid = 'crm.leads'::regclass
  ) THEN
    ALTER TABLE crm.leads
      ADD CONSTRAINT crm_leads_claim_status_check
      CHECK (claim_status_code IN ('not_required', 'unclaimed', 'pending', 'approved', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_leads_claim_status
  ON crm.leads(claim_status_code, partner_id, updated_at DESC);

-- 分派到渠道但尚无负责人的线索进入待认领；已有渠道负责人的历史线索视为已认领。
UPDATE crm.leads
SET claim_status_code = CASE
      WHEN partner_id IS NOT NULL AND owner_user_id IS NOT NULL THEN 'approved'
      WHEN partner_id IS NOT NULL THEN 'unclaimed'
      ELSE 'not_required'
    END,
    claimed_at = CASE
      WHEN partner_id IS NOT NULL AND owner_user_id IS NOT NULL THEN COALESCE(claimed_at, updated_at, now())
      ELSE claimed_at
    END
WHERE claim_status_code IS NULL
   OR claim_status_code = 'not_required';

-- 同一条线索只能存在一条待审批认领，防止渠道重复点击或并发提交产生多份待办。
CREATE UNIQUE INDEX IF NOT EXISTS uq_approvals_lead_claim_pending
  ON ops.approvals(target_id)
  WHERE approval_type_code = 'lead_claim' AND status_code = 'pending';

COMMENT ON COLUMN crm.leads.claim_status_code IS '线索认领状态：not_required 无需认领、unclaimed 待渠道认领、pending 待区管审批、approved 已认领、rejected 认领已驳回。';
COMMENT ON COLUMN crm.leads.claim_requested_by_user_id IS '最近一次认领申请的渠道员工。';
COMMENT ON COLUMN crm.leads.claim_approval_id IS '最近一次线索认领审批记录。';
COMMENT ON COLUMN crm.leads.claim_reject_reason IS '最近一次认领驳回原因，渠道员工可见。';

-- 线索认领待办只发给线索所属区域的区管，避免全国区管收到无关待办。
INSERT INTO message.reminder_templates (
  template_code, template_name, reminder_type, event_code,
  category_code, priority_code, default_recipient_rule_json, default_channel_codes,
  default_advance_days, default_dispatch_time, default_workday_only, default_digest_window_minutes,
  variable_defs, title_template, body_template, is_system, status_code, description
)
VALUES (
  'm1_lead_claim_pending', '线索认领待审批', 'event', 'crm.lead.claim.pending',
  'todo', 'strong',
  '{"type":"lead_claim_pending_approver","scope":{"type":"lead_claim_pending_approver"}}'::jsonb,
  '["in_app"]'::jsonb,
  ARRAY[30,7,1], '09:00:00', true, 0,
  '[{"name":"lead_name","label":"线索名称"},{"name":"customer_name","label":"客户名称"},{"name":"partner_name","label":"所属渠道"},{"name":"submitter_name","label":"申请人"},{"name":"business_no","label":"线索编号"}]'::jsonb,
  '线索认领待审批',
  '渠道员工申请认领线索。线索名称：{{lead_name}}；客户名称：{{customer_name}}；所属渠道：{{partner_name}}；申请人：{{submitter_name}}；线索编号：{{business_no}}。请及时处理。',
  true, 'active', '渠道员工申请将线索转为本人负责时，提醒线索所属区域区管处理。'
)
ON CONFLICT (template_code) DO UPDATE SET
  template_name = EXCLUDED.template_name,
  default_recipient_rule_json = EXCLUDED.default_recipient_rule_json,
  variable_defs = EXCLUDED.variable_defs,
  title_template = EXCLUDED.title_template,
  body_template = EXCLUDED.body_template,
  status_code = 'active',
  updated_at = now();

INSERT INTO message.templates (
  template_code, version, channel_code, event_code, category_code, priority_code,
  title_template, body_template, status_code, effective_at, variables_json
)
VALUES (
  'm1_lead_claim_pending_in_app', 1, 'in_app', 'crm.lead.claim.pending', 'todo', 'strong',
  '线索认领待审批',
  '渠道员工申请认领线索。线索名称：{{lead_name}}；客户名称：{{customer_name}}；所属渠道：{{partner_name}}；申请人：{{submitter_name}}；线索编号：{{business_no}}。请及时处理。',
  'published', now(),
  '[{"name":"lead_name","label":"线索名称"},{"name":"customer_name","label":"客户名称"},{"name":"partner_name","label":"所属渠道"},{"name":"submitter_name","label":"申请人"},{"name":"business_no","label":"线索编号"}]'
)
ON CONFLICT (template_code, version) DO UPDATE SET
  title_template = EXCLUDED.title_template,
  body_template = EXCLUDED.body_template,
  status_code = 'published',
  effective_at = now(),
  expired_at = NULL,
  variables_json = EXCLUDED.variables_json,
  updated_at = now();

INSERT INTO message.event_subscriptions (
  subscription_code, event_code, event_version, template_code, recipient_rule_json,
  channel_codes, status_code, rule_name, rule_protection_code, rule_version,
  effective_at, created_at, updated_at
)
VALUES (
  'm1_lead_claim_pending', 'crm.lead.claim.pending', 1, 'm1_lead_claim_pending',
  '{"type":"lead_claim_pending_approver","scope":{"type":"lead_claim_pending_approver"}}'::jsonb,
  '["in_app"]'::jsonb, 'active', '线索认领待审批', 'configurable', 1, now(), now(), now()
)
ON CONFLICT (subscription_code) DO UPDATE SET
  template_code = EXCLUDED.template_code,
  recipient_rule_json = EXCLUDED.recipient_rule_json,
  channel_codes = EXCLUDED.channel_codes,
  status_code = 'active',
  rule_name = EXCLUDED.rule_name,
  rule_protection_code = EXCLUDED.rule_protection_code,
  rule_version = message.event_subscriptions.rule_version + 1,
  rule_updated_at = now(),
  updated_at = now();

-- 认领审批结果回报申请人，渠道员工无需反复刷新线索详情确认结果。
INSERT INTO message.reminder_templates (
  template_code, template_name, reminder_type, event_code,
  category_code, priority_code, default_recipient_rule_json, default_channel_codes,
  default_advance_days, default_dispatch_time, default_workday_only, default_digest_window_minutes,
  variable_defs, title_template, body_template, is_system, status_code, description
)
VALUES (
  'm1_lead_claim_result', '线索认领审批结果', 'event', 'crm.lead.claim.processed',
  'business', 'strong',
  '{"type":"lead_claim_applicant","scope":{"type":"lead_claim_applicant"}}'::jsonb,
  '["in_app"]'::jsonb,
  ARRAY[30,7,1], '09:00:00', true, 0,
  '[{"name":"lead_name","label":"线索名称"},{"name":"customer_name","label":"客户名称"},{"name":"business_no","label":"线索编号"},{"name":"claim_result","label":"审批结果"},{"name":"claim_reason","label":"审批意见"}]'::jsonb,
  '线索认领审批结果',
  '线索认领审批已处理。线索名称：{{lead_name}}；客户名称：{{customer_name}}；线索编号：{{business_no}}；审批结果：{{claim_result}}；审批意见：{{claim_reason}}。',
  true, 'active', '线索认领审批通过或驳回后提醒申请认领的渠道员工。'
)
ON CONFLICT (template_code) DO UPDATE SET
  template_name = EXCLUDED.template_name,
  default_recipient_rule_json = EXCLUDED.default_recipient_rule_json,
  variable_defs = EXCLUDED.variable_defs,
  title_template = EXCLUDED.title_template,
  body_template = EXCLUDED.body_template,
  status_code = 'active',
  updated_at = now();

INSERT INTO message.templates (
  template_code, version, channel_code, event_code, category_code, priority_code,
  title_template, body_template, status_code, effective_at, variables_json
)
VALUES (
  'm1_lead_claim_processed_in_app', 1, 'in_app', 'crm.lead.claim.processed', 'business', 'strong',
  '线索认领审批结果',
  '线索认领审批已处理。线索名称：{{lead_name}}；客户名称：{{customer_name}}；线索编号：{{business_no}}；审批结果：{{claim_result}}；审批意见：{{claim_reason}}。',
  'published', now(),
  '[{"name":"lead_name","label":"线索名称"},{"name":"customer_name","label":"客户名称"},{"name":"business_no","label":"线索编号"},{"name":"claim_result","label":"审批结果"},{"name":"claim_reason","label":"审批意见"}]'
)
ON CONFLICT (template_code, version) DO UPDATE SET
  title_template = EXCLUDED.title_template,
  body_template = EXCLUDED.body_template,
  status_code = 'published',
  effective_at = now(),
  expired_at = NULL,
  variables_json = EXCLUDED.variables_json,
  updated_at = now();

INSERT INTO message.event_subscriptions (
  subscription_code, event_code, event_version, template_code, recipient_rule_json,
  channel_codes, status_code, rule_name, rule_protection_code, rule_version,
  effective_at, created_at, updated_at
)
VALUES (
  'm1_lead_claim_processed', 'crm.lead.claim.processed', 1, 'm1_lead_claim_result',
  '{"type":"lead_claim_applicant","scope":{"type":"lead_claim_applicant"}}'::jsonb,
  '["in_app"]'::jsonb, 'active', '线索认领审批结果', 'configurable', 1, now(), now(), now()
)
ON CONFLICT (subscription_code) DO UPDATE SET
  template_code = EXCLUDED.template_code,
  recipient_rule_json = EXCLUDED.recipient_rule_json,
  channel_codes = EXCLUDED.channel_codes,
  status_code = 'active',
  rule_name = EXCLUDED.rule_name,
  rule_protection_code = EXCLUDED.rule_protection_code,
  rule_version = message.event_subscriptions.rule_version + 1,
  rule_updated_at = now(),
  updated_at = now();

COMMIT;
