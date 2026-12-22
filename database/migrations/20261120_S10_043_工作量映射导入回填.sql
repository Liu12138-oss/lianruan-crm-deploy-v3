-- S10.43：生产数据导入测试环境后，回填工作量映射的产品关联与交付标签。
-- 背景：V2 原始快照 migration.v2_raw_records 中保留 50 条工作量映射，
--       但导入后的 catalog.workload_mappings 只有 35 条软件映射且未绑定产品、标签为空，
--       导致报价试算提示“未命中产品工作量映射”。
-- 原则：只依据原始快照回填，不重建产品、不改价格规则、不改报价算法；已有手工配置不覆盖。

BEGIN;

DO $$
BEGIN
  IF to_regclass('migration.v2_raw_records') IS NULL
     OR to_regclass('catalog.workload_mappings') IS NULL
     OR to_regclass('catalog.product_features') IS NULL
     OR to_regclass('catalog.hardware_products') IS NULL THEN
    RAISE EXCEPTION '缺少工作量映射回填所需的数据表，已终止执行。';
  END IF;
END $$;

-- 首次执行时留存快照，供回退脚本恢复。
CREATE TABLE IF NOT EXISTS migration.backup_workload_mappings_20261120 AS
SELECT * FROM catalog.workload_mappings;

-- 统一整理原始映射，软件与硬件分别匹配到当前产品目录。
CREATE TEMP TABLE tmp_workload_backfill ON COMMIT DROP AS
WITH raw_mappings AS (
  SELECT
    source_id,
    raw_json->'data' AS data,
    COALESCE(NULLIF(raw_json->'data'->>'itemType', ''), 'feature') AS item_type,
    raw_json->'data'->>'featureId' AS product_source_id,
    CASE
      WHEN jsonb_typeof(raw_json->'data'->'deliveryTags') = 'array'
        THEN raw_json->'data'->'deliveryTags'
      WHEN NULLIF(raw_json->'data'->>'productType', '') IS NOT NULL
        THEN jsonb_build_array(raw_json->'data'->>'productType')
      ELSE '[]'::jsonb
    END AS delivery_tags,
    CASE
      WHEN (raw_json->'data'->>'active')::boolean IS TRUE THEN 'active'
      ELSE 'disabled'
    END AS status_code
  FROM migration.v2_raw_records
  WHERE entity_name = 'implementationWorkloadMappings'
)
SELECT
  r.*,
  f.id AS feature_product_id,
  h.id AS hardware_product_id
FROM raw_mappings r
LEFT JOIN catalog.product_features f
  ON f.id = migration.v2_uuid('catalog.product_features', COALESCE(NULLIF(r.product_source_id, ''), r.source_id))
  OR f.v2_source_id = r.product_source_id
  OR f.feature_code = r.product_source_id
LEFT JOIN catalog.hardware_products h
  ON h.id = migration.v2_uuid('catalog.hardware_products', COALESCE(NULLIF(r.product_source_id, ''), r.source_id))
  OR h.v2_source_id = r.product_source_id
  OR h.hardware_code = r.product_source_id;

DO $$
DECLARE
  未匹配数量 integer;
BEGIN
  SELECT count(*) INTO 未匹配数量
  FROM tmp_workload_backfill
  WHERE (item_type = 'hardware' AND hardware_product_id IS NULL)
     OR (item_type <> 'hardware' AND feature_product_id IS NULL);

  IF 未匹配数量 > 0 THEN
    RAISE EXCEPTION '工作量映射仍有 % 条无法匹配当前产品目录，已终止回填。', 未匹配数量;
  END IF;
END $$;

