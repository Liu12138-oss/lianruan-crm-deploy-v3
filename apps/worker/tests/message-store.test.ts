import { 读取应用配置 } from "@lianruan/config";
import { beforeEach, describe, expect, it, vi } from "vitest";

const 查询数据库 = vi.fn();

vi.mock("pg", () => ({
  Pool: class {
    public query = 查询数据库;
    public end = vi.fn();
  },
}));

import {
  查询报备待审批接收人,
  查询订单当前审批人,
  查询账号审批当前接收人,
  消息消费存储,
} from "../src/message-store.js";

function 创建测试配置() {
  return 读取应用配置({
    APP_ENV: "test",
    DATABASE_URL: "postgresql://test:test@127.0.0.1:5432/message_test",
  });
}

function 上海今天(): string {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Shanghai" }))
    .toISOString()
    .slice(0, 10);
}

function 加天数(日期: string, 天数: number): string {
  const 值 = new Date(`${日期}T00:00:00Z`);
  值.setUTCDate(值.getUTCDate() + 天数);
  return 值.toISOString().slice(0, 10);
}

describe("账号审批阶段接收人", () => {
  it("按审批阶段和渠道所属区域实时解析接收人", async () => {
    const 查询 = vi.fn().mockResolvedValue({
      rows: [{ user_id: "11111111-1111-1111-1111-111111111111" }],
    });
    const 客户端 = { query: 查询 } as unknown as Parameters<typeof 查询账号审批当前接收人>[0];

    await expect(
      查询账号审批当前接收人(客户端, "22222222-2222-2222-2222-222222222222"),
    ).resolves.toEqual(["11111111-1111-1111-1111-111111111111"]);

    const 语句 = String(查询.mock.calls[0]?.[0] || "");
    expect(语句).toContain("approval.extra_json->>'approvalStage'");
    expect(语句).toContain("role.role_code = 'region_manager'");
    expect(语句).toContain("user_account.region_id = partner.region_id");
    expect(语句).toContain("role.role_code = 'superadmin'");
  });
});

describe("订单审批接收人", () => {
  it("区管确认节点优先只解析审批主档指定的区管销售", async () => {
    const 查询 = vi.fn().mockResolvedValue({
      rows: [{ user_id: "00000000-0000-4000-8000-000000000031" }],
    });
    const 客户端 = { query: 查询 } as unknown as Parameters<typeof 查询订单当前审批人>[0];

    await expect(
      查询订单当前审批人(客户端, "00000000-0000-4000-8000-000000000032"),
    ).resolves.toEqual(["00000000-0000-4000-8000-000000000031"]);

    const 语句 = String(查询.mock.calls[0]?.[0] || "");
    expect(语句).toContain("approval.assignee_user_id");
    expect(语句).toContain("user_account.id = approval.assignee_user_id");
    expect(语句).toContain("approval.assignee_user_id IS NULL");
    expect(语句).toContain("approval.status_code = 'pending'");
    expect(查询.mock.calls[0]?.[1]).toEqual(["00000000-0000-4000-8000-000000000032", null]);
  });

  it("事件携带审批步骤时按事件本身回查审批记录，不串到后续待办节点", async () => {
    const 查询 = vi.fn().mockResolvedValue({
      rows: [{ user_id: "00000000-0000-4000-8000-000000000041" }],
    });
    const 客户端 = { query: 查询 } as unknown as Parameters<typeof 查询订单当前审批人>[0];

    await expect(
      查询订单当前审批人(客户端, "00000000-0000-4000-8000-000000000032", "primary_confirm"),
    ).resolves.toEqual(["00000000-0000-4000-8000-000000000041"]);

    const 语句 = String(查询.mock.calls[0]?.[0] || "");
    expect(语句).toContain("approval.extra_json->>'step' = $2::text");
    expect(语句).toContain("$2::text IS NULL AND approval.status_code = 'pending'");
    expect(查询.mock.calls[0]?.[1]).toEqual([
      "00000000-0000-4000-8000-000000000032",
      "primary_confirm",
    ]);
  });
});

