import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("四个业务页面快捷筛选接入", () => {
  it("商机、订单、客户、渠道都接入公共快捷筛选组件和独立画板行", async () => {
    const 文件列表 = await Promise.all([
      读取("src/features/opportunity/OpportunityCenterPage.vue"),
      读取("src/features/order/OrderCenterPage.vue"),
      读取("src/features/customer/CustomerManagementPage.vue"),
      读取("src/features/channel/ChannelListPage.vue"),
    ]);

    for (const 文件 of 文件列表) {
      expect(文件).toContain("import WarQuickFilter");
      expect(文件).toContain("<WarQuickFilter");
      expect(文件).toContain("含快捷筛选");
      expect(文件).toContain('v-model:搜索词="搜索词"');
      expect(文件).toContain("搜索占位=");
      expect(文件).toContain("仅列表");
      expect(文件).toContain(':页签="标签列表"');
      expect(文件).toContain(':当前页签="当前标签"');
      expect(文件).toContain('@切换页签="当前标签 = $event"');
      expect(文件).not.toContain("#list-tools");
      expect(文件).not.toContain(':tabs="标签列表"');
      expect(文件).not.toContain("@切换标签");
      expect(文件).toMatch(/function 重置快捷筛选\(\): void \{\s*搜索词\.value = "";/);
    }
  });

  it("快捷筛选默认条件全部，不改变原有列表和指标口径", async () => {
    const [商机页, 订单页, 客户页, 渠道页] = await Promise.all([
      读取("src/features/opportunity/OpportunityCenterPage.vue"),
      读取("src/features/order/OrderCenterPage.vue"),
      读取("src/features/customer/CustomerManagementPage.vue"),
      读取("src/features/channel/ChannelListPage.vue"),
    ]);

    expect(商机页).toContain('const 快捷负责人 = ref("全部负责人")');
    expect(商机页).toContain('const 快捷时间范围 = ref<快捷时间范围值>("all")');
    expect(订单页).toContain('const 快捷订单阶段 = ref("all")');
    expect(客户页).toContain('const 快捷客户阶段 = ref("all")');
    expect(客户页).not.toContain("客户等级");
    expect(渠道页).toContain('const 快捷大区 = ref("all")');
    expect((渠道页.match(/更多条件: true/g) || []).length).toBe(2);
  });

  it("列表头只展示列表，页签和排序/高级搜索迁入快捷筛选", async () => {
    const [商机页, 订单页, 客户页, 渠道页] = await Promise.all([
      读取("src/features/opportunity/OpportunityCenterPage.vue"),
      读取("src/features/order/OrderCenterPage.vue"),
      读取("src/features/customer/CustomerManagementPage.vue"),
      读取("src/features/channel/ChannelListPage.vue"),
    ]);

    expect(客户页).toContain("<template #工具>");
    expect(客户页).toContain('class="快捷排序"');
    expect(订单页).toContain("<template #工具>");
    expect(订单页).toContain('class="快捷排序"');
    expect(订单页).toContain("搜索客户名称、订单编号、渠道商或报价单");
    expect(订单页).toContain("注册当前列表导出(导出当前订单)");
    expect(订单页).toContain("注销当前列表导出(导出当前订单)");
    expect(商机页).toContain("<template #工具>");
    expect(商机页).toContain("商机高级搜索按钮");
    expect(商机页).toMatch(/键: "商机阶段"[\s\S]{0,80}整行: true/);
    expect(订单页).toMatch(/键: "订单条件"[\s\S]{0,80}整行: true/);
    expect(渠道页).toContain("仅列表");
  });

  it("渠道业务能力筛选读取行级摘要和技术服务商字段", async () => {
    const 渠道页 = await 读取("src/features/channel/ChannelListPage.vue");

    expect(渠道页).toContain("function 行技术服务商类型");
    expect(渠道页).toContain("行当年客单价");
    expect(渠道页).toContain("行当年成交订单数");
    expect(渠道页).toContain("有效证书数(row) > 0");
  });
});
