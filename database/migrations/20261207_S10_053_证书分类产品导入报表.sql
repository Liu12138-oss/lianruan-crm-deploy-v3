-- S10.53：证书分类标准化、证书模板多层级产品绑定，为渠道技术团队、导入导出和报表提供底座。
-- 本迁移不写入业务数据；已有证书模板若不是标准分类，会在此处失败并保留原事务。

BEGIN;

ALTER TABLE org.certification_templates
  DROP CONSTRAINT IF EXISTS certification_templates_category_check;

ALTER TABLE org.certification_templates
  ADD CONSTRAINT certification_templates_category_check
  CHECK (category IN ('pre_sales', 'post_sales', 'product', 'service', 'other'));

CREATE TABLE IF NOT EXISTS org.certification_template_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certification_template_id uuid NOT NULL
    REFERENCES org.certification_templates(id) ON DELETE CASCADE,
  product_ref_type text NOT NULL
    CHECK (product_ref_type IN ('category', 'module', 'feature', 'hardware', 'package')),
  product_ref_id uuid NOT NULL,
  product_code text,
  product_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (certification_template_id, product_ref_type, product_ref_id)
);

CREATE INDEX IF NOT EXISTS idx_cert_template_products_template
  ON org.certification_template_products(certification_template_id, product_ref_type, product_name);

COMMENT ON TABLE org.certification_template_products IS
  '证书模板覆盖的产品对象；支持产品大类、模块、功能、硬件和套餐多层级多选。';
COMMENT ON COLUMN org.certification_template_products.product_ref_type IS
  '产品对象类型：category/module/feature/hardware/package。';
COMMENT ON COLUMN org.certification_template_products.product_name IS
  '绑定时产品名称快照，产品停用或改名后证书历史仍可追溯。';

COMMIT;
