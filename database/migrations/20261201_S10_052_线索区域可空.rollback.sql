-- 回滚 S10.52：先确认不存在区域为空的线索，再恢复区域必填约束。

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM crm.leads WHERE region_id IS NULL) THEN
    RAISE EXCEPTION '存在区域为空的线索，请先补齐区域后再回滚 S10.52。';
  END IF;
END
$$;

ALTER TABLE crm.leads
  ALTER COLUMN region_id SET NOT NULL;

COMMIT;

