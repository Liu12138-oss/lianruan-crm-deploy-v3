-- S10.52：允许招投标线索在无法匹配区域时先留空，后续由超级管理员人工补齐。

BEGIN;

ALTER TABLE crm.leads
  ALTER COLUMN region_id DROP NOT NULL;

COMMENT ON COLUMN crm.leads.region_id
  IS '线索业务归属区域；招投标导入无法匹配区域时允许为空，补齐后进入对应区域数据范围。';

COMMIT;

