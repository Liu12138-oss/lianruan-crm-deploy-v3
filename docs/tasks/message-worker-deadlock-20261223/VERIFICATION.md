# 验证记录

## 本地验证

- Worker 单元测试：`npm --workspace @lianruan/worker run test`，12 个测试文件通过、3 个跳过，90 项通过、11 项跳过。
- Worker 构建：`npm --workspace @lianruan/worker run build` 通过。
- 本次修改文件 ESLint 0 错误，Prettier 通过。
- 新增断言：领取事务连接 `release` 调用顺序早于执行事件处理的首个查询。
- Worker 类型检查仍有既有 `internal-crm-directory-match.test.ts` 3 处与本任务无关的参数错误，未修改。

## 生产只读核对

- 队列：`v3-notification` wait=29,415、active=3、delayed=0、completed=100、failed=20。
- 活跃任务来自 2026-12-02，处理开始时间为 Worker 本次启动时间，长期未完成。
- 事件消费：`succeeded=294`（最后更新 2026-12-01 17:57）、`retry_wait=196`（最后更新 2026-12-23 10:32）。
- 通知：`message.notifications` 最近 12-22 10:01 的 15 条为负责人转移直接写入，非 Worker 生成。
- 新消息未读：`liulonghai=0`、`admin=83`、`liuchengzhou=40`、`zuomeijun=8`；另 `liulonghai` 在旧 `ops.notifications` 仍有 23 条未读，新 UI 不合并旧通知表。
- 本次未修改生产环境任何配置、队列或数据。

## 测试环境发布

- Worker 镜像：`3.0.0-stage10.20261223-message-worker-fix-test-r1`，基于 `3.0.0-stage10.20261215-internal-crm-draft-test-r1` 仅覆盖 `message-store.js`、`message-task.js`、`message-worker.js`。
- 重建容器：`worker-message-critical`、`worker-message-integration`、`worker-message-maintenance`，均 healthy。
- 备份目录：`/opt/lianruan-crm-v3/backups/local/message-worker-fix-test-r1-20261223-105439`。
- 验证：测试环境 `v3-notification` wait=0、active=0、delayed=0；critical Worker 正常输出“关键消息批次处理完成”，无 stalled/failed。

## 生产发布与恢复（方案 A）

- 备份目录：`/opt/lianruan-crm-v3/backups/local/message-worker-fix-prod-r1-20261223-105722`。
  - 包含发布前 `.env`、`deploy.env`、`docker-compose.yml`、容器清单、Worker 配置、队列等待任务 ID 清单、队列计数、`message.event_consumptions`/`message.worker_failure_streaks` 数据备份、196 条积压事件快照和取消 ID 清单。
- 新 Worker 镜像：`3.0.0-stage10.20261223-message-worker-fix-prod-r1`，基于 `3.0.0-stage10.20261130-partner-deletion-prod-r1` 仅覆盖 `message-store.js`、`message-task.js`、`message-worker.js`。
- 历史积压处理：196 条 `retry_wait` 事件更新为 `cancelled`，不补发旧提醒；`message.event_consumptions` 当前为 `cancelled=196`、`succeeded=294`，无 pending/processing/retry_wait。
- 队列清理：`v3-notification` 清理前 wait=29,437、active=3；清理后 wait=0、active=0；3 个 12 月 2 日卡死任务自动失败结束。
- 重建容器：仅 `worker-message-critical`、`worker-message-integration`、`worker-message-maintenance`，均 healthy。
- 验证：新 Worker 启动后每分钟“关键消息扫描”正常完成，`processedCount=0`，队列保持 wait=0、active=0；API-1/API-2、Nginx、PostgreSQL、Redis、其他 Worker 均保持运行，`/health/ready` 正常。
- 回退：
  - 测试环境：恢复备份的 `V3_WORKER_IMAGE_TAG=3.0.0-stage10.20261215-internal-crm-draft-test-r1` 并重建三个消息 Worker。
  - 生产环境：恢复备份的 `compose/.env`、`config/deploy.env` 与 `V3_WORKER_IMAGE_TAG=3.0.0-stage10.20261130-partner-deletion-prod-r1` 并重建三个消息 Worker；如需恢复历史事件状态，可依据备份的 `backlog-rows.before` 或 `message-backlog-before.dump` 恢复，但会重新产生旧事件提醒。
