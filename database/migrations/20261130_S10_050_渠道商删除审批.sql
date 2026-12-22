-- 渠道商软删除与区管删除审批。
-- 仅增加归档字段和查询索引，不物理删除渠道商及其历史业务数据。

ALTER TABLE channel.partners
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES iam.users(id),
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS delete_approval_id uuid REFERENCES ops.approvals(id);

COMMENT ON COLUMN channel.partners.deleted_at IS '渠道商归档时间；非空表示已软删除并从正常列表隐藏。';
COMMENT ON COLUMN channel.partners.deleted_by_user_id IS '执行渠道商归档的用户。';
COMMENT ON COLUMN channel.partners.delete_reason IS '渠道商删除原因。';
COMMENT ON COLUMN channel.partners.delete_approval_id IS '区管删除申请对应的审批编号；超管直接删除时为空。';

CREATE INDEX IF NOT EXISTS idx_partners_deleted_at ON channel.partners(deleted_at);

