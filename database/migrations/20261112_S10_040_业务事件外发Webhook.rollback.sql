-- S10.40 回滚：仅允许在尚未产生 Webhook 事实时删除数据域。
-- 已产生消费、投递、尝试或试发记录时拒绝自动回滚，需先完成证据归档和人工确认。

BEGIN;

DO $$
DECLARE
  事实数量 bigint;
BEGIN
  IF to_regclass('integration.webhook_event_consumptions') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM integration.webhook_event_consumptions' INTO 事实数量;
    IF 事实数量 > 0 THEN
      RAISE EXCEPTION 'Webhook 已产生消费事实，拒绝自动回滚；请先归档并人工确认。';
    END IF;
  END IF;

  IF to_regclass('integration.webhook_deliveries') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM integration.webhook_deliveries' INTO 事实数量;
    IF 事实数量 > 0 THEN
      RAISE EXCEPTION 'Webhook 已产生投递事实，拒绝自动回滚；请先归档并人工确认。';
    END IF;
  END IF;

  IF to_regclass('integration.webhook_tests') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM integration.webhook_tests' INTO 事实数量;
    IF 事实数量 > 0 THEN
      RAISE EXCEPTION 'Webhook 已产生试发事实，拒绝自动回滚；请先归档并人工确认。';
    END IF;
  END IF;
END
$$;

DROP INDEX IF EXISTS ops.idx_outbox_webhook_scan;
DROP TABLE IF EXISTS integration.webhook_tests;
DROP TABLE IF EXISTS integration.webhook_delivery_attempts;
DROP TABLE IF EXISTS integration.webhook_deliveries;
DROP TABLE IF EXISTS integration.webhook_event_consumptions;
DROP TABLE IF EXISTS integration.webhook_activation_history;
DROP TABLE IF EXISTS integration.webhook_targets;
DROP TABLE IF EXISTS integration.webhook_event_settings;
DROP TABLE IF EXISTS integration.webhook_settings;

COMMIT;