describe("到期提醒规则扫描", () => {
  beforeEach(() => {
    查询数据库.mockReset();
  });

  it("存在规则记录时展开规则中的提前天数，不回退单一全局提前天数", async () => {
    const 用户甲 = "22222222-2222-2222-2222-222222222222";
    const 用户乙 = "33333333-3333-3333-3333-333333333333";
    查询数据库
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ count: "2" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            rule_code: "m3_registration_expiring",
            rule_name: "客户报备保护期到期",
            reminder_code: "crm.registration.expiring",
            aggregate_type: "registration",
            reminder_type: "expiry",
            advance_days: [30, 7, 1],
            dispatch_time: "00:00",
            workday_only: false,
            recipient_rule_json: { type: "business_owner" },
            channel_codes: ["in_app"],
            digest_window_minutes: 0,
            template_code: "m3_registration_expiring",
            data_source_code: "registration_expiring",
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            aggregate_id: "11111111-1111-1111-1111-111111111111",
            owner_user_id: 用户甲,
            region_id: null,
            partner_id: null,
            due_on: 加天数(上海今天(), 30),
          },
          {
            aggregate_id: "44444444-4444-4444-4444-444444444444",
            owner_user_id: 用户乙,
            region_id: null,
            partner_id: null,
            due_on: 加天数(上海今天(), 7),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ user_id: 用户甲 }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [{ user_id: 用户乙 }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const 存储 = new 消息消费存储(创建测试配置());

    await expect(存储.扫描并投递到期提醒(创建测试配置())).resolves.toEqual({
      scheduledCount: 2,
      notifiedCount: 0,
    });

    const 规则查询语句 = 查询数据库.mock.calls[2]?.[0] as string;
    expect(规则查询语句).toContain("FROM message.reminder_rules rule");
    expect(规则查询语句).toContain("WHERE rule.status_code = 'active'");
    const 登记语句 = 查询数据库.mock.calls[5]?.[0] as string;
    expect(登记语句).toContain("INSERT INTO message.reminder_schedules");
    expect(登记语句).toContain("rule_code, rule_name");
    expect(登记语句).toContain("ON CONFLICT (semantic_key) DO NOTHING");
    const 登记参数 = 查询数据库.mock.calls[5]?.[1] as unknown[];
    expect(登记参数[0]).toBe("m3_registration_expiring");
    expect(登记参数[1]).toBe("客户报备保护期到期");
  });

  it("规则表尚无任何记录时保留旧的全局提前天数兼容路径", async () => {
    查询数据库
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ count: "0" }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const 配置 = 创建测试配置();
    const 存储 = new 消息消费存储(配置);

    await expect(存储.扫描并投递到期提醒(配置)).resolves.toEqual({
      scheduledCount: 1,
      notifiedCount: 0,
    });

    const 兼容登记语句 = 查询数据库.mock.calls[2]?.[0] as string;
    expect(兼容登记语句).toContain("SELECT $1::integer AS advance_days");
    expect(兼容登记语句).not.toContain("message.reminder_rules rule");
  });

  it.each([
    { 未跟进天数: 8, 预期阈值: 7, 预期接收人: ["负责人"], 查管理员: false, 查区管: false },
    {
      未跟进天数: 20,
      预期阈值: 14,
      预期接收人: ["负责人", "管理员"],
      查管理员: true,
      查区管: false,
    },
    {
      未跟进天数: 40,
      预期阈值: 30,
      预期接收人: ["负责人", "管理员", "区管"],
      查管理员: true,
      查区管: true,
    },
  ])(
    "商机 $未跟进天数 天未跟进时按 $预期阈值 天阈值逐级升级",
    async ({ 未跟进天数, 预期阈值, 预期接收人, 查管理员, 查区管 }) => {
      const 负责人 = "11111111-1111-4111-8111-111111111111";
      const 管理员 = "22222222-2222-4222-8222-222222222222";
      const 区管 = "33333333-3333-4333-8333-333333333333";
      const 接收人编号映射: Record<string, string> = { 负责人, 管理员, 区管 };
      const 规则 = {
        rule_code: "m3_opportunity_inactivity",
        rule_name: "商机长期未跟进",
        reminder_code: "crm.opportunity.inactivity",
        aggregate_type: "opportunity",
        reminder_type: "inactivity",
        created_date: 加天数(上海今天(), -60),
        advance_days: [7, 14, 30],
        dispatch_time: "00:00",
        workday_only: false,
        recipient_rule_json: { type: "inactivity_escalation" },
        channel_codes: ["in_app"],
        digest_window_minutes: 0,
        template_code: "m3_opportunity_inactivity",
        data_source_code: "opportunity_inactivity",
      };
      const 聚合 = {
        aggregate_id: "44444444-4444-4444-8444-444444444444",
        owner_user_id: 负责人,
        partner_id: "55555555-5555-4555-8555-555555555555",
        region_id: "66666666-6666-4666-8666-666666666666",
        due_on: 加天数(上海今天(), -未跟进天数),
      };
      查询数据库.mockImplementation(async (语句: unknown) => {
        const SQL = String(语句);
        if (SQL.includes("to_regclass")) return { rows: [{ exists: true }] };
        if (SQL.includes("SELECT count(*)::text AS count")) return { rows: [{ count: "1" }] };
        if (SQL.includes("FROM message.reminder_rules rule")) return { rows: [规则] };
        if (SQL.includes("FROM 商机进展")) return { rows: [聚合] };
        if (SQL.includes("user_account.id = $1::uuid")) return { rows: [{ user_id: 负责人 }] };
        if (SQL.includes("member_role_code = 'partner_admin'")) {
          return { rows: [{ user_id: 管理员 }, { user_id: 负责人 }] };
        }
        if (SQL.includes("role.role_code = 'region_manager'")) {
          return { rows: [{ user_id: 区管 }, { user_id: 管理员 }] };
        }
        if (SQL.includes("INSERT INTO message.reminder_schedules")) {
          return { rowCount: 1, rows: [] };
        }
        if (SQL.includes("FROM message.reminder_schedules schedule")) return { rows: [] };
        return { rows: [] };
      });
      const 存储 = new 消息消费存储(创建测试配置());

      await expect(存储.扫描并投递到期提醒(创建测试配置())).resolves.toEqual({
        scheduledCount: 预期接收人.length,
        notifiedCount: 0,
      });

      const 登记调用 = 查询数据库.mock.calls.filter(([语句]) =>
        String(语句).includes("INSERT INTO message.reminder_schedules"),
      );
      expect(登记调用).toHaveLength(预期接收人.length);
      expect(new Set(登记调用.map(([, 参数]) => (参数 as unknown[])[5]))).toEqual(
        new Set(预期接收人.map((名称) => 接收人编号映射[名称])),
      );
      for (const [, 参数] of 登记调用) {
        const 实参 = 参数 as unknown[];
        expect(实参[0]).toBe("m3_opportunity_inactivity");
        expect(实参[1]).toBe("商机长期未跟进");
        expect(实参[7]).toBe(预期阈值);
      }
      const 是否查询管理员 = 查询数据库.mock.calls.some(([语句]) =>
        String(语句).includes("member_role_code = 'partner_admin'"),
      );
      const 是否查询区管 = 查询数据库.mock.calls.some(([语句]) =>
        String(语句).includes("role.role_code = 'region_manager'"),
      );
      expect(是否查询管理员).toBe(查管理员);
      expect(是否查询区管).toBe(查区管);
    },
  );

  it("商机未满 7 天不生成未跟进提醒计划", async () => {
    const 规则 = {
      rule_code: "m3_opportunity_inactivity",
      rule_name: "商机长期未跟进",
      reminder_code: "crm.opportunity.inactivity",
      aggregate_type: "opportunity",
      reminder_type: "inactivity",
      created_date: 加天数(上海今天(), -60),
      advance_days: [7, 14, 30],
      dispatch_time: "00:00",
      workday_only: false,
      recipient_rule_json: { type: "inactivity_escalation" },
      channel_codes: ["in_app"],
      digest_window_minutes: 0,
      template_code: "m3_opportunity_inactivity",
      data_source_code: "opportunity_inactivity",
    };
    const 聚合 = {
      aggregate_id: "44444444-4444-4444-8444-444444444444",
      owner_user_id: "11111111-1111-4111-8111-111111111111",
      partner_id: null,
      region_id: null,
      due_on: 加天数(上海今天(), -3),
    };
    查询数据库.mockImplementation(async (语句: unknown) => {
      const SQL = String(语句);
      if (SQL.includes("to_regclass")) return { rows: [{ exists: true }] };
      if (SQL.includes("SELECT count(*)::text AS count")) return { rows: [{ count: "1" }] };
      if (SQL.includes("FROM message.reminder_rules rule")) return { rows: [规则] };
      if (SQL.includes("FROM 商机进展")) return { rows: [聚合] };
      if (SQL.includes("FROM message.reminder_schedules schedule")) return { rows: [] };
      return { rows: [] };
    });
    const 存储 = new 消息消费存储(创建测试配置());

    await expect(存储.扫描并投递到期提醒(创建测试配置())).resolves.toEqual({
      scheduledCount: 0,
      notifiedCount: 0,
    });
    expect(
      查询数据库.mock.calls.some(([语句]) =>
        String(语句).includes("INSERT INTO message.reminder_schedules"),
      ),
    ).toBe(false);
  });

  it("规则启用前已经越过阈值的存量对象不集中补发", async () => {
    const 规则 = {
      rule_code: "m3_opportunity_inactivity",
      rule_name: "商机长期未跟进",
      reminder_code: "crm.opportunity.inactivity",
      aggregate_type: "opportunity",
      reminder_type: "inactivity",
      created_date: 上海今天(),
      advance_days: [7, 14, 30],
      dispatch_time: "00:00",
      workday_only: false,
      recipient_rule_json: { type: "inactivity_escalation" },
      channel_codes: ["in_app"],
      digest_window_minutes: 0,
      template_code: "m3_opportunity_inactivity",
      data_source_code: "opportunity_inactivity",
    };
    const 聚合 = {
      aggregate_id: "44444444-4444-4444-8444-444444444444",
      owner_user_id: "11111111-1111-4111-8111-111111111111",
      partner_id: null,
      region_id: null,
      due_on: 加天数(上海今天(), -20),
    };
    查询数据库.mockImplementation(async (语句: unknown) => {
      const SQL = String(语句);
      if (SQL.includes("to_regclass")) return { rows: [{ exists: true }] };
      if (SQL.includes("SELECT count(*)::text AS count")) return { rows: [{ count: "1" }] };
      if (SQL.includes("FROM message.reminder_rules rule")) return { rows: [规则] };
      if (SQL.includes("FROM 商机进展")) return { rows: [聚合] };
      if (SQL.includes("FROM message.reminder_schedules schedule")) return { rows: [] };
      return { rows: [] };
    });
    const 存储 = new 消息消费存储(创建测试配置());

    await expect(存储.扫描并投递到期提醒(创建测试配置())).resolves.toEqual({
      scheduledCount: 0,
      notifiedCount: 0,
    });
  });

  it("客户未跟进按关联商机与报备通过时间计算并升级到渠道管理员", async () => {
    const 负责人 = "11111111-1111-4111-8111-111111111111";
    const 管理员 = "22222222-2222-4222-8222-222222222222";
    const 规则 = {
      rule_code: "m3_registration_inactivity",
      rule_name: "客户长期未跟进",
      reminder_code: "crm.registration.inactivity",
      aggregate_type: "registration",
      reminder_type: "inactivity",
      created_date: 加天数(上海今天(), -60),
      advance_days: [7, 14, 30],
      dispatch_time: "00:00",
      workday_only: false,
      recipient_rule_json: { type: "inactivity_escalation" },
      channel_codes: ["in_app"],
      digest_window_minutes: 0,
      template_code: "m3_registration_inactivity",
      data_source_code: "registration_inactivity",
    };
    const 聚合 = {
      aggregate_id: "77777777-7777-4777-8777-777777777777",
      owner_user_id: 负责人,
      partner_id: "88888888-8888-4888-8888-888888888888",
      region_id: null,
      due_on: 加天数(上海今天(), -18),
    };
    查询数据库.mockImplementation(async (语句: unknown) => {
      const SQL = String(语句);
      if (SQL.includes("to_regclass")) return { rows: [{ exists: true }] };
      if (SQL.includes("SELECT count(*)::text AS count")) return { rows: [{ count: "1" }] };
      if (SQL.includes("FROM message.reminder_rules rule")) return { rows: [规则] };
      if (SQL.includes("FROM 客户进展")) return { rows: [聚合] };
      if (SQL.includes("user_account.id = $1::uuid")) return { rows: [{ user_id: 负责人 }] };
      if (SQL.includes("member_role_code = 'partner_admin'"))
        return { rows: [{ user_id: 管理员 }] };
      if (SQL.includes("INSERT INTO message.reminder_schedules")) return { rowCount: 1, rows: [] };
      if (SQL.includes("FROM message.reminder_schedules schedule")) return { rows: [] };
      return { rows: [] };
    });
    const 存储 = new 消息消费存储(创建测试配置());

    await expect(存储.扫描并投递到期提醒(创建测试配置())).resolves.toEqual({
      scheduledCount: 2,
      notifiedCount: 0,
    });
    const 扫描语句 = String(
      查询数据库.mock.calls.find(([语句]) => String(语句).includes("FROM 客户进展"))?.[0],
    );
    expect(扫描语句).toContain("registration.status_code IN ('approved', 'converted')");
    expect(扫描语句).toContain("registration.approved_at");
    expect(扫描语句).toContain("商机进展.customer_id = registration.customer_id");
    expect(扫描语句).toContain("opportunity_stage_history");
    expect(扫描语句).toContain("after_json->'changedFields'");
    const 登记调用 = 查询数据库.mock.calls.filter(([语句]) =>
      String(语句).includes("INSERT INTO message.reminder_schedules"),
    );
    for (const [, 参数] of 登记调用) {
      const 实参 = 参数 as unknown[];
      expect(实参[2]).toBe("crm.registration.inactivity");
      expect(实参[7]).toBe(14);
    }
  });

  it("未跟进提醒模板渲染最近进展日、未跟进天数和当前阈值", async () => {
    const 连接 = {
      query: vi.fn().mockImplementation((语句: unknown) => {
        const SQL = String(语句);
        if (SQL.includes("FROM message.templates")) return Promise.resolve({ rows: [] });
        if (SQL.includes("FROM message.reminder_templates")) {
          return Promise.resolve({
            rows: [
              {
                title_template: "商机【{{customer_name}}】已 {{inactive_days}} 天未跟进",
                body_template:
                  "最近一次有效进展为 {{last_progress_date}}，已连续 {{inactive_days}} 天未跟进，当前提醒级别为 {{threshold_days}} 天，预计金额 {{expected_amount}}。",
              },
            ],
          });
        }
        if (SQL.includes("FROM crm.opportunities opportunity")) {
          return Promise.resolve({
            rows: [
              {
                customer_name: "测试客户",
                business_no: "SJ-20261223-0001",
                expected_amount: "100000",
                partner_name: "测试渠道",
                submitter_name: "张三",
              },
            ],
          });
        }
        if (SQL.includes("INSERT INTO message.notifications")) {
          return Promise.resolve({
            rows: [{ id: "99999999-9999-4999-8999-999999999999" }],
          });
        }
        return Promise.resolve({ rows: [], rowCount: 1 });
      }),
      release: vi.fn(),
    };
    const 配置 = 创建测试配置();
    const 存储实例 = new 消息消费存储(配置);
    (存储实例 as unknown as { 数据库连接池: { connect(): Promise<typeof 连接> } }).数据库连接池 = {
      connect: vi.fn().mockResolvedValue(连接),
    };
    const 存储 = 存储实例 as unknown as {
      写入提醒通知组(...参数: unknown[]): Promise<void>;
    };

    await 存储.写入提醒通知组(
      [
        {
          id: "00000000-0000-4000-8000-000000000061",
          reminderCode: "crm.opportunity.inactivity",
          aggregateType: "opportunity",
          aggregateId: "00000000-0000-4000-8000-000000000062",
          recipientUserId: "00000000-0000-4000-8000-000000000063",
          templateCode: "m3_opportunity_inactivity",
          dueOn: 加天数(上海今天(), -20),
          advanceDays: 14,
          semanticKey: "未跟进提醒语义键",
          digestWindowMinutes: 0,
          dispatchAfter: "2026-12-23T01:00:00.000Z",
          channelCodes: ["in_app"],
        },
      ],
      配置,
    );

    const 通知调用 = 连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("INSERT INTO message.notifications"),
    );
    const 通知参数 = 通知调用?.[1] as unknown[];
    expect(通知参数[4]).toBe("商机【测试客户】已 20 天未跟进");
    expect(通知参数[5]).toContain("已连续 20 天未跟进");
    expect(通知参数[5]).toContain("当前提醒级别为 14 天");
    expect(通知参数[5]).toContain("预计金额 100000");
  });

  it("待投递查询携带当前尝试次数，用于生成可重试的队列任务编号", async () => {
    查询数据库.mockResolvedValueOnce({
      rows: [
        {
          delivery_id: "00000000-0000-4000-8000-000000000001",
          channel_code: "email",
          attempt_count: 2,
        },
      ],
    });
    const 存储 = new 消息消费存储(创建测试配置());

    await expect(存储.查询待入队外部投递(10)).resolves.toEqual([
      {
        deliveryId: "00000000-0000-4000-8000-000000000001",
        channelCode: "email",
        attemptNumber: 2,
      },
    ]);
    expect(查询数据库.mock.calls[0]?.[0]).toContain("attempt_count");
  });

  it("批量领取待消费事件时按候选创建时间和编号稳定返回", async () => {
    const 行集合 = [
      {
        consumption_id: "00000000-0000-4000-8000-000000000101",
        source_event_id: "00000000-0000-4000-8000-000000000201",
        event_code: "crm.registration.approved",
        aggregate_type: "registration",
        aggregate_id: "00000000-0000-4000-8000-000000000301",
        step: null,
      },
    ];
    const 连接 = { query: vi.fn().mockResolvedValue({ rows: 行集合 }) };
    const 存储 = new 消息消费存储(创建测试配置()) as unknown as {
      领取待消费事件(client: typeof 连接, 批量: number): Promise<typeof 行集合>;
    };

    await expect(存储.领取待消费事件(连接, 10)).resolves.toEqual([
      {
        consumptionId: "00000000-0000-4000-8000-000000000101",
        sourceEventId: "00000000-0000-4000-8000-000000000201",
        eventCode: "crm.registration.approved",
        aggregateType: "registration",
        aggregateId: "00000000-0000-4000-8000-000000000301",
        step: null,
      },
    ]);

    const [领取语句, 参数] = 连接.query.mock.calls[0] as [string, unknown[]];
    expect(领取语句).toContain("已领取 AS (");
    expect(领取语句).toContain("ORDER BY 候选.created_at, 候选.id");
    expect(参数).toEqual(["message.m1.in_app.v1", 10]);
  });

  it("领取订单审批事件时带出事件所属审批步骤", async () => {
    const 连接 = {
      query: vi.fn().mockResolvedValue({
        rows: [
          {
            consumption_id: "00000000-0000-4000-8000-000000000111",
            source_event_id: "00000000-0000-4000-8000-000000000211",
            event_code: "crm.order.approval.pending",
            aggregate_type: "order",
            aggregate_id: "00000000-0000-4000-8000-000000000311",
            step: "primary_confirm",
          },
        ],
      }),
    };
    const 存储 = new 消息消费存储(创建测试配置()) as unknown as {
      领取待消费事件(
        client: typeof 连接,
        批量: number,
      ): Promise<
        Array<{
          consumptionId: string;
          sourceEventId: string;
          eventCode: string;
          aggregateType: string;
          aggregateId: string;
          step: string | null;
        }>
      >;
    };

    await expect(存储.领取待消费事件(连接, 10)).resolves.toEqual([
      {
        consumptionId: "00000000-0000-4000-8000-000000000111",
        sourceEventId: "00000000-0000-4000-8000-000000000211",
        eventCode: "crm.order.approval.pending",
        aggregateType: "order",
        aggregateId: "00000000-0000-4000-8000-000000000311",
        step: "primary_confirm",
      },
    ]);

    const 领取语句 = String(连接.query.mock.calls[0]?.[0] || "");
    expect(领取语句).toContain("outbox.payload_json->>'step' AS step");
  });

  it("外部投递回写为 JSON 参数声明明确类型，避免 PostgreSQL 无法推断类型", async () => {
    const 连接 = {
      query: vi.fn().mockResolvedValue({}),
      release: vi.fn(),
    };
    const 存储 = new 消息消费存储(创建测试配置());
    (存储 as unknown as { 数据库连接池: { connect: () => Promise<typeof 连接> } }).数据库连接池 = {
      connect: vi.fn().mockResolvedValue(连接),
    };

    await 存储.记录外部投递结果(
      {
        deliveryId: "00000000-0000-4000-8000-000000000001",
        channelCode: "email",
        title: "测试",
        body: "测试正文",
        templateCode: "platform_test_email",
        attemptNumber: 1,
      },
      {
        statusCode: "success",
        retryable: false,
        providerCode: "smtp_generic",
        httpStatus: 250,
        summary: "SMTP 服务器已接受邮件。",
      },
    );

    const [更新语句, 参数] = 连接.query.mock.calls[1] as [string, unknown[]];
    expect(更新语句).toContain(
      "jsonb_build_object('providerCode', $4::text, 'httpStatus', $5::integer)",
    );
    expect(参数).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "success",
      null,
      "smtp_generic",
      250,
      "SMTP 服务器已接受邮件。",
    ]);
    expect(连接.query).toHaveBeenCalledWith("COMMIT");
    expect(连接.release).toHaveBeenCalledOnce();
  });

  it("正式事件的企微投递以页面开关为准，环境开关仅在页面无配置时兜底", async () => {
    const 连接 = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
    };
    const 配置 = 创建测试配置();
    const 存储 = new 消息消费存储(配置) as unknown as {
      写入事件投递事实(...参数: unknown[]): Promise<void>;
    };

    await 存储.写入事件投递事实(
      连接,
      {
        consumptionId: "00000000-0000-4000-8000-000000000031",
        sourceEventId: "00000000-0000-4000-8000-000000000032",
        eventCode: "iam.account.approval.pending",
        aggregateType: "approval",
        aggregateId: "00000000-0000-4000-8000-000000000033",
      },
      {
        subscriptionCode: "m1_account_approval_pending",
        templateCode: "m1_account_approval_pending",
        channelCodes: ["in_app", "wecom_app"],
        categoryCode: "todo",
        priorityCode: "strong",
        targetAction: "approve",
        recipientRule: "users",
        recipientScope: {},
        titleTemplate: "员工账号待审核",
        bodyTemplate: "员工账号待审核。",
      },
      "00000000-0000-4000-8000-000000000034",
      "00000000-0000-4000-8000-000000000035",
      配置,
    );

    const 企微调用 = 连接.query.mock.calls.find(([语句]) => String(语句).includes("'wecom_app'"));
    expect(企微调用).toBeDefined();
    const 企微语句 = String(企微调用?.[0]);
    expect(企微语句).toContain("FROM message.channel_accounts account");
    expect(企微语句).toContain("WHERE account.channel_code = 'wecom_app'");
    expect(企微语句).toContain("COALESCE(");
    expect(企微语句).toContain("$8::boolean");
    expect(企微语句).toContain("FROM iam.external_identities identity");
    expect(企微语句).toContain("preference.wecom_enabled");
    expect(企微语句).toContain("ON CONFLICT (deduplication_key) DO NOTHING");
    expect(企微调用?.[1]).toEqual([
      "00000000-0000-4000-8000-000000000035",
      "00000000-0000-4000-8000-000000000032",
      "00000000-0000-4000-8000-000000000034",
      "m1_account_approval_pending_wecom_app",
      1,
      "00000000-0000-4000-8000-000000000032",
      expect.any(String),
      false,
    ]);
  });

  it("到期提醒的企微投递同样以页面开关为准并保留身份与去重门禁", async () => {
    const 连接 = {
      query: vi.fn().mockImplementation((语句: unknown) => {
        const SQL = String(语句);
        if (SQL.includes("FROM message.templates")) {
          return Promise.resolve({
            rows: [{ title_template: "到期提醒", body_template: "请及时处理。" }],
          });
        }
        if (SQL.includes("INSERT INTO message.notifications")) {
          return Promise.resolve({
            rows: [{ id: "00000000-0000-4000-8000-000000000045" }],
          });
        }
        return Promise.resolve({ rows: [], rowCount: 1 });
      }),
      release: vi.fn(),
    };
    const 配置 = 创建测试配置();
    const 存储实例 = new 消息消费存储(配置);
    (存储实例 as unknown as { 数据库连接池: { connect(): Promise<typeof 连接> } }).数据库连接池 = {
      connect: vi.fn().mockResolvedValue(连接),
    };
    const 存储 = 存储实例 as unknown as {
      写入提醒通知组(...参数: unknown[]): Promise<void>;
    };

    await 存储.写入提醒通知组(
      [
        {
          id: "00000000-0000-4000-8000-000000000041",
          reminderCode: "crm.registration.expiring",
          aggregateType: "other",
          aggregateId: "00000000-0000-4000-8000-000000000042",
          recipientUserId: "00000000-0000-4000-8000-000000000043",
          templateCode: "m3_registration_expiring",
          dueOn: "2026-09-30",
          semanticKey: "到期提醒语义键",
          digestWindowMinutes: 0,
          dispatchAfter: "2026-09-10T00:00:00.000Z",
          channelCodes: ["in_app", "wecom_app"],
        },
      ],
      配置,
    );

    const 企微调用 = 连接.query.mock.calls.find(([语句]) => String(语句).includes("'wecom_app'"));
    expect(企微调用).toBeDefined();
    const 企微语句 = String(企微调用?.[0]);
    expect(企微语句).toContain("FROM message.channel_accounts account");
    expect(企微语句).toContain("WHERE account.channel_code = 'wecom_app'");
    expect(企微语句).toContain("COALESCE(");
    expect(企微语句).toContain("$6::boolean");
    expect(企微语句).toContain("FROM iam.external_identities identity");
    expect(企微语句).toContain("preference.wecom_enabled");
    expect(企微语句).toContain("ON CONFLICT (deduplication_key) DO NOTHING");
    expect((企微调用?.[1] as unknown[])?.at(-1)).toBe(false);
    expect(连接.query).toHaveBeenCalledWith("COMMIT");
    expect(连接.release).toHaveBeenCalledOnce();
    const 通知语句 = String(
      连接.query.mock.calls.find(([语句]) =>
        String(语句).includes("INSERT INTO message.notifications"),
      )?.[0],
    );
    expect(通知语句).toContain("preference.in_app_enabled");
    expect(通知语句).toContain("status_code, archived_at");
    const 站内投递语句 = String(
      连接.query.mock.calls.find(
        ([语句]) =>
          String(语句).includes("INSERT INTO message.deliveries") &&
          String(语句).includes("'in_app'"),
      )?.[0],
    );
    expect(站内投递语句).toContain("'ignored'");
  });

  it("客户报备提醒从受控渠道与账号关系取得渠道商和提报人", async () => {
    const 领取连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              consumption_id: "00000000-0000-4000-8000-000000000001",
              source_event_id: "00000000-0000-4000-8000-000000000002",
              event_code: "crm.registration.approval.pending",
              aggregate_type: "registration",
              aggregate_id: "00000000-0000-4000-8000-000000000003",
            },
          ],
        })
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 执行连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              category_code: "todo",
              priority_code: "strong",
              channel_codes: ["in_app"],
              recipient_rule_json: { type: "registration_pending_approver" },
              subscription_code: "m1_registration_approval_pending",
              template_code: "m1_registration_approval_pending",
              title_template: "客户报备待审批",
              body_template:
                "渠道商【{{partner_name}}】、提报人【{{submitter_name}}】。客户报备【{{customer_name}}】待您审批。",
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              customer_name: "验收客户",
              business_no: "BB-001",
              due_date: null,
              protect_days: null,
              partner_name: "联软渠道商",
              submitter_name: "湛怀玉",
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ region_id: "00000000-0000-4000-8000-000000000004" }] })
        .mockResolvedValueOnce({ rows: [{ user_id: "00000000-0000-4000-8000-000000000005" }] })
        .mockResolvedValueOnce({ rows: [{ id: "00000000-0000-4000-8000-000000000006" }] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 存储 = new 消息消费存储(创建测试配置());
    const 连接池 = {
      connect: vi.fn().mockResolvedValueOnce(领取连接).mockResolvedValueOnce(执行连接),
      query: vi.fn().mockResolvedValue({}),
    };
    (存储 as unknown as { 数据库连接池: typeof 连接池 }).数据库连接池 = 连接池;

    await expect(存储.处理一批站内消息(创建测试配置(), "2026-08-01T00:00:00Z", 10)).resolves.toBe(
      1,
    );
    const 释放顺序 = 领取连接.release.mock.invocationCallOrder[0];
    const 处理顺序 = 执行连接.query.mock.invocationCallOrder[0];
    expect(释放顺序).toBeDefined();
    expect(处理顺序).toBeDefined();
    expect(释放顺序!).toBeLessThan(处理顺序!);

    const 变量查询 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("FROM crm.registrations registration"),
    )?.[0] as string;
    expect(变量查询).toContain("LEFT JOIN channel.partners partner");
    expect(变量查询).toContain("LEFT JOIN iam.users submitter");
    const 通知写入参数 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("INSERT INTO message.notifications"),
    )?.[1] as unknown[];
    expect(通知写入参数).toContain(
      "渠道商【联软渠道商】、提报人【湛怀玉】。客户报备【验收客户】待您审批。",
    );
  });

  it("订单提醒按项目名称优先、商机名称兜底，并渲染订单号、渠道商和提交人", async () => {
    const 领取连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              consumption_id: "00000000-0000-4000-8000-000000000011",
              source_event_id: "00000000-0000-4000-8000-000000000012",
              event_code: "crm.order.confirmed",
              aggregate_type: "order",
              aggregate_id: "00000000-0000-4000-8000-000000000013",
            },
          ],
        })
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 执行连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              category_code: "business",
              priority_code: "normal",
              channel_codes: ["in_app"],
              recipient_rule_json: { type: "business_owner" },
              subscription_code: "m1_order_confirmed_in_app",
              template_code: "m1_order_confirmed",
              title_template: "订单确认完成",
              body_template:
                "订单确认完成。订单号：{{business_no}}；订单名称：{{order_name}}；订单渠道商：{{partner_name}}；提交人：{{submitter_name}}。",
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              customer_name: "验收客户",
              order_name: "项目名称优先",
              business_no: "DD-001",
              amount: "1000",
              partner_name: "联软渠道商",
              submitter_name: "湛怀玉",
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ user_id: "00000000-0000-4000-8000-000000000014" }] })
        .mockResolvedValueOnce({ rows: [{ id: "00000000-0000-4000-8000-000000000015" }] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 存储 = new 消息消费存储(创建测试配置());
    const 连接池 = {
      connect: vi.fn().mockResolvedValueOnce(领取连接).mockResolvedValueOnce(执行连接),
      query: vi.fn().mockResolvedValue({}),
    };
    (存储 as unknown as { 数据库连接池: typeof 连接池 }).数据库连接池 = 连接池;

    await expect(存储.处理一批站内消息(创建测试配置(), "2026-08-01T00:00:00Z", 10)).resolves.toBe(
      1,
    );

    const 变量查询 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("FROM crm.orders order_record"),
    )?.[0] as string;
    expect(变量查询).toContain("NULLIF(order_record.extra_json->>'projectName', '')");
    expect(变量查询).toContain("NULLIF(opportunity.extra_json->>'name', '')");
    expect(变量查询).toContain("'未填写订单名称'");
    const 通知写入参数 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("INSERT INTO message.notifications"),
    )?.[1] as unknown[];
    expect(通知写入参数).toContain(
      "订单确认完成。订单号：DD-001；订单名称：项目名称优先；订单渠道商：联软渠道商；提交人：湛怀玉。",
    );
  });

  it("账号审核待办按当前审批阶段解析接收人，并在页面启用企微后生成外部投递", async () => {
    const 领取连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              consumption_id: "00000000-0000-4000-8000-000000000021",
              source_event_id: "00000000-0000-4000-8000-000000000022",
              event_code: "iam.account.approval.pending",
              aggregate_type: "approval",
              aggregate_id: "00000000-0000-4000-8000-000000000023",
            },
          ],
        })
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 执行连接 = {
      query: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({
          rows: [
            {
              category_code: "todo",
              priority_code: "strong",
              channel_codes: ["in_app", "wecom_app"],
              recipient_rule_json: {
                type: "account_current_approver",
                scope: {},
              },
              subscription_code: "m1_account_approval_pending",
              template_code: "m1_account_approval_pending",
              title_template: "员工账号待审核",
              body_template:
                "员工账号待审核。员工姓名：{{target_name}}；渠道商名称：{{partner_name}}；提交人：{{submitter_name}}。",
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            { partner_name: "联软渠道商", submitter_name: "湛怀玉", target_name: "待审核员工" },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ user_id: "00000000-0000-4000-8000-000000000024" }] })
        .mockResolvedValueOnce({ rows: [{ id: "00000000-0000-4000-8000-000000000025" }] })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({}),
      release: vi.fn(),
    };
    const 存储 = new 消息消费存储(创建测试配置());
    const 连接池 = {
      connect: vi.fn().mockResolvedValueOnce(领取连接).mockResolvedValueOnce(执行连接),
      query: vi.fn().mockResolvedValue({}),
    };
    (存储 as unknown as { 数据库连接池: typeof 连接池 }).数据库连接池 = 连接池;

    await expect(存储.处理一批站内消息(创建测试配置(), "2026-08-01T00:00:00Z", 10)).resolves.toBe(
      1,
    );

    const 变量查询 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("FROM ops.approvals approval"),
    )?.[0] as string;
    expect(变量查询).toContain("LEFT JOIN channel.partners partner");
    expect(变量查询).toContain("LEFT JOIN iam.users submitter");
    const 阶段接收人查询 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("WITH 当前审批 AS"),
    );
    expect(阶段接收人查询).toBeDefined();
    expect(阶段接收人查询?.[1]).toEqual(["00000000-0000-4000-8000-000000000023"]);
    const 通知写入参数 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("INSERT INTO message.notifications"),
    )?.[1] as unknown[];
    expect(通知写入参数).toContain(
      "员工账号待审核。员工姓名：待审核员工；渠道商名称：联软渠道商；提交人：湛怀玉。",
    );
    const 企微投递调用 = 执行连接.query.mock.calls.find(([语句]) =>
      String(语句).includes("'wecom_app'"),
    );
    expect(企微投递调用).toBeDefined();
    expect((企微投递调用?.[1] as unknown[])?.at(-1)).toBe(false);
    const 通知写入语句 = String(
      执行连接.query.mock.calls.find(([语句]) =>
        String(语句).includes("INSERT INTO message.notifications"),
      )?.[0],
    );
    expect(通知写入语句).toContain("preference.in_app_enabled");
    const 站内投递语句 = String(
      执行连接.query.mock.calls.find(
        ([语句]) =>
          String(语句).includes("INSERT INTO message.deliveries") &&
          String(语句).includes("'in_app'"),
      )?.[0],
    );
    expect(站内投递语句).toContain("'ignored'");
  });
});

describe("客户报备待审批接收人", () => {
  beforeEach(() => {
    查询数据库.mockReset();
  });

  it("角色与指定用户取并集，并只保留启用账号", async () => {
    const client = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ region_id: "00000000-0000-4000-8000-000000000004" }] })
        .mockResolvedValueOnce({ rows: [{ user_id: "00000000-0000-4000-8000-000000000005" }] })
        .mockResolvedValueOnce({ rows: [{ user_id: "00000000-0000-4000-8000-000000000006" }] }),
    };

    await expect(
      查询报备待审批接收人(client as never, "00000000-0000-4000-8000-000000000003", {
        type: "roles",
        codes: ["superadmin", "region_manager"],
        userIds: ["00000000-0000-4000-8000-000000000006"],
      }),
    ).resolves.toEqual([
      "00000000-0000-4000-8000-000000000005",
      "00000000-0000-4000-8000-000000000006",
    ]);

    expect(client.query.mock.calls[1]?.[1]).toEqual([
      ["superadmin", "region_manager"],
      "00000000-0000-4000-8000-000000000004",
    ]);
    expect(client.query.mock.calls[2]?.[1]).toEqual([["00000000-0000-4000-8000-000000000006"]]);
  });
});
