import { 创建测试环境变量 } from "@lianruan/testing";
import request from "supertest";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import { 创建密码散列 } from "../src/auth-routes.js";
import type { 业务数据服务, 业务用户上下文, 当前业务用户 } from "../src/business-store.js";
import { 创建应用 } from "../src/index.js";
import { 创建线索数据服务, 关联商机阶段中文名称 } from "../src/lead-store.js";
import type { 收益数据服务 } from "../src/quote-profit-store.js";

const 密码散列 = 创建密码散列("LrCRM@2026!", Buffer.from("0123456789abcdef"));
const 登录用户 = [
  { username: "lead_super", displayName: "线索超管", roleName: "超级管理员" },
  { username: "lead_region", displayName: "线索区管", roleName: "区域管理员" },
  { username: "lead_partner", displayName: "线索渠道", roleName: "渠道管理员" },
];

const 测试环境 = 创建测试环境变量({
  DATABASE_URL: "",
  V3_DELIVERY_AUTH_ENABLED: "true",
  V3_DELIVERY_AUTH_COOKIE_SECURE: "false",
  V3_BUSINESS_LEGACY_IDENTITY_ENABLED: "false",
  V3_DELIVERY_AUTH_USERS_JSON: JSON.stringify(
    登录用户.map((用户) => ({
      ...用户,
      passwordHash: 密码散列,
      defaultPath: "/admin",
      allowedPaths: ["/admin", "/partner"],
    })),
  ),
});

function 构造上下文(用户: 当前业务用户 | null): 业务用户上下文 | null {
  if (!用户?.username) return null;
  if (用户.username === "lead_super") {
    return {
      userId: "11111111-1111-4111-8111-111111111111",
      externalUserId: "lead_super",
      username: "lead_super",
      displayName: "线索超管",
      roleCode: "superadmin",
      roleName: "超级管理员",
      dataScopeCode: "all",
      regionId: "",
      regionName: "",
      partnerIds: [],
      partnerExternalIds: [],
      partnerName: "",
      scopeBindings: [],
    };
  }
  if (用户.username === "lead_region") {
    return {
      userId: "22222222-2222-4222-8222-222222222222",
      externalUserId: "lead_region",
      username: "lead_region",
      displayName: "线索区管",
      roleCode: "region_manager",
      roleName: "区域管理员",
      dataScopeCode: "region",
      regionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      regionName: "江苏区域",
      partnerIds: [],
      partnerExternalIds: [],
      partnerName: "",
      scopeBindings: [],
    };
  }
  return {
    userId: "33333333-3333-4333-8333-333333333333",
    externalUserId: "lead_partner",
    username: "lead_partner",
    displayName: "线索渠道",
    roleCode: "partner_admin",
    roleName: "渠道管理员",
    dataScopeCode: "partner",
    regionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    regionName: "江苏区域",
    partnerIds: ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
    partnerExternalIds: ["P-001"],
    partnerName: "江苏测试渠道",
    scopeBindings: [],
  };
}

let 报备状态 = "pending";
let 最近报备输入: Record<string, unknown> | null = null;
const 业务服务 = {
  async 读取当前用户上下文(用户: 当前业务用户 | null) {
    return 构造上下文(用户);
  },
  async 创建报备(输入: Record<string, unknown>) {
    最近报备输入 = 输入;
    return {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      编号: "BB-lead_partner-20261127-0001",
      状态: 报备状态,
      状态名称: 报备状态 === "pending" ? "待审核" : "已驳回",
      创建时间: "2026-11-27T10:00:00.000Z",
      原始数据: 输入,
    };
  },
  async 更新报备(_id: string, 输入: Record<string, unknown>) {
    最近报备输入 = 输入;
    报备状态 = "pending";
    return {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      编号: "BB-lead_partner-20261127-0001",
      状态: "pending",
      状态名称: "待审核",
      创建时间: "2026-11-27T10:00:00.000Z",
      原始数据: 输入,
    };
  },
} as unknown as 业务数据服务;

function 创建测试应用() {
  return 创建应用({
    env: 测试环境,
    businessService: 业务服务,
    leadService: 创建线索数据服务({ businessService: 业务服务 }),
    quoteProfitService: { 关闭: async () => undefined } as unknown as 收益数据服务,
  });
}

