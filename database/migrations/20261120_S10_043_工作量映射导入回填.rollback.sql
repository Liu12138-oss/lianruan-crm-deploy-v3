-- S10.43 回退：从首次执行时留存的工作量映射快照恢复。
-- 注意：回退会丢弃本次回填后新增的映射以及回填期间对映射的手工修改。

BEGIN;

DO $$
BEGIN
  IF to_regclass('migration.backup_workload_mappings_20261120') IS NULL THEN
    RAISE EXCEPTION '未找到工作量映射快照 migration.backup_workload_mappings_20261120，无法回退。';
  END IF;
END $$;

DELETE FROM catalog.workload_mappings
WHERE v2_source_id IN (
  SELECT source_id
  FROM migration.v2_raw_records
  WHERE entity_name = 'implementationWorkloadMappings'
);

INSERT INTO catalog.workload_mappings
SELECT * FROM migration.backup_workload_mappings_20261120 b
WHERE NOT EXISTS (
  SELECT 1 FROM catalog.workload_mappings m WHERE m.id = b.id
);

COMMIT;
