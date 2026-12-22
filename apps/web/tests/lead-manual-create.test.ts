import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("线索手动创建与真实页面接入", () => {
  it("管理端提供新建、编辑路由，渠道端提供只读线索入口", async () => {
    const 路由 = await 读取("src/router/index.ts");

    expect(路由).toContain('path: "leads/new"');
    expect(路由).toContain('path: "leads/:id/edit"');
    expect(路由).toContain('name: "渠道线索查看"');
    expect(路由).toContain('允许角色: ["partner"]');
  });

  it("管理端和渠道端顶栏入口不会丢失", async () => {
    const 管理布局 = await 读取("src/layouts/AdminLayout.vue");
    const 渠道布局 = await 读取("src/layouts/PartnerLayout.vue");

    expect(管理布局).toContain('目标: "/admin/leads/new"');
    expect(渠道布局).toContain('<RouterLink to="/partner/leads">线索查看</RouterLink>');
    // 渠道员工需要在一级导航直接看到线索入口，才能申请认领并等待区管审批。
    expect(渠道布局).toContain('{ 名称: "线索管理", 路径: "/partner/leads" }');
  });

  it("线索列表已切换正式接口并覆盖筛选与后续动作", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(页面).toContain("查询线索列表");
    expect(页面).toContain("查询线索详情");
    expect(页面).not.toContain("演示数据");
    expect(页面).toContain("线索类型");
    expect(页面).toContain("线索来源");
    expect(页面).toContain("所属区域");
    expect(页面).toContain("记录跟进");
    expect(页面).toContain("转为客户报备");
    expect(页面).toContain("同时报备商机");
    expect(页面).toContain("预计端点范围");
    expect(页面).toContain("区管销售");
    expect(页面).toContain("关联商机");
    expect(页面).toContain("关闭线索");
    expect(页面).toContain("归档线索");
    expect(页面).toContain('class="弹窗底部操作"');
    expect(页面).toContain('class="线索操作按钮 主操作"');
    expect(页面).toContain('class="线索操作按钮"');
    expect(页面).toContain(':disabled="操作中"');
    expect(页面).toContain('class="线索表单弹窗"');
    expect(页面).toContain("max-height: calc(100vh - 32px)");
  });

  it("线索详情使用居中弹窗而不是右侧抽屉", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(页面).toContain('class="线索详情弹窗"');
    expect(页面).toContain('width="1100px"');
    expect(页面).toContain("align-center");
    expect(页面).toContain('class="线索详情壳"');
    expect(页面).toContain('class="线索详情主体"');
    expect(页面).toContain('class="线索详情底栏"');
    expect(页面).not.toContain("<el-drawer");
  });

  it("商机档案提供来源线索回链，线索页支持按选中编号打开详情", async () => {
    const 商机页面 = await 读取("src/features/opportunity/OpportunityCenterPage.vue");
    const 线索页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(商机页面).toContain("来源线索档案路径");
    expect(商机页面).toContain("sourceLeadId");
    expect(线索页面).toContain("路由.query.selected");
    expect(线索页面).toContain("商机档案路径");
  });

  it("新建表单包含约定必填字段和全部线索类型", async () => {
    const 表单 = await 读取("src/features/lead/LeadCreatePage.vue");
    const 客户端 = await 读取("src/api/lead-client.ts");

    for (const 字段 of [
      "线索名称",
      "客户名称",
      "所属区域",
      "线索来源",
      "联系人",
      "联系电话",
      "需求摘要",
    ]) {
      expect(表单).toContain(字段);
    }
    expect(客户端).toContain("普通销售线索");
    expect(客户端).toContain("招投标线索");
    expect(客户端).toContain("勒索事件");
    expect(客户端).toContain("泄密事件");
    expect(客户端).toContain("其他安全事件");
  });

  it("线索页面支持分派渠道、渠道认领和撤销申请，审批中心展示认领信息", async () => {
    const 线索页面 = await 读取("src/features/lead/LeadCenterPage.vue");
    const 审批页面 = await 读取("src/features/approval/ApprovalCenterPage.vue");
    const 客户端 = await 读取("src/api/lead-client.ts");

    expect(客户端).toContain("分派线索");
    expect(客户端).toContain("申请认领线索");
    expect(客户端).toContain("撤销认领线索");
    expect(线索页面).toContain("分派渠道");
    expect(线索页面).toContain("申请转为我的线索");
    expect(线索页面).toContain("撤销认领申请");
    expect(线索页面).toContain("认领驳回原因");
    expect(线索页面).toContain("所属区管审批通过后才能跟进和转客户报备");
    // 分派负责人必须传账号 UUID，不能把成员编号直接交给数据库 uuid 字段。
    expect(线索页面).toContain("成员.accountUserId || 成员.id");
    // 转客户报备时必须同步选择归属渠道商与渠道负责人。
    expect(线索页面).toContain("转报备表单.partnerId");
    expect(线索页面).toContain("转报备表单.ownerUserId");
    expect(线索页面).toContain("请选择客户报备归属渠道商");
    // 本区域尚未分派渠道的线索允许渠道申请认领。
    expect(线索页面).toContain("该线索属于本区域且尚未分派渠道");
    // 最近动态只展示业务中文，不能把后端动作编码直接暴露给普通用户。
    expect(线索页面).toContain('"lead.claim_requested": "申请认领线索"');
    expect(线索页面).toContain('动作名称[项.动作] || "业务操作"');
    expect(审批页面).toContain("线索认领信息");
    expect(审批页面).toContain("通过认领");
    // 审批列表只给业务入口，不直接展示审批记录 UUID。
    expect(审批页面).toContain("查看审批详情");
    expect(审批页面).not.toContain("<span>审批记录编号</span>");
  });

  it("线索列表默认只展示待跟进，并可通过状态标签查看已转合作伙伴", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(页面).toContain('const 当前标签 = ref("待跟进")');
    expect(页面).toContain(
      'const 标签列表 = ["待跟进", "已转合作伙伴", "全部线索", "已转客户报备"]',
    );
    expect(页面).toContain('已转合作伙伴: "transferred_to_partner"');
    expect(页面).toContain('v-for="标签 in 标签列表"');
    expect(页面).toContain("{{ 标签 }}");
    // 列表卡片右上角不再展示状态标签。
    expect(页面).not.toContain(':badge="列表状态文案(线索)"');
    expect(页面).not.toContain(':tone="列表状态色调(线索)"');
    expect(页面).toContain('if (预选线索) 当前标签.value = "全部线索"');
  });

  it("招投标导入提示待补区域，空联系人和空区域有明确占位", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(页面).toContain("支持标准线索模板和招投标采集表");
    expect(页面).toContain("地区无法匹配时留空，后续在编辑线索中补齐区域");
    expect(页面).toContain("导入预检.regionEmptyCount");
    expect(页面).toContain("导入结果.regionEmptyCount");
    expect(页面).toContain('联系人 || "待补充"');
    expect(页面).toContain('联系电话 || "待补充"');
    expect(页面).toContain("待补区域（${省市县}）");
  });

  it("招投标线索补齐区域时允许联系人和电话为空，详情统一展示待补区域", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");
    const 表单 = await 读取("src/features/lead/LeadCreatePage.vue");

    expect(页面).toContain("所属区域</span><strong>{{ 区域展示(当前线索) }}</strong>");
    expect(表单).toContain('const 是招投标线索 = computed(() => 表单.线索类型 === "tender")');
    expect(表单).toContain("if (!是招投标线索.value && !表单.联系人.trim())");
    expect(表单).toContain("if (!是招投标线索.value && !表单.联系电话.trim())");
    expect(表单).toContain("可留空，后续补充");
  });

  it("线索派发候选包含未分级渠道并明确标注等级", async () => {
    const 页面 = await 读取("src/features/lead/LeadCenterPage.vue");

    expect(页面).toContain("includeUnclassifiedPartners: true");
    expect(页面).toContain("unclassifiedPartners");
    expect(页面).toContain('return "未分级"');
    expect(页面).toContain("渠道等级展示(渠道)");
  });
});
