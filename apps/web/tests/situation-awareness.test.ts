import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(process.cwd(), 路径), "utf8");
}

describe("态势感知页面隔离和契约", () => {
  it("前端和后端都由开关控制，默认保留旧经营总览", async () => {
    const [路由, 导航] = await Promise.all([
      读取("src/router/index.ts"),
      读取("src/shared/navigation/admin-navigation.ts"),
    ]);
    expect(路由).toContain('import.meta.env.VITE_SITUATION_AWARENESS_ENABLED === "true"');
    expect(路由).toContain("PlatformCenterPage.vue");
    expect(路由).toContain("SituationAwarenessPage.vue");
    expect(导航).toContain('情况感知启用 ? "态势感知" : "经营总揽"');
  });

  it("页面使用 30 秒快照和 10 秒事件轮询", async () => {
    const 页面 = await 读取("src/features/situation-awareness/SituationAwarenessPage.vue");
    expect(页面).toContain("30_000");
    expect(页面).toContain("10_000");
    expect(页面).toContain("document.hidden");
    expect(页面).toContain("requestFullscreen");
    expect(页面).toContain("年度订单目标");
    expect(页面).toContain("商机总数");
    expect(页面).toContain("商机金额");
    expect(页面).toContain("累计成交金额");
    expect(页面).toContain("成交订单");
    expect(页面).toContain("年度订单金额");
    expect(页面).not.toContain("本月确认订单金额");
    expect(页面).toContain("渠道成长阶段");
    expect(页面).toContain("区域经营");
    expect(页面).toContain("BusinessTrendPanel");
    expect(页面).toContain("注册覆盖");
    expect(页面).toContain("有效覆盖");
    expect(页面).toContain("自动滚动事件");
    expect(页面).toContain("事件滚动暂停");
    expect(页面).toContain("聚焦省份");
    expect(页面).toContain("关闭下钻");
    expect(页面).not.toContain(">待审批<");
    expect(页面).not.toContain("风险对象");
  });

  it("地图在省份下钻时执行镜头动画，关闭后回到全景", async () => {
    const 地图 = await 读取("src/features/platform/MetalProvinceMap.vue");
    const 页面 = await 读取("src/features/situation-awareness/SituationAwarenessPage.vue");
    expect(地图).toContain("聚焦省份");
    expect(地图).toContain("开始相机动画");
    expect(地图).toContain("requestAnimationFrame");
    expect(页面).toContain(':聚焦省份="选中省份"');
    expect(页面).toContain('选中省份.value = ""');
  });

  it("地图展示总部、一级和二级渠道航线，省份抽屉支持一级展开二级", async () => {
    const [地图, 页面, 构建器] = await Promise.all([
      读取("src/features/platform/MetalProvinceMap.vue"),
      读取("src/features/situation-awareness/SituationAwarenessPage.vue"),
      读取("src/features/situation-awareness/channel-network.ts"),
    ]);
    expect(地图).toContain("创建渠道网络");
    expect(地图).toContain("CubicBezierCurve3");
    expect(地图).toContain("headquarters-primary");
    expect(地图).toContain("primary-secondary");
    expect(页面).toContain("渠道网络");
    expect(页面).toContain("一级渠道");
    expect(页面).toContain("二级渠道");
    expect(页面).toContain("未分级渠道");
    expect(页面).toContain("切换一级渠道");
    expect(构建器).toContain("构建全国渠道网络");
    expect(构建器).toContain("构建下钻渠道网络");
  });

  it("地图口径格式统一，区域经营只聚合四大区并提示未归属数据", async () => {
    const [页面, 地图] = await Promise.all([
      读取("src/features/situation-awareness/SituationAwarenessPage.vue"),
      读取("src/features/platform/MetalProvinceMap.vue"),
    ]);
    expect(页面).toContain("四大区名称");
    expect(页面).toContain("大东区");
    expect(页面).toContain("大南区");
    expect(页面).toContain("大北区");
    expect(页面).toContain("大西区");
    expect(页面).toContain("未归属大区");
    expect(页面).toContain("未归属省份");
    expect(页面).toContain("打开未归属弹窗");
    expect(页面).toContain("未归属省份渠道明细");
    expect(页面).toContain("未归属渠道列表");
    expect(页面).toContain("地图指标文本");
    expect(地图).toContain("指标文本");
  });

  it("下钻按地图口径展示渠道指标，业务趋势悬停显示客户、商机和订单明细", async () => {
    const [页面, 趋势面板] = await Promise.all([
      读取("src/features/situation-awareness/SituationAwarenessPage.vue"),
      读取("src/features/situation-awareness/BusinessTrendPanel.vue"),
    ]);
    expect(页面).toContain("metric: 地图模式.value");
    expect(页面).toContain("渠道口径文本");
    expect(页面).toContain("优先展示一级渠道");
    expect(趋势面板).toContain("趋势提示");
    expect(趋势面板).toContain("悬停点.opportunityCount");
    expect(趋势面板).toContain("悬停点.opportunityAmount");
    expect(趋势面板).toContain("悬停点.orderCount");
    expect(趋势面板).toContain("悬停点.confirmedOrderAmount");
  });

  it("业务趋势默认近 12 个月，支持近 30 天、自定义月份和区域下钻筛选", async () => {
    const 趋势面板 = await 读取("src/features/situation-awareness/BusinessTrendPanel.vue");
    expect(趋势面板).toContain("业务趋势");
    expect(趋势面板).toContain("近12个月");
    expect(趋势面板).toContain("近30天");
    expect(趋势面板).toContain("客户报备 / 有效商机 / 确认订单");
    expect(趋势面板).toContain("时间预设");
    expect(趋势面板).toContain("近3个月");
    expect(趋势面板).toContain("近6个月");
    expect(趋势面板).toContain("自定义");
    expect(趋势面板).toContain("开始月份");
    expect(趋势面板).toContain("结束月份");
    expect(趋势面板).toContain("选定大区");
    expect(趋势面板).toContain("选定省份");
    expect(趋势面板).toContain("四大区名称");
    expect(趋势面板).toContain("是否区管锁定");
    expect(趋势面板).toContain("峰值月份");
    expect(趋势面板).toContain("读取态势趋势");
    expect(趋势面板).toContain("padding: 8px 11px");
    expect(趋势面板).toContain("height: 112px");
  });

  it("订单中心累计成交金额与工作台共用成交订单状态", async () => {
    const 页面 = await 读取("src/features/order/OrderCenterPage.vue");
    const 状态文件 = await 读取("src/features/order/order-list-filter.ts");
    expect(页面).toContain('label: "累计成交金额"');
    expect(页面).toContain("成交订单状态.has");
    expect(状态文件).toContain("confirmed");
    expect(状态文件).toContain("processing");
    expect(状态文件).toContain("shipped");
    expect(状态文件).toContain("completed");
  });

  it("事件只展示业务摘要，不接入联系人字段", async () => {
    const 页面 = await 读取("src/features/situation-awareness/SituationAwarenessPage.vue");
    expect(页面).not.toContain("contact_phone");
    expect(页面).not.toContain("contact_email");
    expect(页面).not.toContain("联系人");
    expect(页面).not.toContain("联系电话");
  });

  it("三列按顶部对齐，地图自适应容器，区域表填满面板并保持滚动", async () => {
    const 页面 = await 读取("src/features/situation-awareness/SituationAwarenessPage.vue");
    expect(页面).toContain("align-items: start");
    expect(页面).toContain(".态势地图画布 :deep(.金属地图容器)");
    expect(页面).toContain("min-height: 26px");
    expect(页面).not.toContain("max-height: 132px");
    expect(页面).toContain("height: 370px");
    expect(页面).toContain("TOP 10 · 滚动");
    expect(页面).not.toContain("margin-top: auto");
  });

  it("不重复展示页面大标题，只保留紧凑视野和播放工具栏", async () => {
    const 页面 = await 读取("src/features/situation-awareness/SituationAwarenessPage.vue");
    expect(页面).not.toContain("联软渠道管理平台 / 经营态势");
    expect(页面).not.toContain("<h1>态势感知</h1>");
    expect(页面).toContain("当前视野");
    expect(页面).toContain("实时刷新中");
    expect(页面).toContain("全屏播放");
  });

  it("只读接口路径和分页参数保持稳定", async () => {
    const 客户端 = await 读取("src/api/situation-awareness-client.ts");
    expect(客户端).toContain("/api/stage9/situation-awareness");
    expect(客户端).toContain("/api/stage9/situation-awareness/trend");
    expect(客户端).toContain("/api/stage9/situation-awareness/events");
    expect(客户端).toContain("/api/stage9/situation-awareness/drilldown");
    expect(客户端).not.toContain("/api/stage9/situation-awareness/risks");
    expect(客户端).toContain('credentials: "include"');
  });
});
