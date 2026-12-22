-- S10.55：证书模板增加“认证产品”名称，对应联软认证体系表中的认证产品列。
BEGIN;

ALTER TABLE org.certification_templates
  ADD COLUMN IF NOT EXISTS certification_product_name text;

COMMENT ON COLUMN org.certification_templates.certification_product_name IS
  '认证产品名称快照，例如 UniAccess终端安全管理系统、UniNAC网络准入控制系统。';

COMMIT;
