import type { 构建信息 } from "@lianruan/shared";
import { 创建成功响应, 应用错误 } from "@lianruan/shared";
import type { Request, Router } from "express";
import { Router as createRouter } from "express";
import { Pool } from "pg";

import { 读取请求会话用户名, 读取请求会话角色 } from "./auth-routes.js";

export const MCP协议版本 = "2026-07-28";

export interface MCP管理路由参数 {
  build: 构建信息;
  sessionSecret: string;
  databaseUrl?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  service?: MCP审计摘要服务 | undefined;
}

export interface MCP审计记录 {
  calledAt: string;
  toolCode: string;
  toolName: string;
  operator: string;
  resultCode: "success" | "failed";
  resultName: string;
}

export interface MCP审计摘要 {
  available: boolean;
  windowHours: 24;
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  lastCalledAt: string | null;
  recentCalls: MCP审计记录[];
  notice: string;
}

export interface MCP审计摘要服务 {
  查询审计摘要(): Promise<MCP审计摘要>;
  关闭(): Promise<void>;
}

interface MCP只读工具 {
  code: string;
  name: string;
  description: string;
  readOnly: true;
}

const MCP只读工具目录: MCP只读工具[] = [
  {
    code: "v3_current_context",
    name: "当前账号上下文",
    description: "返回当前 MCP 账号、角色、区域和渠道上下文。",
    readOnly: true,
  },
  {
    code: "v3_product_search",
    name: "产品检索",
    description: "按当前账号权限检索产品目录摘要。",
    readOnly: true,
  },
  {
    code: "v3_registration_list",
    name: "客户报备列表",
    description: "按当前账号数据范围检索客户报备摘要。",
    readOnly: true,
  },
  {
    code: "v3_registration_get",
    name: "客户报备详情",
    description: "读取单个客户报备的受控摘要。",
    readOnly: true,
  },
  {
    code: "v3_opportunity_list",
    name: "商机列表",
    description: "按当前账号数据范围检索商机摘要。",
    readOnly: true,
  },
  {
    code: "v3_opportunity_get",
    name: "商机详情",
    description: "读取单个商机的受控摘要。",
    readOnly: true,
  },
  {
    code: "v3_quote_list",
    name: "报价单列表",
    description: "按当前账号数据范围检索报价单摘要。",
    readOnly: true,
  },
  {
    code: "v3_quote_get",
    name: "报价单详情",
    description: "读取单个报价单的受控摘要。",
    readOnly: true,
  },
  {
    code: "v3_order_list",
    name: "订单列表",
    description: "按当前账号数据范围检索订单摘要。",
    readOnly: true,
  },
  {
    code: "v3_order_get",
    name: "订单详情",
    description: "读取单个订单的受控摘要。",
    readOnly: true,
  },
];

const 工具名称映射 = new Map(MCP只读工具目录.map((工具) => [工具.code, 工具.name]));

export function 创建MCP管理路由(参数: MCP管理路由参数): {
  router: Router;
  close(): Promise<void>;
} {
  const router = createRouter();
  const auditService =
    参数.service || (参数.databaseUrl ? 创建审计摘要服务(参数.databaseUrl) : null);

  router.get("/overview", async (req, res, next) => {
    try {
      校验超级管理员(req, 参数);
      const audit = auditService
        ? await auditService.查询审计摘要().catch(() => 创建审计降级摘要())
        : 创建审计降级摘要();
      res.json(
        成功(req, 参数.build, {
          service: 读取服务状态(参数.env || process.env),
          tools: MCP只读工具目录,
          audit,
        }),
      );
    } catch (错误) {
      next(错误);
    }
  });

  return {
    router,
    async close() {
      await auditService?.关闭();
    },
  };
}

