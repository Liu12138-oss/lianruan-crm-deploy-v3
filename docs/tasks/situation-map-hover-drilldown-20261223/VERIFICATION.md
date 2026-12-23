# 验证记录

## 本地检查

- 执行日期：2026-12-23。
- Web 类型检查：`npm --workspace @lianruan/web run check` 通过。
- 本次修改文件 ESLint：0 错误，仅有 `MetalProvinceMap.vue` 原有复杂度告警。
- 本次修改文件 Prettier：通过。
- Web 全量测试：446 项中 445 项通过；唯一失败为既有 `certificate-state.test.ts` 证书页断言，与本次修改无关。
- 生产构建：`VITE_SITUATION_AWARENESS_ENABLED=true npm --workspace @lianruan/web run build` 通过，产物包含态势感知分片。

## 测试环境发布

- 环境：`http://10.9.86.66`；生产环境 `10.20.3.10` 未连接、未修改。
- Nginx 镜像：`3.0.0-stage10.20261223-situation-map-test-r1`，容器 healthy。
- API、Worker、数据库均未改动；API 保持 `3.0.0-stage10.20261222-map-service-area-test-r1`。
- 发布目录：`/opt/lianruan-crm-v3/releases/situation-map-hover-test-r1-20261223-094222`。
- 备份目录：`/opt/lianruan-crm-v3/backups/local/situation-map-hover-test-r1-20261223-094222`。
- 发布前后业务计数一致：渠道 284、客户 245、商机 78、订单 21、报价 35。

## 接口与浏览器验收

- 省级下钻与地图覆盖核对：测试环境 26 个有渠道省份全部一致，无覆盖数与明细数不匹配。
- 大区行悬浮：有效覆盖口径显示 `大东区：合作中渠道 74 家` 等；切换商机数口径后更新为 `大东区：商机数 23 条` 等。
- 省份悬浮：有效覆盖口径显示 `山东省 合作中渠道 67 家 渠道总量 67 家`；商机数口径显示 `山东省 商机数 44 条 渠道总量 67 家 合作中 67 家`。
- 省份下钻：顶部视野显示所选省份；抽屉口径行显示 `服务区域归省`；区域列表标题显示 `渠道所属区域`。
- 大区下钻：顶部视野显示所选大区；抽屉口径行显示 `渠道所属区域`；说明显示 `大区下钻按渠道所属区域统计`；分省列表显示 `服务区域归省`。
- 省份抽屉内继续点击区域：抽屉切换为该区域并标注 `渠道所属区域`；关闭抽屉后顶部视野恢复 `全国`。
- 其他页面冒烟：工作台、客户管理、商机作战、订单中心、渠道管理均正常加载，控制台错误 0。
- 控制台错误 0、页面异常 0。

## 证据目录

`outputs/01a11954-3564-7ba0-bf8f-5db6972bbbe4/态势感知地图悬浮与下钻-测试环境-20261223/`

## 回退方式

将 `/opt/lianruan-crm-v3/compose/.env` 与 `/opt/lianruan-crm-v3/config/deploy.env` 的 `V3_NGINX_IMAGE_TAG` 恢复为 `3.0.0-stage10.20261222-valid-opportunity-activity-test-r1`，在 `/opt/lianruan-crm-v3/compose` 执行 `docker compose --env-file .env up -d --no-deps --force-recreate nginx`。
