import http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { 内部Crm客户端, 内部Crm错误 } from "../src/internal-crm-client.js";

interface 模拟响应配置 {
  允许登录?: boolean;
  客户列表?: Array<Record<string, unknown>>;
  商机列表?: Array<Record<string, unknown>>;
  创建客户返回错误?: boolean;
  目录用户页?: Array<Array<Record<string, unknown>>>;
  部门树?: Array<Record<string, unknown>>;
  部门用户?: Record<string, Array<Record<string, unknown>>>;
}

interface 收到请求 {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

const 服务器列表: http.Server[] = [];

afterEach(async () => {
  await Promise.all(
    服务器列表.splice(0).map(
      (服务器) =>
        new Promise<void>((resolve) => {
          服务器.close(() => resolve());
        }),
    ),
  );
});

async function 启动模拟内部Crm(配置: 模拟响应配置 = {}): Promise<{
  baseUrl: string;
  请求列表: 收到请求[];
}> {
  const 请求列表: 收到请求[] = [];
  let 已登录 = false;
  const 服务器 = http.createServer((req, res) => {
    const 分片: Buffer[] = [];
    req.on("data", (分片数据) => 分片.push(Buffer.from(分片数据)));
    req.on("end", () => {
      const body = Buffer.concat(分片).toString("utf8");
      const 路径 = req.url || "/";
      const 请求路径 = 路径.split("?")[0];
      请求列表.push({
        method: req.method || "GET",
        path: 路径,
        headers: req.headers,
        body,
      });

      if (请求路径 === "/users/sign_in" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Set-Cookie", "pre_session=1; Path=/; HttpOnly");
        res.end('<form><input name="authenticity_token" value="login-token" /></form>');
        return;
      }

      if (请求路径 === "/users/sign_in" && req.method === "POST") {
        const 表单 = new URLSearchParams(body);
        if (配置.允许登录 === false || 表单.get("user[login]") !== "integration") {
          res.statusCode = 302;
          res.setHeader("Location", "/users/sign_in");
          res.end();
          return;
        }
        已登录 = true;
        res.statusCode = 302;
        res.setHeader("Set-Cookie", "_session=valid; Path=/; HttpOnly");
        res.setHeader("Location", "/customers");
        res.end();
        return;
      }

      if (请求路径 === "/customers" && req.method === "GET") {
        if (!String(req.headers.cookie || "").includes("_session=valid")) {
          res.statusCode = 302;
          res.setHeader("Location", "/users/sign_in");
          res.end();
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end('<meta name="csrf-token" content="csrf-token" />');
        return;
      }

      if (!已登录 || !String(req.headers.cookie || "").includes("_session=valid")) {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ message: "登录态失效" }));
        return;
      }

      if (请求路径 === "/api/customers" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ customers: 配置.客户列表 || [] }));
        return;
      }

      if (请求路径 === "/api/users" && req.method === "GET") {
        const 查询 = new URL(路径, "http://127.0.0.1");
        const 页码 = Number(查询.searchParams.get("page") || "1");
        const 用户页 = 配置.目录用户页 || [];
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            total_count: 用户页.reduce((合计, 当前) => 合计 + 当前.length, 0),
            total_pages: 用户页.length,
            current_page: 页码,
            per_page: 200,
            models: 用户页[页码 - 1] || [],
          }),
        );
        return;
      }

      if (请求路径 === "/api/departments/tree" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(配置.部门树 || []));
        return;
      }

      const 部门用户匹配 = (请求路径 || "").match(/^\/api\/departments\/(\d+)\/users$/);
      if (部门用户匹配 && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(配置.部门用户?.[部门用户匹配[1] || ""] || []));
        return;
      }

      if (请求路径 === "/api/customers/selector" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ models: 配置.客户列表 || [] }));
        return;
      }

      if (请求路径 === "/api/customers/1142388" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ data: { id: "1142388", approve_status: "approved" } }));
        return;
      }

      if (请求路径 === "/api/customers" && req.method === "POST") {
        if (req.headers["x-csrf-token"] !== "csrf-token") {
          res.statusCode = 422;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ message: "CSRF 校验失败" }));
          return;
        }
        if (配置.创建客户返回错误) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ code: "1", message: "内部字段校验失败" }));
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ code: 0, data: { id: "1142388", approve_status: "applying" } }));
        return;
      }

      if (请求路径 === "/api/opportunities" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ opportunities: 配置.商机列表 || [] }));
        return;
      }

      if (请求路径 === "/api/opportunities/selector" && req.method === "GET") {
        res.statusCode = 404;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ message: "接口不存在" }));
        return;
      }

      if (请求路径 === "/api/opportunities" && req.method === "POST") {
        if (req.headers["x-csrf-token"] !== "csrf-token") {
          res.statusCode = 422;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ message: "CSRF 校验失败" }));
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ code: 0, data: { id: "72350", approve_status: "approved" } }));
        return;
      }

      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ message: "接口不存在" }));
    });
  });
  服务器列表.push(服务器);
  await new Promise<void>((resolve) => 服务器.listen(0, "127.0.0.1", resolve));
  const 地址 = 服务器.address();
  if (!地址 || typeof 地址 === "string") throw new Error("模拟内部 CRM 未取得端口。");
  return { baseUrl: `http://127.0.0.1:${地址.port}`, 请求列表 };
}