function 读取服务状态(env: NodeJS.ProcessEnv) {
  const apiBridgeEnabled = env.V3_MCP_API_ENABLED === "true";
  const serviceEnabled = env.V3_MCP_ENABLED === "true";
  const realToolsEnabled = env.V3_MCP_REAL_TOOLS_ENABLED === "true";
  return {
    serviceEnabled,
    apiBridgeEnabled,
    realToolsEnabled,
    protocolVersion: MCP协议版本,
    internalPath: "/internal/mcp",
    externalHttpsRequired: env.V3_MCP_EXTERNAL_TLS_REQUIRED !== "false",
    publicKeyConfigured: Boolean(env.V3_MCP_API_PUBLIC_KEY_FILE?.trim()),
    serviceKeyConfigured: Boolean(env.V3_MCP_SERVICE_KEY_FILE?.trim()),
    identityMappingConfigured: Boolean(env.V3_MCP_IDENTITY_MAP_FILE?.trim()),
    localTestMode: env.V3_MCP_LOCAL_TEST_MODE === "true",
  };
}

function 校验超级管理员(req: Request, 参数: MCP管理路由参数): void {
  const session = { sessionSecret: 参数.sessionSecret, ...(参数.env ? { env: 参数.env } : {}) };
  const username = 读取请求会话用户名(req, session);
  const role = 读取请求会话角色(req, session);
  if (!username) {
    throw new 应用错误("V3_MCP_ADMIN_AUTH_REQUIRED", "请先登录后再查看 MCP 接入。", 401);
  }
  if (role !== "superadmin") {
    throw new 应用错误("V3_MCP_ADMIN_PERMISSION_DENIED", "只有超级管理员可以查看 MCP 接入。", 403);
  }
}

function 成功(req: Request, build: 构建信息, data: unknown) {
  return 创建成功响应({ data, requestId: req.requestId, build });
}

function 创建审计降级摘要(): MCP审计摘要 {
  return {
    available: false,
    windowHours: 24,
    totalCalls: 0,
    successCalls: 0,
    failedCalls: 0,
    lastCalledAt: null,
    recentCalls: [],
    notice: "审计数据暂不可用，不影响 MCP 配置和工具目录查看。",
  };
}

function 创建审计摘要服务(databaseUrl: string): MCP审计摘要服务 {
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  return {
    async 查询审计摘要(): Promise<MCP审计摘要> {
      const [统计结果, 最近结果] = await Promise.all([
        pool.query<{
          total_calls: number;
          success_calls: number;
          failed_calls: number;
          last_called_at: Date | null;
        }>(
          `
          SELECT
            COUNT(*)::int AS total_calls,
            COUNT(*) FILTER (WHERE result_code = 'success')::int AS success_calls,
            COUNT(*) FILTER (WHERE result_code <> 'success')::int AS failed_calls,
            MAX(created_at) AS last_called_at
          FROM audit.audit_logs
          WHERE module_code = 'integration'
            AND action_code LIKE 'mcp.%'
            AND created_at >= now() - interval '24 hours'
          `,
        ),
        pool.query<{
          created_at: Date;
          action_code: string;
          actor_name: string | null;
          actor_username: string | null;
          result_code: string;
        }>(
          `
          SELECT created_at, action_code, actor_name, actor_username, result_code
          FROM audit.audit_logs
          WHERE module_code = 'integration'
            AND action_code LIKE 'mcp.%'
            AND created_at >= now() - interval '24 hours'
          ORDER BY created_at DESC
          LIMIT 8
          `,
        ),
      ]);
      const 统计 = 统计结果.rows[0];
      return {
        available: true,
        windowHours: 24,
        totalCalls: 统计?.total_calls || 0,
        successCalls: 统计?.success_calls || 0,
        failedCalls: 统计?.failed_calls || 0,
        lastCalledAt: 统计?.last_called_at ? 统计.last_called_at.toISOString() : null,
        recentCalls: 最近结果.rows.map((行) => {
          const toolCode = 行.action_code.replace(/^mcp\./, "");
          const success = 行.result_code === "success";
          return {
            calledAt: 行.created_at.toISOString(),
            toolCode,
            toolName: 工具名称映射.get(toolCode) || "MCP 只读工具",
            operator: 行.actor_name || 行.actor_username || "未知账号",
            resultCode: success ? "success" : "failed",
            resultName: success ? "成功" : "失败",
          };
        }),
        notice: "仅展示近 24 小时脱敏调用摘要，不展示令牌、密钥或请求正文。",
      };
    },
    async 关闭() {
      await pool.end();
    },
  };
}
