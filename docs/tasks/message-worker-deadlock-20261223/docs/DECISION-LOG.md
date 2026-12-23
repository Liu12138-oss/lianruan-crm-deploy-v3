# 决策日志

## 2026-12-23 问题定位

- 已核查事实：
  - 生产 `v3-notification` 队列 wait 积压 29,415 个“关键消息扫描”任务，active 3 个均为 12 月 2 日任务。
  - `message.event_consumptions` 有 196 条 `retry_wait`，消费成功记录停在 12 月 1 日。
  - Worker 日志持续 `job stalled more than allowable limit` / `could not renew lock`。
  - 根因是关键消息处理在持有 1 个连接时再次申请连接，并发 3 与连接池上限 3 形成死锁。
- 已实施（本地）：释放连接顺序修复、连接池上限提高、扫描队列防重复追加、单元测试。
- 待确认：
  - 196 条历史积压事件是跳过/归档还是补发提醒。
  - 是否授权更新测试环境、生产 Worker 镜像以及清理生产历史重复扫描任务。

## 2026-12-23 用户确认

- 用户决定：按方案 A 执行，196 条历史积压事件标记 `cancelled`，不补发旧提醒；处理过程不得影响其他功能和业务。
- 执行顺序：先更新测试环境消息 Worker 验证，再更新生产 Worker、取消历史积压事件、清理 29,437 个历史重复扫描任务。
- 范围边界：只重建 `worker-message-critical`、`worker-message-integration`、`worker-message-maintenance` 三个容器；API、Nginx、数据库业务数据、其他 Worker 均不重建、不修改。
