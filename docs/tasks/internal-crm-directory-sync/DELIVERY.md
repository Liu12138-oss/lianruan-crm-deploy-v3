# 内部 CRM 用户目录与区管映射自动同步交付说明

## 功能概述

内部 CRM 用户目录同步已与客户/商机业务同步解耦，支持手动立即同步和每 6 小时自动同步；每次同步完成后按“邮箱完全一致优先、姓名完全一致其次、唯一且可用”的规则自动写入空区管映射，不覆盖已有手工映射，并写入操作审计。管理页可查看 1366 条内部 CRM 用户目录和 11 条已核验区管映射。

## 改动范围

- 配置：新增 `INTERNAL_CRM_DIRECTORY_SYNC_ENABLED`、`INTERNAL_CRM_DIRECTORY_SYNC_INTERVAL_HOURS`（默认 6 小时）；保留 `INTERNAL_CRM_SYNC_ENABLED` 作为客户/商机业务同步开关。
- Worker：任务进程在业务同步或目录同步任一启用时启动；业务同步关闭时只刷新用户目录，不领取客户/商机同步记录；目录同步后执行区管自动匹配和审计。
- API：概览接口返回 `businessSyncEnabled`、`directorySyncIntervalHours`；`workerEnabled` 同时识别目录同步开关。
- Web：管理页展示同步规则、周期和业务同步关闭状态；手动同步按钮触发后等待同步完成并自动刷新目录和映射；业务同步未启用时页面暂停按钮禁用。
- 部署：启动脚本、健康检查和配置模板支持独立用户目录同步开关；测试环境 `v3.env` 启用目录同步并保持业务同步关闭。

## 验证结果

| 验证项 | 结果 |
| --- | --- |
| Config 测试 | 22 项通过 |
| Worker 测试 | 90 项通过，11 项因未配置测试数据库跳过 |
| API 内部 CRM 定向测试 | 10 项通过 |
| Web 内部 CRM 定向测试 | 6 项通过 |
| 全仓构建 | 通过 |
| 脚本语法检查 | `start.sh`、`health-check.sh` 通过 |
| 测试环境目录同步 | 1366 条用户，1366 条可用 |
| 区管自动匹配 | 11 条写入，陈沁雨、西区管理员保持未匹配 |
| 自动匹配审计 | 11 条 `mapping.auto_matched` |
| 手动同步 | 点击后同步完成，最近同步时间更新，页面自动刷新 |
| 业务同步边界 | `江苏测试0002` 保持 `pending`、尝试次数 0；客户/商机/订单/审批计数未变化 |
| 健康检查 | API、Nginx、Worker 均健康，`health-check.sh` 通过 |
| 页面验收 | 无页面异常，最终截图已生成 |

## 测试环境信息

- 环境：`10.9.86.66`
- 镜像标签：
  - API：`3.0.0-stage10.20261215-internal-crm-directory-test-r1`
  - Worker：`3.0.0-stage10.20261215-internal-crm-directory-test-r1`
  - Nginx：`3.0.0-stage10.20261215-internal-crm-directory-test-r2`
- 发布目录：
  - `/opt/lianruan-crm-v3/releases/internal-crm-directory-test-r1-20261215-162224`
  - `/opt/lianruan-crm-v3/releases/internal-crm-directory-test-r2-20261215-163434`
- 备份目录：`/opt/lianruan-crm-v3/backups/local/internal-crm-directory-test-r1-20261215-162441`
- 配置：`INTERNAL_CRM_SYNC_ENABLED=false`、`INTERNAL_CRM_DIRECTORY_SYNC_ENABLED=true`、`INTERNAL_CRM_DIRECTORY_SYNC_INTERVAL_HOURS=6`，页面保存的集成账号沿用原配置。
- 截图：`outputs/01a11954-3564-7ba0-bf8f-5db6972bbbe4/内部CRM目录自动同步-测试环境-20261215/内部CRM同步页-最终版.png`

## 回退方案

1. 将 `/opt/lianruan-crm-v3/compose/.env` 与 `/opt/lianruan-crm-v3/config/deploy.env` 的 API、Worker、Nginx 镜像标签切回 `3.0.0-stage10.20261215-internal-crm-update-test-r1`。
2. 从备份目录恢复 `v3.env.before`、`deploy.env.before`、`compose.env.before`、`start.sh.before`、`health-check.sh.before`。
3. 在 `/opt/lianruan-crm-v3/compose` 重建 API、Nginx 与 Worker；使用 `docker compose --profile internal-crm stop worker-internal-crm` 停止内部 CRM 任务进程。
4. 如需回退目录和映射数据，从备份 `db-before.dump` 恢复，或删除本次新增的目录缓存记录和自动匹配映射记录；本次无数据库迁移。

## 生产边界

本次仅更新测试环境 `10.9.86.66`；生产 `10.20.3.10` 未连接、未修改；Git 未提交、未推送。
