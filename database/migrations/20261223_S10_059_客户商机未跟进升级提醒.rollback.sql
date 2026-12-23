-- 回滚 S10.59：取消未完成的未跟进提醒计划，移除本次规则和模板种子，恢复提醒类型约束。
-- 已生成的通知、投递和历史审计保留。

BEGIN;

UPDATE message.reminder_schedules
SET status_code = 'cancelled',
    locked_until = NULL,
    updated_at = now()
WHERE rule_code IN ('m3_registration_inactivity', 'm3_opportunity_inactivity')
  AND status_code IN ('pending', 'processing');

DELETE FROM message.reminder_rules
WHERE rule_code IN ('m3_registration_inactivity', 'm3_opportunity_inactivity');

DELETE FROM message.reminder_templates
WHERE template_code IN ('m3_registration_inactivity', 'm3_opportunity_inactivity');

ALTER TABLE message.reminder_rules
  DROP CONSTRAINT IF EXISTS reminder_rules_reminder_type_check;

ALTER TABLE message.reminder_rules
  ADD CONSTRAINT reminder_rules_reminder_type_check
  CHECK (reminder_type IN ('expiry', 'event'));

ALTER TABLE message.reminder_templates
  DROP CONSTRAINT IF EXISTS reminder_templates_reminder_type_check;

ALTER TABLE message.reminder_templates
  ADD CONSTRAINT reminder_templates_reminder_type_check
  CHECK (reminder_type IN ('expiry', 'event'));

COMMIT;
