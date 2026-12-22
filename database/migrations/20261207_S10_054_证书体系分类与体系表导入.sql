-- S10.54：按联软科技技术认证体系补充认证族、等级、方向、发证状态与体系表导入字段。
-- 本迁移不写入业务数据；只扩展证书模板与成员证书结构，并兼容历史分类。

BEGIN;

ALTER TABLE org.certification_templates
  ADD COLUMN IF NOT EXISTS certification_family text NOT NULL DEFAULT 'after_sales',
  ADD COLUMN IF NOT EXISTS certification_level text,
  ADD COLUMN IF NOT EXISTS direction_code text,
  ADD COLUMN IF NOT EXISTS direction_name text,
  ADD COLUMN IF NOT EXISTS product_family text,
  ADD COLUMN IF NOT EXISTS is_legacy boolean NOT NULL DEFAULT false;

ALTER TABLE org.certification_templates
  ALTER COLUMN validity_months SET DEFAULT 24;

UPDATE org.certification_templates
SET certification_family = CASE
  WHEN category = 'pre_sales' THEN 'pre_sales'
  WHEN category = 'post_sales' THEN 'after_sales'
  ELSE 'other'
END
WHERE certification_level IS NULL;

UPDATE org.certification_templates
SET certification_level = CASE
  WHEN upper(template_code) LIKE 'LCSA%' THEN 'LCSA'
  WHEN upper(template_code) LIKE 'LCSP%' THEN 'LCSP'
  WHEN upper(template_code) LIKE 'LCSE%' THEN 'LCSE'
  WHEN upper(template_code) LIKE 'LCS-PRE-SALES-F%' THEN 'LCS-Pre-Sales-F'
  WHEN upper(template_code) LIKE 'LCS-SALES-F%' THEN 'LCS-Sales-F'
  WHEN upper(template_code) LIKE 'LCS-PRE-SALES%' THEN 'LCS-Pre-Sales'
  WHEN upper(template_code) LIKE 'LCS-SALES%' THEN 'LCS-Sales'
  ELSE certification_level
END
WHERE certification_level IS NULL;

CREATE INDEX IF NOT EXISTS idx_cert_templates_family_level_direction
  ON org.certification_templates(certification_family, certification_level, direction_code, is_legacy);

ALTER TABLE org.member_certifications
  DROP CONSTRAINT IF EXISTS member_certifications_status_code_check;

ALTER TABLE org.member_certifications
  ADD CONSTRAINT member_certifications_status_code_check
  CHECK (status_code IN ('active', 'expired', 'revoked', 'pending'));

ALTER TABLE org.member_certifications
  ADD COLUMN IF NOT EXISTS issue_status_code text NOT NULL DEFAULT 'issued',
  ADD COLUMN IF NOT EXISTS exam_written_score numeric(5,2),
  ADD COLUMN IF NOT EXISTS exam_interview_score numeric(5,2),
  ADD COLUMN IF NOT EXISTS issue_batch text,
  ADD COLUMN IF NOT EXISTS certification_region text,
  ADD COLUMN IF NOT EXISTS partner_id uuid REFERENCES channel.partners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS partner_name_snapshot text,
  ADD COLUMN IF NOT EXISTS source_code text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS import_remark text;

CREATE INDEX IF NOT EXISTS idx_member_certifications_partner
  ON org.member_certifications(partner_id);
CREATE INDEX IF NOT EXISTS idx_member_certifications_cert_no
  ON org.member_certifications(certificate_no);

COMMENT ON COLUMN org.certification_templates.certification_family IS
  '认证族：after_sales/post_sales、pre_sales、sales、distributor_pre_sales、distributor_sales、other。';
COMMENT ON COLUMN org.certification_templates.certification_level IS
  '认证等级：LCSA、LCSP、LCSE、LCS-Pre-Sales、LCS-Sales、LCS-Pre-Sales-F、LCS-Sales-F。';
COMMENT ON COLUMN org.certification_templates.direction_code IS
  '认证方向编码：售后 1-12；售前/销售 1-4；分销商 N/X。';
COMMENT ON COLUMN org.member_certifications.issue_status_code IS
  '发证状态：pending_issue 待发证、issued 已发证、revoked 已撤销。';

COMMIT;
