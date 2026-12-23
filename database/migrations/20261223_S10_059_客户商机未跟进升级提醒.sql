-- ============================================================
-- S10.59 客户与商机长期未跟进升级提醒
-- 仅新增定时提醒类型、系统模板和规则，不修改客户、商机与既有提醒数据。
-- ============================================================

BEGIN;

ALTER TABLE message.reminder_rules
  DROP CONSTRAINT IF EXISTS reminder_rules_reminder_type_check;

ALTER TABLE message.reminder_rules
  ADD CONSTRAINT reminder_rules_reminder_type_check
  CHECK (reminder_type IN ('expiry', 'inactivity', 'event'));

ALTER TABLE message.reminder_templates
  DROP CONSTRAINT IF EXISTS reminder_templates_reminder_type_check;

ALTER TABLE message.reminder_templates
  ADD CONSTRAINT reminder_templates_reminder_type_check
  CHECK (reminder_type IN ('expiry', 'inactivity', 'event'));

INSERT INTO message.reminder_templates (
  template_code, template_name, reminder_type, reminder_code, aggregate_type,
  data_source_code, event_code, category_code, priority_code,
  default_recipient_rule_json, default_channel_codes,
  default_advance_days, default_dispatch_time, default_workday_only,
  default_digest_window_minutes, variable_defs, title_template, body_template,
  is_system, status_code, description
) VALUES
(
  'm3_registration_inactivity',
  '客户长期未跟进',
  'inactivity',
  'crm.registration.inactivity',
  'registration',
  'registration_inactivity',
  NULL,
  'business',
  'strong',
  '{"type":"inactivity_escalation"}'::jsonb,
  '["in_app","wecom_app","email"]'::jsonb,
  ARRAY[7,14,30],
  '09:00:00',
  true,
  0,
  '[{"name":"customer_name","label":"客户名称"},{"name":"partner_name","label":"渠道商名称"},{"name":"submitter_name","label":"提报人"},{"name":"business_no","label":"报备编号"},{"name":"last_progress_date","label":"最近进展日"},{"name":"inactive_days","label":"未跟进天数"},{"name":"threshold_days","label":"当前提醒阈值"}]'::jsonb,
  '客户【{{customer_name}}】已 {{inactive_days}} 天未跟进',
  '客户【{{customer_name}}】（报备编号 {{business_no}}）最近一次有效进展为 {{last_progress_date}}，已连续 {{inactive_days}} 天未跟进，当前提醒级别为 {{threshold_days}} 天。渠道商【{{partner_name}}】、提报人【{{submitter_name}}】，请及时安排跟进。',
  true,
  'active',
  '按客户最近有效进展逐级提醒负责人、同渠道管理员和所属经营区域区管。'
),
(
  'm3_opportunity_inactivity',
  '商机长期未跟进',
  'inactivity',
  'crm.opportunity.inactivity',
  'opportunity',
  'opportunity_inactivity',
  NULL,
  'business',
  'strong',
  '{"type":"inactivity_escalation"}'::jsonb,
  '["in_app","wecom_app","email"]'::jsonb,
  ARRAY[7,14,30],
  '09:00:00',
  true,
  0,
  '[{"name":"customer_name","label":"客户名称"},{"name":"partner_name","label":"渠道商名称"},{"name":"submitter_name","label":"提报人"},{"name":"business_no","label":"商机编号"},{"name":"last_progress_date","label":"最近进展日"},{"name":"inactive_days","label":"未跟进天数"},{"name":"threshold_days","label":"当前提醒阈值"},{"name":"expected_amount","label":"预计金额"}]'::jsonb,
  '商机【{{customer_name}}】已 {{inactive_days}} 天未跟进',
  '商机【{{customer_name}}】（编号 {{business_no}}）最近一次有效进展为 {{last_progress_date}}，已连续 {{inactive_days}} 天未跟进，当前提醒级别为 {{threshold_days}} 天，预计金额 {{expected_amount}}。渠道商【{{partner_name}}】、提报人【{{submitter_name}}】，请及时更新进展。',
  true,
  'active',
  '按商机最近有效进展逐级提醒负责人、同渠道管理员和所属经营区域区管。'
)
ON CONFLICT (template_code) DO NOTHING;

INSERT INTO message.reminder_rules (
  rule_code, reminder_code, aggregate_type, rule_name, template_code,
  data_source_code, reminder_type, advance_days, dispatch_time, workday_only,
  recipient_rule_json, channel_codes, digest_window_minutes, status_code,
  rule_protection_code
) VALUES
(
  'm3_registration_inactivity',
  'crm.registration.inactivity',
  'registration',
  '客户长期未跟进',
  'm3_registration_inactivity',
  'registration_inactivity',
  'inactivity',
  ARRAY[7,14,30],
  '09:00:00',
  true,
  '{"type":"inactivity_escalation"}'::jsonb,
  '["in_app","wecom_app","email"]'::jsonb,
  0,
  'active',
  'configurable'
),
(
  'm3_opportunity_inactivity',
  'crm.opportunity.inactivity',
  'opportunity',
  '商机长期未跟进',
  'm3_opportunity_inactivity',
  'opportunity_inactivity',
  'inactivity',
  ARRAY[7,14,30],
  '09:00:00',
  true,
  '{"type":"inactivity_escalation"}'::jsonb,
  '["in_app","wecom_app","email"]'::jsonb,
  0,
  'active',
  'configurable'
)
ON CONFLICT (rule_code) DO NOTHING;

COMMIT;
