-- S10.44：将历史业务记录从停用的同名重复区域回退到唯一启用区域。
-- 背景：V2 导入或人工维护曾同时留下同名启用区域与停用区域，报备、渠道、客户等
--       仍指向停用区域时，按区域 ID 精确过滤的区管候选、列表检索和审批范围会为空。
-- 原则：仅在停用区域存在唯一同名启用区域时回退；同名多启用区域（如“西区”）保持不动。

BEGIN;

DO $$
BEGIN
  IF to_regclass('org.regions') IS NULL THEN
    RAISE EXCEPTION '缺少 org.regions，已终止执行。';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS migration.backup_region_duplicates_20261124 (
  table_name text NOT NULL,
  row_id uuid NOT NULL,
  old_region_id uuid,
  new_region_id uuid,
  backed_up_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (table_name, row_id)
);

-- 只收集“停用区域存在唯一同名启用区域”的映射，避免同名多启用区域误回退。
CREATE TEMP TABLE tmp_region_fallback ON COMMIT DROP AS
SELECT d.id AS disabled_id, min(a.id::text)::uuid AS active_id
FROM org.regions d
JOIN org.regions a
  ON a.region_name = d.region_name
 AND a.status_code = 'active'
WHERE d.status_code = 'disabled'
GROUP BY d.id
HAVING count(*) = 1;

DO $$
DECLARE
  表名 text;
BEGIN
  FOREACH 表名 IN ARRAY ARRAY[
    'channel.partners',
    'crm.customers',
    'crm.registrations',
    'crm.opportunities',
    'crm.quotes',
    'crm.quote_profit_calculations',
    'iam.users',
    'org.org_units'
  ] LOOP
    EXECUTE format(
      'INSERT INTO migration.backup_region_duplicates_20261124 (table_name, row_id, old_region_id, new_region_id)
       SELECT %L, t.id, t.region_id, m.active_id
       FROM %s t
       JOIN tmp_region_fallback m ON m.disabled_id = t.region_id
       ON CONFLICT DO NOTHING',
      表名,
      表名
    );
  END LOOP;
END $$;

DO $$
DECLARE
  表名 text;
BEGIN
  FOREACH 表名 IN ARRAY ARRAY[
    'channel.partners',
    'crm.customers',
    'crm.registrations',
    'crm.opportunities',
    'crm.quotes',
    'crm.quote_profit_calculations',
    'iam.users',
    'org.org_units'
  ] LOOP
    EXECUTE format(
      'UPDATE %s t
       SET region_id = m.active_id
       FROM tmp_region_fallback m
       WHERE t.region_id = m.disabled_id',
      表名
    );
  END LOOP;
END $$;

COMMIT;
