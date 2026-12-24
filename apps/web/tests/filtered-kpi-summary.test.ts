import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("列表顶部指标口径", () => {
  it("客户、商机、订单、渠道和线索指标都跟随当前筛选与页签", async () => {
    const 文件列表 = await Promise.all([
      读取("src/features/customer/CustomerManagementPage.vue"),
      读取("src/features/opportunity/OpportunityCenterPage.vue"),
      读取("src/features/order/OrderCenterPage.vue"),
      读取("src/features/channel/ChannelListPage.vue"),
    ]);

    for (const 文件 of 文件列表) {
      expect(文件).toMatch(
        /const 指标 = computed<指标项\[\]>\(\(\) => \{\s*const 列表 = 过滤后列表\.value;/,
      );
    }

    // 线索页六项指标与当前列表同口径，顶部数字和页签条目必须一致。
    const 线索页 = await 读取("src/features/lead/LeadCenterPage.vue");
    expect(线索页).toContain("const 指标 = computed(() => {");
    expect(线索页).toContain("const 统计 = 当前统计.value;");
    expect(线索页).toContain("线索总量（当前筛选）");
    expect(线索页).toContain("当前筛选范围内的有效线索");
    expect(线索页).toContain("共 {{ 总条数 }} 条（{{ 当前标签 }}）");
    expect(线索页).toContain("交叉统计，不参与合计");
    expect(线索页).toContain("手动新建和漏扫来源");
    expect(线索页).toContain("重点机会线索");
    expect(线索页).toContain("培育跟进线索");
    expect(线索页).toContain("批量导入默认培育跟进线索");
    expect(线索页).not.toContain("价值等级规则待确定");
  });

  it("渠道成员总数也随当前渠道筛选结果汇总", async () => {
    const 渠道页 = await 读取("src/features/channel/ChannelListPage.vue");

    expect(渠道页).toContain(
      "过滤后列表.value.reduce((合计, row) => 合计 + 成员列表(row).length, 0)",
    );
  });

  it("通用渠道报表显式开启筛选口径，账号管理等其他通用模块保持原口径", async () => {
    const [通用页, 渠道报表页, 账号页] = await Promise.all([
      读取("src/features/common/GenericWarModulePage.vue"),
      读取("src/features/channel/PartnerReportPage.vue"),
      读取("src/features/platform/AccountManagePage.vue"),
    ]);

    expect(通用页).toContain("指标按筛选结果?: boolean");
    expect(通用页).toContain("属性.配置.指标按筛选结果 ? 过滤后列表.value : 列表.value");
    expect(渠道报表页).toContain("指标按筛选结果: true");
    expect(账号页).not.toContain("指标按筛选结果: true");
  });
});
