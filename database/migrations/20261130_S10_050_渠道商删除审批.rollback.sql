-- 回滚渠道商软删除字段与索引。
-- 已归档渠道商不会因回滚被物理删除。

DROP INDEX IF EXISTS channel.idx_partners_deleted_at;

ALTER TABLE channel.partners
  DROP COLUMN IF EXISTS delete_approval_id,
  DROP COLUMN IF EXISTS delete_reason,
  DROP COLUMN IF EXISTS deleted_by_user_id,
  DROP COLUMN IF EXISTS deleted_at;