describe("内部 CRM Web 接口适配器", () => {
  it("完成登录、CSRF、Cookie 会话、写客户、写商机和回读客户状态", async () => {
    const { baseUrl, 请求列表 } = await 启动模拟内部Crm();
    const 客户端 = new 内部Crm客户端({
      baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });

    const 客户查找 = await 客户端.查找客户("测试客户", "[V3CRM:customer:1]", "91440101TEST");
    expect(客户查找).toEqual({ foundId: "", lookupCompleted: true });

    const 客户表单 = new URLSearchParams({
      "customer[name]": "测试客户",
      "customer[approve_status]": "applying",
    });
    const 客户 = await 客户端.创建客户(客户表单);
    expect(客户).toEqual({ id: "1142388", approveStatus: "applying" });

    const 状态 = await 客户端.查询客户状态("1142388");
    expect(状态).toEqual({ id: "1142388", approveStatus: "approved" });

    const 商机查找 = await 客户端.查找商机("测试商机", "1142388", "[V3CRM:opportunity:1]");
    expect(商机查找).toEqual({ foundId: "", lookupCompleted: true });

    const 商机表单 = new URLSearchParams({
      "opportunity[title]": "测试商机",
      "opportunity[customer_id]": "1142388",
    });
    const 商机 = await 客户端.创建商机(商机表单);
    expect(商机).toEqual({ id: "72350", approveStatus: "approved" });

    const 登录请求 = 请求列表.find(
      (请求) => 请求.method === "POST" && 请求.path === "/users/sign_in",
    );
    expect(登录请求?.body).toContain("authenticity_token=login-token");
    expect(登录请求?.body).toContain("user%5Blogin%5D=integration");

    const 客户创建请求 = 请求列表.find(
      (请求) => 请求.method === "POST" && 请求.path === "/api/customers",
    );
    expect(客户创建请求?.headers["x-csrf-token"]).toBe("csrf-token");
    expect(String(客户创建请求?.headers.cookie || "")).toContain("_session=valid");
    expect(客户创建请求?.body).toContain("customer%5Bname%5D=");

    const 商机创建请求 = 请求列表.find(
      (请求) => 请求.method === "POST" && 请求.path === "/api/opportunities",
    );
    expect(商机创建请求?.headers["x-csrf-token"]).toBe("csrf-token");
    expect(String(商机创建请求?.headers.cookie || "")).toContain("_session=valid");
  });

  it("客户按同步标记或名称加信用代码识别已有记录，商机按名称加客户编号识别", async () => {
    const 标记客户 = await 启动模拟内部Crm({
      客户列表: [
        {
          id: 9001,
          name: "已有同步客户",
          note: "历史备注\n[V3CRM:customer:abc]",
        },
      ],
    });
    const 客户客户端 = new 内部Crm客户端({
      baseUrl: 标记客户.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(客户客户端.查找客户("已有同步客户", "[V3CRM:customer:abc]")).resolves.toEqual({
      foundId: "9001",
      lookupCompleted: true,
    });

    const 信用代码客户 = await 启动模拟内部Crm({
      客户列表: [
        {
          id: 9002,
          name: "历史客户",
          creditCode: "91440101HISTORY1",
        },
      ],
    });
    const 信用代码客户端 = new 内部Crm客户端({
      baseUrl: 信用代码客户.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(
      信用代码客户端.查找客户("历史客户", "[V3CRM:customer:new]", "91440101HISTORY1"),
    ).resolves.toEqual({ foundId: "9002", lookupCompleted: true });

    const 商机服务 = await 启动模拟内部Crm({
      商机列表: [
        {
          id: 72350,
          title: "已有商机",
          customer_id: "1142388",
          note: "同步记录 [V3CRM:opportunity:opp-1]",
        },
      ],
    });
    const 商机客户端 = new 内部Crm客户端({
      baseUrl: 商机服务.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(
      商机客户端.查找商机("已有商机", "1142388", "[V3CRM:opportunity:opp-1]"),
    ).resolves.toEqual({ foundId: "72350", lookupCompleted: true });
  });

  it("登录失败与业务失败返回明确错误，不暴露响应正文", async () => {
    const 登录失败 = await 启动模拟内部Crm({ 允许登录: false });
    const 登录失败客户端 = new 内部Crm客户端({
      baseUrl: 登录失败.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(登录失败客户端.查询客户状态("1142388")).rejects.toMatchObject({
      name: "内部Crm错误",
      code: "INTERNAL_CRM_LOGIN_FAILED",
      retryable: false,
    });

    const 业务失败 = await 启动模拟内部Crm({ 创建客户返回错误: true });
    const 业务失败客户端 = new 内部Crm客户端({
      baseUrl: 业务失败.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    const 捕获错误 = await 业务失败客户端
      .创建客户(new URLSearchParams({ "customer[name]": "错误客户" }))
      .catch((错误: unknown) => 错误);
    expect(捕获错误).toBeInstanceOf(内部Crm错误);
    expect(捕获错误).toMatchObject({
      message: "内部字段校验失败",
      retryable: false,
    });
  });

  it("同名客户缺少可核验字段时标记对账未完成，商机无备注字段时按客户编号匹配", async () => {
    const 客户服务 = await 启动模拟内部Crm({
      客户列表: [{ id: 9100, name: "无法核验的同名客户" }],
    });
    const 客户客户端 = new 内部Crm客户端({
      baseUrl: 客户服务.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(
      客户客户端.查找客户("无法核验的同名客户", "[V3CRM:customer:retry]", ""),
    ).resolves.toEqual({ foundId: "", lookupCompleted: false });

    const 商机服务 = await 启动模拟内部Crm({
      商机列表: [{ id: 72351, title: "无备注同外商机", customer_id: "1142388" }],
    });
    const 商机客户端 = new 内部Crm客户端({
      baseUrl: 商机服务.baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });
    await expect(
      商机客户端.查找商机("无备注同外商机", "1142388", "[V3CRM:opportunity:retry]"),
    ).resolves.toEqual({ foundId: "72351", lookupCompleted: true });
  });

  it("读取用户目录时分页拉取用户、选择最具体部门并丢弃敏感字段", async () => {
    const { baseUrl, 请求列表 } = await 启动模拟内部Crm({
      目录用户页: [
        [
          {
            id: 1001,
            name: "刘成洲",
            email: "liuchengzhou@leagsoft.com",
            status: "visible",
            usable: true,
            phone: "13800000000",
            otp_secret_key: "SECRET-OTP",
            salaries: "10000",
          },
          {
            id: 1002,
            name: "停用用户",
            email: "disabled@example.com",
            status: "hidden",
            usable: false,
          },
        ],
        [
          {
            id: 1003,
            name: "陈经泽",
            email: "chenjingze@leagsoft.com",
            status: "visible",
            usable: true,
          },
        ],
      ],
      部门树: [
        {
          id: 5600,
          name: "大东区",
          is_delete_department: false,
          children: [
            {
              id: 5649,
              name: "大东区-江苏区",
              is_delete_department: false,
              children: [],
            },
          ],
        },
      ],
      部门用户: {
        "5600": [
          { id: 1001, name: "刘成洲" },
          { id: 1003, name: "陈经泽" },
        ],
        "5649": [{ id: 1001, name: "刘成洲" }],
      },
    });
    const 客户端 = new 内部Crm客户端({
      baseUrl,
      username: "integration",
      password: "integration-password",
      timeoutMs: 2_000,
    });

    const 目录 = await 客户端.读取用户目录();
    expect(目录).toEqual([
      {
        internalCrmUserId: "1001",
        displayName: "刘成洲",
        email: "liuchengzhou@leagsoft.com",
        departmentId: "5649",
        departmentName: "大东区-江苏区",
        statusCode: "visible",
        usable: true,
      },
      {
        internalCrmUserId: "1002",
        displayName: "停用用户",
        email: "disabled@example.com",
        departmentId: "",
        departmentName: "",
        statusCode: "hidden",
        usable: false,
      },
      {
        internalCrmUserId: "1003",
        displayName: "陈经泽",
        email: "chenjingze@leagsoft.com",
        departmentId: "5600",
        departmentName: "大东区",
        statusCode: "visible",
        usable: true,
      },
    ]);
    const 序列化目录 = JSON.stringify(目录);
    expect(序列化目录).not.toContain("13800000000");
    expect(序列化目录).not.toContain("SECRET-OTP");
    expect(序列化目录).not.toContain("salaries");
    expect(请求列表.some((请求) => 请求.path === "/api/users?page=1&per_page=200")).toBe(true);
    expect(请求列表.some((请求) => 请求.path === "/api/users?page=2&per_page=200")).toBe(true);
  });
});
