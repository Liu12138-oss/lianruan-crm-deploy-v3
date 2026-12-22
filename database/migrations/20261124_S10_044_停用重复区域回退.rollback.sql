-- S10.44 回退：按首次执行时留存的业务记录快照恢复区域编号。
-- 仅当记录当前仍指向迁移后的启用区域时才恢复，避免覆盖回退前已人工调整的数据。

BEGIN;

DO $$
BEGIN
  IF to_regclass('migration.backup_region_duplicates_20261124') IS NULL THEN
    RAISE EXCEPTION '未找到区域回退快照 migration.backup_region_duplicates_20261124，无法回退。';
  END IF;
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
       SET region_id = b.old_region_id
       FROM migration.backup_region_duplicates_20261124 b
       WHERE b.table_name = %L
         AND t.id = b.row_id
         AND t.region_id = b.new_region_id',
      表名,
      表名
    );
  END LOOP;
END $$;

DROP TABLE migration.backup_region_duplicates_20261124;

COMMIT;
