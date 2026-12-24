# 超过 30 天未跟进登录提醒 修改步骤

## 01 — 只读接口与口径实现

**状态：** done（2026-12-23）

- [x] 在消息数据服务中新增超过 30 天未跟进查询，复用 S10.59 最近有效进展口径
- [x] 按负责人、渠道管理员、区管范围过滤并去重，返回总数、分类数和明细
- [x] 新增 `GET /api/messages/inactivity-overdue`，默认 20 条、允许 1 至 100 条
- [x] 未登录返回 401，非法条数返回 400

## 02 — 桌面端登录提醒

**状态：** done（2026-12-23）

- [x] 扩展登录提醒标记清理，覆盖账号密码、单点登录和退出
- [x] 新增登录提醒弹窗，展示汇总和前 20 条明细
- [x] 管理端、渠道端布局接入，每次登录弹一次，刷新不重复
- [x] 支持跳转客户列表和商机列表

## 03 — 移动端登录提醒

**状态：** done（2026-12-23）

- [x] 移动前端消息客户端新增超期查询
- [x] 移动端账号密码和单点登录后检查提醒，刷新不重复
- [x] 厂商移动端和渠道移动端展示弹窗并支持跳转明细

## 04 — 测试、文档与测试环境验收

**状态：** 进行中（测试环境已完成）

- [x] 补充 API、桌面组件、移动静态页面测试
- [x] 同步术语表、消息平台文档和业务扩展方案
- [x] 本地测试、类型检查、构建、格式检查通过
- [x] 更新测试环境并以 `zuomeijun` 实测登录、刷新、重新登录和移动端

## 05 — 生产环境同步

**状态：** done（2026-12-23）

- [x] 生产专用前端构建剥离内部 CRM 页面与入口
- [x] API、Nginx 最小范围发布，不重建 Worker，不执行数据库迁移
- [x] 使用生产只读查询和页面验收登录提醒

### 测试环境验收结果（2026-12-23）

- API 最终版本：`3.0.0-stage10.20261223-inactivity-overdue-test-r2`；Nginx 版本：`3.0.0-stage10.20261223-inactivity-overdue-test-r1`。
- 接口实测：`zuomeijun` 返回 14 条超过 30 天未跟进对象，其中客户 11 条、商机 3 条；未登录 401，非法条数 400。
- 桌面端实测：登录后弹出提醒；刷新不重复；退出重登再次弹出；点击“查看客户”跳转 `/partner/registration`；控制台错误 0。
- 移动端实测：登录后弹出提醒；点击明细跳转商机详情；刷新不重复；页面和样式正常。
- 登录提醒未新增站内通知记录；测试环境业务计数与发布前一致；API 与 Nginx 无异常错误日志。
- 测试发布目录：`/opt/lianruan-crm-v3/releases/inactivity-overdue-test-r1-20261223-174149`、`/opt/lianruan-crm-v3/releases/inactivity-overdue-test-r2-20261223-174424`；备份：`/opt/lianruan-crm-v3/backups/local/inactivity-overdue-test-r1-20261223-174248`。
- 说明：测试环境 r1 API 首次因 PostgreSQL 保留字 `session_user` 作为别名失败，已改为 `su` 并在 r2 修复；r1 不作为最终版本。

### 生产环境验收结果（2026-12-23）

- 生产版本：`3.0.0-stage10.20261223-inactivity-overdue-prod-r1`；仅更新 API 与 Nginx，消息 Worker、其他 Worker、PostgreSQL、Redis 未重建，未执行数据库迁移。
- 发布目录：`/opt/lianruan-crm-v3/releases/inactivity-overdue-prod-r1-20261223-174958`；备份目录：`/opt/lianruan-crm-v3/backups/local/inactivity-overdue-prod-r1-20261223-175019`。
- 生产只读口径核对：`zuomeijun` 命中 13 条超过 30 天未跟进对象（客户 10、商机 3），与生产数据一致。
- `/health/ready` 返回新版本，迁移数仍为 99；`/`、`/login`、`/admin`、`/partner`、`/mobile.html` 等入口均 200；登录提醒分片和移动端静态资源均 200；未登录接口返回 401；生产页面与镜像不含内部 CRM 引用。
- 业务计数与发布前一致；`message.notifications` 仍为 1352，登录提醒未新增站内通知；近 5 分钟 API 500 与 Nginx 错误均为 0。
- 回退：恢复备份目录中的 `compose.env.before`、`docker-compose.yml.before`、`deploy.env.before`、`v3.env.before`，重建 `api-1`、`api-2`、`nginx`；旧镜像保留，无数据库回滚步骤。

## 06 — GitHub 与三端一致性同步

**状态：** done（2026-12-24）

- [x] 核对本地、测试环境、生产环境目标 API 与移动端静态文件校验和一致
- [x] 确认测试、生产容器健康，未重复重建或重启服务
- [x] 提交并推送当前分支到 GitHub