async function 登录(agent: request.Agent, username: string): Promise<void> {
  await agent.post("/api/auth/login").send({ username, password: "LrCRM@2026!" }).expect(200);
}

function 合法线索(区域编号 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa") {
  return {
    leadName: "江苏某医院勒索事件线索",
    customer: "江苏某医院",
    regionId: 区域编号,
    leadType: "security_ransomware",
    source: "security_event",
    contact: "王主任",
    phone: "13800138000",
    requirement: "发生勒索事件，需要终端安全与数据恢复支持。",
  };
}

function 生成招投标导入文件(数据行: unknown[][]): Buffer {
  const 工作表 = XLSX.utils.aoa_to_sheet([
    [
      "数据来源",
      "公告类型",
      "开标时间",
      "原始公告链接",
      "发布时间",
      "招标人/采购单位",
      "地区",
      "项目名称",
      "公告标题",
      "类别",
    ],
    ...数据行,
  ]);
  const 工作簿 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(工作簿, 工作表, "招标公告");
  return XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("线索接口", () => {
  it("关联商机阶段只展示业务中文名，不透出后端编码", () => {
    expect(关联商机阶段中文名称("registered", "registered")).toBe("客户建联");
    expect(关联商机阶段中文名称("negotiation", null)).toBe("招投标");
    expect(关联商机阶段中文名称("70", "谈判")).toBe("谈判");
  });

  it("未登录访问线索列表返回 401", async () => {
    const res = await request(创建测试应用()).get("/api/leads").expect(401);
    expect(res.body.error.message).toContain("请先登录");
  });

  it("超级管理员可创建线索，渠道账号不能创建", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(渠道, "lead_partner");

    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);
    expect(创建.body.data.状态).toBe("pending_followup");
    expect(创建.body.data.标题).toBe("江苏某医院勒索事件线索");

    const 拒绝 = await 渠道.post("/api/leads").send(合法线索()).expect(403);
    expect(拒绝.body.error.message).toContain("超级管理员和区域管理员");
  });

  it("必填字段和联系电话格式会在服务端校验", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");

    const 缺少联系人 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), contact: "" })
      .expect(400);
    expect(缺少联系人.body.error.message).toContain("联系人");

    const 电话错误 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), phone: "123456789012" })
      .expect(400);
    expect(电话错误.body.error.message).toContain("联系电话格式");
  });

  it("渠道用户只看到本渠道线索，区管只看到本区域线索", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 区管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(区管, "lead_region");
    await 登录(渠道, "lead_partner");

    await 超管
      .post("/api/leads")
      .send({
        ...合法线索(),
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ownerUserId: "33333333-3333-4333-8333-333333333333",
      })
      .expect(200);
    await 超管
      .post("/api/leads")
      .send({ ...合法线索("dddddddd-dddd-4ddd-8ddd-dddddddddddd"), leadName: "其他区域线索" })
      .expect(200);

    const 区管列表 = await 区管.get("/api/leads?pageSize=20").expect(200);
    expect(区管列表.body.data.数据).toHaveLength(1);
    expect(区管列表.body.data.数据[0].标题).toBe("江苏某医院勒索事件线索");

    const 渠道列表 = await 渠道.get("/api/leads?pageSize=20").expect(200);
    expect(渠道列表.body.data.数据).toHaveLength(1);
    expect(渠道列表.body.data.数据[0].渠道编号).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  });

  it("线索分派渠道后，渠道员工申请认领并经审批前不能跟进", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(渠道, "lead_partner");

    const 创建 = await 超管
      .post("/api/leads")
      .send({
        ...合法线索(),
        leadName: "待渠道认领线索",
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      })
      .expect(200);
    const id = String(创建.body.data.id);
    expect(创建.body.data.认领状态).toBe("unclaimed");
    expect(创建.body.data.认领状态名称).toBe("待渠道认领");

    const 跟进拒绝 = await 渠道
      .post(`/api/leads/${id}/followups`)
      .send({ content: "渠道尚未认领时尝试跟进" })
      .expect(403);
    expect(跟进拒绝.body.error.message).toContain("申请认领");

    const 申请 = await 渠道.post(`/api/leads/${id}/claim`).send({}).expect(200);
    expect(申请.body.data.认领状态).toBe("pending");
    expect(申请.body.data.认领状态名称).toBe("待区管审批");
    expect(申请.body.data.认领申请人).toBe("线索渠道");
    expect(申请.body.data.认领申请人编号).toBe("33333333-3333-4333-8333-333333333333");

    const 重复申请 = await 渠道.post(`/api/leads/${id}/claim`).send({}).expect(409);
    expect(重复申请.body.error.message).toContain("待区管审批");

    const 撤销 = await 渠道.post(`/api/leads/${id}/claim/cancel`).send({}).expect(200);
    expect(撤销.body.data.认领状态).toBe("unclaimed");
    expect(撤销.body.data.认领申请人).toBe("");
  });

  it("本区域尚未分派的线索对渠道可见并可申请认领", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(渠道, "lead_partner");

    const 创建 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "区域待认领线索", 客户: "区域待认领客户" })
      .expect(200);
    const id = String(创建.body.data.id);
    expect(创建.body.data.渠道编号).toBe("");
    expect(创建.body.data.认领状态).toBe("unclaimed");
    expect(创建.body.data.认领状态名称).toBe("待渠道认领");

    const 详情 = await 渠道.get(`/api/leads/${id}`).expect(200);
    expect(详情.body.data.可操作.申请认领).toBe(true);

    const 申请 = await 渠道.post(`/api/leads/${id}/claim`).send({}).expect(200);
    expect(申请.body.data.认领状态).toBe("pending");
    expect(申请.body.data.渠道编号).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");

    const 撤销 = await 渠道.post(`/api/leads/${id}/claim/cancel`).send({}).expect(200);
    expect(撤销.body.data.认领状态).toBe("unclaimed");
    expect(撤销.body.data.渠道编号).toBe("");
  });

  it("非本区域尚未分派的线索渠道不可见也不能认领", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(渠道, "lead_partner");

    const 创建 = await 超管
      .post("/api/leads")
      .send({
        ...合法线索("dddddddd-dddd-4ddd-8ddd-dddddddddddd"),
        leadName: "外区域待认领线索",
      })
      .expect(200);
    const id = String(创建.body.data.id);

    await 渠道.get(`/api/leads/${id}`).expect(404);
    await 渠道.post(`/api/leads/${id}/claim`).send({}).expect(404);
    const 列表 = await 渠道.get("/api/leads?pageSize=50").expect(200);
    expect(列表.body.data.数据.some((项: { id: string }) => 项.id === id)).toBe(false);
  });

  it("内部管理员分派渠道并指定渠道负责人时直接完成归属", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");

    const 创建 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "待分派线索" })
      .expect(200);
    const id = String(创建.body.data.id);
    const 分派 = await 超管
      .post(`/api/leads/${id}/assign`)
      .send({
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ownerUserId: "33333333-3333-4333-8333-333333333333",
        reason: "渠道已线下确认承接客户",
      })
      .expect(200);

    expect(分派.body.data.渠道编号).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(分派.body.data.负责人编号).toBe("33333333-3333-4333-8333-333333333333");
    expect(分派.body.data.认领状态).toBe("approved");
    expect(分派.body.data.状态名称).toBe("已转合作伙伴");

    const 待跟进列表 = await 超管.get("/api/leads?status=pending_followup&pageSize=50").expect(200);
    expect(待跟进列表.body.data.数据.some((项: { id: string }) => 项.id === id)).toBe(false);

    const 已转合作伙伴 = await 超管
      .get("/api/leads?status=transferred_to_partner&pageSize=50")
      .expect(200);
    expect(已转合作伙伴.body.data.数据.some((项: { id: string }) => 项.id === id)).toBe(true);
    expect(已转合作伙伴.body.data.统计.已转合作伙伴).toBeGreaterThanOrEqual(1);

    const 全部线索 = await 超管.get("/api/leads?pageSize=50").expect(200);
    expect(全部线索.body.data.数据.some((项: { id: string }) => 项.id === id)).toBe(true);
  });

  it("跟进后状态变为跟进中，关闭和归档后不再出现在正常列表", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");

    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);
    const id = String(创建.body.data.id);
    const 跟进 = await 超管
      .post(`/api/leads/${id}/followups`)
      .send({ content: "已电话确认客户正在评估终端替换。" })
      .expect(200);
    expect(跟进.body.data.状态).toBe("following");
    expect(跟进.body.data.跟进记录[0].内容).toContain("终端替换");

    await 超管.post(`/api/leads/${id}/close`).send({ reason: "客户项目取消" }).expect(200);
    const 关闭后列表 = await 超管.get("/api/leads?pageSize=20").expect(200);
    expect(关闭后列表.body.data.数据.some((项: { id: string }) => 项.id === id)).toBe(false);

    const 第二 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "待归档线索" })
      .expect(200);
    await 超管
      .post(`/api/leads/${第二.body.data.id}/archive`)
      .send({ reason: "重复录入" })
      .expect(200);
    const 归档后列表 = await 超管.get("/api/leads?pageSize=20").expect(200);
    expect(
      归档后列表.body.data.数据.some((项: { id: string }) => 项.id === 第二.body.data.id),
    ).toBe(false);
  });

  it("线索可转客户报备，有效报备存在时重复转换返回 409", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");

    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);
    const id = String(创建.body.data.id);
    const 转换 = await 超管
      .post(`/api/leads/${id}/convert`)
      .send({ partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", remark: "请审核保护" })
      .expect(200);
    expect(转换.body.data.报备.状态).toBe("pending");
    expect(转换.body.data.线索.状态).toBe("converted");

    const 重复 = await 超管.post(`/api/leads/${id}/convert`).send({}).expect(409);
    expect(重复.body.error.message).toContain("不能重复提交");
  });

  it("线索转客户报备默认同时报备商机，并完整传入项目、端点范围和区管", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);

    最近报备输入 = null;
    const 转换 = await 超管
      .post(`/api/leads/${创建.body.data.id}/convert`)
      .send({
        hasOpportunity: true,
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ownerUserId: "33333333-3333-4333-8333-333333333333",
        projectName: "江苏某医院终端安全改造项目",
        endpointRange: "100~199",
        assignedRegionManagerUserId: "22222222-2222-4222-8222-222222222222",
        estimatedAmt: 680000,
        signDate: "2026-12-31",
        protectDays: 180,
      })
      .expect(200);

    expect(转换.body.data.线索.关联商机).toEqual([]);
    expect(最近报备输入).toMatchObject({
      hasOpportunity: true,
      partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      ownerUserId: "33333333-3333-4333-8333-333333333333",
      projectName: "江苏某医院终端安全改造项目",
      endpointRange: "100~199",
      assignedRegionManagerUserId: "22222222-2222-4222-8222-222222222222",
      estimatedAmt: "680000",
      signDate: "2026-12-31",
      protectDays: "180",
      leadId: 创建.body.data.id,
      leadNo: 创建.body.data.编号,
      fromLead: true,
    });
    expect(转换.body.data.线索.渠道编号).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(转换.body.data.线索.负责人编号).toBe("33333333-3333-4333-8333-333333333333");
  });

  it("内部账号转客户报备时必须选择归属渠道商", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);

    const 转换 = await 超管
      .post(`/api/leads/${创建.body.data.id}/convert`)
      .send({ hasOpportunity: false })
      .expect(400);
    expect(转换.body.error.message).toContain("归属渠道商");
  });

  it("归档只允许超级管理员", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 区管 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(区管, "lead_region");

    const 创建 = await 超管.post("/api/leads").send(合法线索()).expect(200);
    const 拒绝 = await 区管
      .post(`/api/leads/${创建.body.data.id}/archive`)
      .send({ reason: "区域管理员归档" })
      .expect(403);
    expect(拒绝.body.error.message).toContain("只有超级管理员");
  });

  it("线索企业画像字段可创建、回显并参与区域指标统计", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 创建 = await 超管
      .post("/api/leads")
      .send({
        ...合法线索(),
        leadName: "山东高价值线索",
        industry: "医疗",
        enterpriseScale: "1000-2000人",
        customerQualification: "事业单位",
        province: "山东省",
        city: "济南市",
        district: "历下区",
        pricingStrategy: "AI",
        securityDemandAmount: 100,
        keySignals: "高危端口|5985暴露|高\n数据泄露|核心数据外泄|高",
        tenderInfo: { 状态: "招标中", 标题: "终端安全采购项目", 编号: "ZB-001" },
        valueLevel: "low",
      })
      .expect(200);
    expect(创建.body.data.行业).toBe("医疗");
    expect(创建.body.data.企业规模).toBe("1000-2000人");
    expect(创建.body.data.关键信号).toHaveLength(2);
    expect(创建.body.data.招标信息.状态).toBe("招标中");
    expect(创建.body.data.价值等级名称).toBe("重点机会线索");
    expect(创建.body.data.原始数据.价值等级判定依据).toBe("手动新建线索固定高价值");

    await 超管
      .post("/api/leads")
      .send({
        ...合法线索(),
        leadName: "江苏手动新建线索",
        valueLevel: "low",
        province: "江苏省",
      })
      .expect(200);

    const 全部 = await 超管.get("/api/leads?pageSize=20").expect(200);
    expect(全部.body.data.统计.高价值).toBe(2);
    expect(全部.body.data.统计.中价值).toBe(0);
    expect(全部.body.data.统计.待派发).toBe(2);
    expect(全部.body.data.统计.已指派).toBe(0);

    // 指标与当前筛选、页签同口径，顶部数字必须与列表条目一致。
    const 区域筛选 = await 超管.get("/api/leads?province=山东&pageSize=20").expect(200);
    expect(区域筛选.body.data.统计.高价值).toBe(1);
    const 关键词筛选 = await 超管.get("/api/leads?keyword=不存在&pageSize=20").expect(200);
    expect(关键词筛选.body.data.统计.高价值).toBe(0);
    expect(关键词筛选.body.data.统计.总数).toBe(0);
    expect(关键词筛选.body.data.分页.总数).toBe(0);
    const 待跟进页签 = await 超管.get("/api/leads?status=pending_followup&pageSize=20").expect(200);
    expect(待跟进页签.body.data.统计.总数).toBe(待跟进页签.body.data.分页.总数);
  });

  it("线索转客户报备自动带入企业画像字段", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 创建 = await 超管
      .post("/api/leads")
      .send({
        ...合法线索(),
        industry: "医疗",
        enterpriseScale: "300-500人",
        customerQualification: "事业单位",
        province: "山东省",
        city: "济南市",
        district: "历下区",
      })
      .expect(200);
    最近报备输入 = null;
    await 超管
      .post(`/api/leads/${创建.body.data.id}/convert`)
      .send({ hasOpportunity: false, partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" })
      .expect(200);
    expect(最近报备输入).toMatchObject({
      industry: "医疗",
      enterpriseScale: "300-500人",
      customerQualification: "事业单位",
      province: "山东省",
      city: "济南市",
      district: "历下区",
      address: "山东省济南市历下区",
    });
  });

  it("批量派发线索按权限校验并返回成功条数", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 区管 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(区管, "lead_region");
    const 第一 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "批量一" })
      .expect(200);
    const 第二 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "批量二" })
      .expect(200);
    const 第三 = await 超管
      .post("/api/leads")
      .send({ ...合法线索("dddddddd-dddd-4ddd-8ddd-dddddddddddd"), leadName: "跨区域" })
      .expect(200);

    const 成功 = await 超管
      .post("/api/leads/batch/assign")
      .send({
        ids: [第一.body.data.id, 第二.body.data.id],
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        reason: "渠道批量承接",
      })
      .expect(200);
    expect(成功.body.data.成功).toBe(2);

    const 越权 = await 区管.post("/api/leads/batch/assign").send({
      ids: [第三.body.data.id],
      partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      reason: "尝试跨区域批量派发",
    });
    expect([403, 404]).toContain(越权.status);
  });

  it("线索导入支持预检和执行，错误行不写入", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 工作表 = XLSX.utils.aoa_to_sheet([
      [
        "线索名称*",
        "客户名称*",
        "所属区域*",
        "线索来源*",
        "联系人*",
        "联系电话*",
        "需求摘要*",
        "价值等级",
      ],
      [
        "导入有效线索",
        "导入客户甲",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "市场活动",
        "李经理",
        "13800138000",
        "需要终端安全方案",
        "high",
      ],
      [
        "导入错误线索",
        "",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "市场活动",
        "王经理",
        "13800138001",
        "缺少客户名称",
        "待定",
      ],
    ]);
    const 工作簿 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(工作簿, 工作表, "线索");
    const 文件 = XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const 预检 = await 超管
      .post("/api/leads/import/preview")
      .attach("file", 文件, "线索导入.xlsx")
      .expect(200);
    expect(预检.body.data.totalCount).toBe(2);
    expect(预检.body.data.validCount).toBe(1);
    expect(预检.body.data.errorCount).toBe(1);

    const 执行 = await 超管
      .post("/api/leads/import/execute")
      .attach("file", 文件, "线索导入.xlsx")
      .expect(200);
    expect(执行.body.data.success).toBe(1);
    expect(执行.body.data.failed).toBe(1);
    const 列表 = await 超管.get("/api/leads?pageSize=20").expect(200);
    const 导入线索 = 列表.body.data.数据.find((项: { 标题: string }) => 项.标题 === "导入有效线索");
    expect(导入线索).toBeTruthy();
    expect(导入线索.价值等级).toBe("medium");
  });

  it("漏扫来源固定高价值，批量导入默认中价值，人工可调整低价值", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    await 登录(超管, "lead_super");
    const 工作表 = XLSX.utils.aoa_to_sheet([
      [
        "线索名称",
        "客户名称",
        "所属区域",
        "线索来源",
        "联系人",
        "联系电话",
        "需求摘要",
        "价值等级",
      ],
      [
        "批量普通线索",
        "批量普通客户",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "市场活动",
        "",
        "",
        "需要终端安全方案",
        "high",
      ],
      [
        "漏扫发现线索",
        "漏扫客户",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "漏扫",
        "",
        "",
        "漏扫发现高风险资产",
        "low",
      ],
    ]);
    const 工作簿 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(工作簿, 工作表, "线索");
    const 文件 = XLSX.write(工作簿, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const 预检 = await 超管
      .post("/api/leads/import/preview")
      .attach("file", 文件, "线索导入.xlsx")
      .expect(200);
    expect(预检.body.data.validCount).toBe(2);

    const 执行 = await 超管
      .post("/api/leads/import/execute")
      .attach("file", 文件, "线索导入.xlsx")
      .expect(200);
    expect(执行.body.data.success).toBe(2);

    const 普通列表 = await 超管.get("/api/leads?pageSize=20&keyword=批量普通线索").expect(200);
    expect(普通列表.body.data.数据[0].价值等级).toBe("medium");
    expect(普通列表.body.data.数据[0].原始数据.价值等级判定依据).toBe("批量导入默认中价值");

    const 漏扫列表 = await 超管.get("/api/leads?pageSize=20&keyword=漏扫发现线索").expect(200);
    expect(漏扫列表.body.data.数据[0].价值等级).toBe("high");
    expect(漏扫列表.body.data.数据[0].原始数据.价值等级判定依据).toBe("漏扫来源固定高价值");

    const 手动创建 = await 超管
      .post("/api/leads")
      .send({ ...合法线索(), leadName: "手动新建线索", valueLevel: "medium" })
      .expect(200);
    expect(手动创建.body.data.价值等级).toBe("high");

    const 人工降级 = await 超管
      .put(`/api/leads/${手动创建.body.data.id}`)
      .send({ ...合法线索(), leadName: "手动新建线索", valueLevel: "low" })
      .expect(200);
    expect(人工降级.body.data.价值等级).toBe("low");
  });

  it("招投标导入允许联系人和电话为空，无法匹配区域时计入待补区域", async () => {
    const app = 创建测试应用();
    const 超管 = request.agent(app);
    const 渠道 = request.agent(app);
    await 登录(超管, "lead_super");
    await 登录(渠道, "lead_partner");
    const 文件 = 生成招投标导入文件([
      [
        "中国政府采购网",
        "招标公告",
        "2026-12-20 09:30",
        "https://example.com/tender/001",
        "2026-12-01",
        "北京某单位",
        "北京市朝阳区",
        "北京安全规划项目",
        "北京安全规划项目招标公告",
        "安全",
      ],
      [
        "中国政府采购网",
        "招标公告",
        "",
        "https://example.com/tender/002",
        "2026-12-01",
        "江苏某医院",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "江苏终端安全项目",
        "江苏终端安全项目公告",
        "安全",
      ],
    ]);

    const 预检 = await 超管
      .post("/api/leads/import/preview")
      .attach("file", 文件, "招投标信息采集数据.xlsx")
      .expect(200);
    expect(预检.body.data.mode).toBe("tender");
    expect(预检.body.data.totalCount).toBe(2);
    expect(预检.body.data.validCount).toBe(2);
    expect(预检.body.data.errorCount).toBe(0);
    expect(预检.body.data.regionEmptyCount).toBe(1);

    const 执行 = await 超管
      .post("/api/leads/import/execute")
      .attach("file", 文件, "招投标信息采集数据.xlsx")
      .expect(200);
    expect(执行.body.data.mode).toBe("tender");
    expect(执行.body.data.success).toBe(2);
    expect(执行.body.data.failed).toBe(0);
    expect(执行.body.data.regionEmptyCount).toBe(1);

    const 超管列表 = await 超管.get("/api/leads?pageSize=20&keyword=北京安全规划项目").expect(200);
    const 北京线索 = 超管列表.body.data.数据.find(
      (项: { 标题: string }) => 项.标题 === "北京安全规划项目",
    );
    expect(北京线索).toBeTruthy();
    expect(北京线索.区域).toBe("");
    expect(北京线索.联系人).toBe("");
    expect(北京线索.联系电话).toBe("");

    const 渠道列表 = await 渠道.get("/api/leads?pageSize=20&keyword=北京安全规划项目").expect(200);
    expect(渠道列表.body.data.数据).toEqual([]);

    const 分派 = await 超管
      .post(`/api/leads/${北京线索.id}/assign`)
      .send({
        partnerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        reason: "待补区域不能分派",
      })
      .expect(409);
    expect(分派.body.error.message).toContain("补齐线索所属区域");

    const 转报备 = await 超管.post(`/api/leads/${北京线索.id}/convert`).send({}).expect(409);
    expect(转报备.body.error.message).toContain("补齐线索所属区域");

    const 补齐区域 = await 超管
      .put(`/api/leads/${北京线索.id}`)
      .send({
        leadName: "北京安全规划项目",
        customer: "北京某单位",
        regionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        leadType: "tender",
        source: "tender_platform",
        contact: "",
        phone: "",
        requirement: "北京安全规划项目招标公告",
        province: "北京市",
        city: "北京市",
        district: "朝阳区",
      })
      .expect(200);
    expect(补齐区域.body.data.区域).toBeTruthy();
    expect(补齐区域.body.data.联系人).toBe("");
    expect(补齐区域.body.data.联系电话).toBe("");

    const 区管 = request.agent(app);
    await 登录(区管, "lead_region");
    const 区管列表 = await 区管.get("/api/leads?pageSize=20&keyword=北京安全规划项目").expect(200);
    expect(区管列表.body.data.数据).toHaveLength(1);
  });

  it("区域管理员不能导入待补区域线索", async () => {
    const app = 创建测试应用();
    const 区管 = request.agent(app);
    await 登录(区管, "lead_region");
    const 文件 = 生成招投标导入文件([
      [
        "中国政府采购网",
        "招标公告",
        "",
        "",
        "2026-12-01",
        "北京某单位",
        "北京市朝阳区",
        "北京安全规划项目",
        "北京安全规划项目公告",
        "安全",
      ],
    ]);

    const 预检 = await 区管
      .post("/api/leads/import/preview")
      .attach("file", 文件, "招投标信息采集数据.xlsx")
      .expect(200);
    expect(预检.body.data.validCount).toBe(0);
    expect(预检.body.data.errorCount).toBe(1);
    expect(预检.body.data.preview[0].errors.join("；")).toContain("区域管理员不能导入待补区域线索");

    const 执行 = await 区管
      .post("/api/leads/import/execute")
      .attach("file", 文件, "招投标信息采集数据.xlsx")
      .expect(200);
    expect(执行.body.data.success).toBe(0);
    expect(执行.body.data.failed).toBe(1);
  });
});