-- 1. 回填已有软件映射：产品关联与标签缺失时补全，已有内容保持不动。
UPDATE catalog.workload_mappings m
SET
  product_ref_type = COALESCE(m.product_ref_type, 'feature'),
  product_ref_id = COALESCE(m.product_ref_id, r.feature_product_id),
  delivery_tags = CASE
    WHEN jsonb_array_length(m.delivery_tags) > 0 THEN m.delivery_tags
    ELSE r.delivery_tags
  END,
  extra_json = COALESCE(m.extra_json, '{}'::jsonb) || r.data || jsonb_build_object(
    'itemType', 'feature',
    'productRefId', r.feature_product_id::text,
    'deliveryTags', CASE
      WHEN jsonb_array_length(m.delivery_tags) > 0 THEN m.delivery_tags
      ELSE r.delivery_tags
    END
  )
FROM tmp_workload_backfill r
WHERE r.item_type <> 'hardware'
  AND m.v2_source_id = r.source_id;

-- 2. 补齐原始快照中存在、当前库缺失的软件映射。
INSERT INTO catalog.workload_mappings (
  id, v2_source_id, feature_id, classification_id, status_code,
  product_ref_type, product_ref_id, delivery_tags, extra_json
)
SELECT
  migration.v2_uuid('catalog.workload_mappings', r.source_id),
  r.source_id,
  r.feature_product_id,
  NULL,
  r.status_code,
  'feature',
  r.feature_product_id,
  r.delivery_tags,
  r.data || jsonb_build_object(
    'itemType', 'feature',
    'productRefId', r.feature_product_id::text,
    'deliveryTags', r.delivery_tags
  )
FROM tmp_workload_backfill r
WHERE r.item_type <> 'hardware'
ON CONFLICT (v2_source_id) DO UPDATE
SET
  product_ref_type = COALESCE(catalog.workload_mappings.product_ref_type, EXCLUDED.product_ref_type),
  product_ref_id = COALESCE(catalog.workload_mappings.product_ref_id, EXCLUDED.product_ref_id),
  delivery_tags = CASE
    WHEN jsonb_array_length(catalog.workload_mappings.delivery_tags) > 0
      THEN catalog.workload_mappings.delivery_tags
    ELSE EXCLUDED.delivery_tags
  END,
  extra_json = COALESCE(catalog.workload_mappings.extra_json, '{}'::jsonb) || EXCLUDED.extra_json;

-- 3. 补齐原始快照中存在、当前库缺失的硬件映射。
INSERT INTO catalog.workload_mappings (
  id, v2_source_id, feature_id, classification_id, status_code,
  product_ref_type, product_ref_id, delivery_tags, extra_json
)
SELECT
  migration.v2_uuid('catalog.workload_mappings', r.source_id),
  r.source_id,
  NULL,
  NULL,
  r.status_code,
  'hardware',
  r.hardware_product_id,
  r.delivery_tags,
  r.data || jsonb_build_object(
    'itemType', 'hardware',
    'productRefId', r.hardware_product_id::text,
    'deliveryTags', r.delivery_tags
  )
FROM tmp_workload_backfill r
WHERE r.item_type = 'hardware'
ON CONFLICT (v2_source_id) DO UPDATE
SET
  status_code = EXCLUDED.status_code,
  product_ref_type = COALESCE(catalog.workload_mappings.product_ref_type, EXCLUDED.product_ref_type),
  product_ref_id = COALESCE(catalog.workload_mappings.product_ref_id, EXCLUDED.product_ref_id),
  delivery_tags = CASE
    WHEN jsonb_array_length(catalog.workload_mappings.delivery_tags) > 0
      THEN catalog.workload_mappings.delivery_tags
    ELSE EXCLUDED.delivery_tags
  END,
  extra_json = COALESCE(catalog.workload_mappings.extra_json, '{}'::jsonb) || EXCLUDED.extra_json;

-- 4. 清理因缺产品而残留的迁移错误记录。
DELETE FROM migration.migration_errors e
WHERE e.error_code = 'S8_4_WORKLOAD_FEATURE_MISSING'
  AND EXISTS (
    SELECT 1
    FROM catalog.workload_mappings m
    WHERE m.v2_source_id = e.source_id
      AND m.product_ref_type IS NOT NULL
      AND m.product_ref_id IS NOT NULL
  );

COMMIT;
