# 态势感知业务趋势修改步骤

## 01 — 后端趋势接口

**状态：** done

- [x] 新增月度客户、有效商机、确认订单只读聚合查询
- [x] 新增 `/api/stage9/situation-awareness/trend` 接口及参数校验
- [x] 支持超管全国、大区、省份范围和区管本区域权限控制
- [x] 为近 30 天趋势补充订单数量字段

## 02 — 前端趋势面板

**状态：** done

- [x] 新增 `BusinessTrendPanel.vue`，接入现有态势感知页面
- [x] 默认展示近 12 个月，保留近 30 天页签
- [x] 支持近 3/6/12 个月、自定义月份和大区/省份筛选
- [x] 区管账号锁定本区域，不展示大区省份筛选
- [x] 展示客户报备、有效商机、确认订单曲线、区间汇总、峰值月份和悬浮明细
- [x] 小屏适配：压缩趋势面板上下留白，保留图表高度；地图取消硬性最小高度；区域经营表自适应填满面板

## 03 — 本地验证

**状态：** done

- [x] API、Web 类型检查通过
- [x] `situation-awareness-routes.test.ts`、`situation-awareness-postgresql.test.ts`、`situation-awareness.test.ts` 通过
- [x] 全工作区构建通过
- [x] 变更文件 ESLint 无错误、Prettier 通过

## 04 — 测试环境发布与验收

**状态：** done

- [x] 仅更新测试环境 API-1、API-2、Nginx，Worker、PostgreSQL、Redis 未改动
- [x] 发布前完成配置和数据库备份，发布前后业务计数一致
- [x] 超管默认近 12 个月、大区/省份筛选、自定义月份、近 30 天页面验收通过
- [x] 区管锁定本区域和越权拒绝验收通过
- [x] 页面控制台错误 0、页面异常 0

## 05 — 发布记录

- 测试环境版本：`3.0.0-stage10.20261224-situation-trend-test-r1`。
- 测试环境 Nginx 布局版本：`3.0.0-stage10.20261224-situation-trend-ui-test-r2`（API 保持 r1）。
- 测试环境最终版本：`3.0.0-stage10.20261224-situation-lead-test-r2`（含业务趋势、布局修复与线索价值等级文案）。
- 测试发布目录：`/opt/lianruan-crm-v3/releases/situation-business-trend-test-r1-20261224-v2`。
- 测试备份目录：`/opt/lianruan-crm-v3/backups/local/situation-business-trend-test-r1-20261224-161554`。
- 测试环境最终发布目录：`/opt/lianruan-crm-v3/releases/situation-lead-test-r2-20261224`。
- 测试环境最终备份目录：`/opt/lianruan-crm-v3/backups/local/situation-lead-test-r2-20261224-171355`。
- 测试环境迁移数保持 104，本轮无新增迁移。
- 生产环境版本：API-1/2、Nginx 均为 `3.0.0-stage10.20261224-situation-lead-prod-r1`。
- 生产发布目录：`/opt/lianruan-crm-v3/releases/situation-lead-prod-r1-20261224`。
- 生产备份目录：`/opt/lianruan-crm-v3/backups/local/situation-lead-prod-r1-20261224-170950`。
- 生产环境仅覆盖 `situation-awareness.js`、`situation-awareness-routes.js`、`lead-store.js` 及生产专用前端资源，未带入内部 CRM 与商机审批代码；迁移数保持 100。
- Git 提交：`e3eca03`，已推送至当前分支 `codex/customer-lifecycle-warranty-20261019`。
