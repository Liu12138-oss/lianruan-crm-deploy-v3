import type { 构建信息 } from "@lianruan/shared";
import { 创建成功响应, 应用错误 } from "@lianruan/shared";
import type { Request, Router } from "express";
import { Router as createRouter } from "express";

import { 读取请求会话用户名, 读取请求会话角色 } from "./auth-routes.js";
import {
  type 内部Crm同步管理员,
  type 内部Crm同步管理服务,
  创建内部Crm同步管理服务,
} from "./internal-crm-sync-service.js";
import type { 内部Crm同步实体类型 } from "./internal-crm-sync-store.js";

export interface 内部Crm同步路由参数 {
  build: 构建信息;
  sessionSecret: string;
  databaseUrl?: string;
  corsOrigin?: string;
  env?: NodeJS.ProcessEnv;
  credentialEncryptionKey?: string;
  service?: 内部Crm同步管理服务;
}

export interface 内部Crm同步路由结果 {
  router: Router;
  关闭: () => Promise<void>;
}

export function 创建内部Crm同步路由(参数: 内部Crm同步路由参数): 内部Crm同步路由结果 {
  const router = createRouter();
  const service =
    参数.service ||
    (参数.databaseUrl
      ? 创建内部Crm同步管理服务({
          databaseUrl: 参数.databaseUrl,
          ...(参数.env ? { env: 参数.env } : {}),
          ...(参数.credentialEncryptionKey
            ? { credentialEncryptionKey: 参数.credentialEncryptionKey }
            : {}),
        })
      : null);

  router.get("/overview", async (req, res, next) => {
    try {
      读取超级管理员(req, 参数);
      const 管理服务 = 要求服务(service);
      res.setHeader("Cache-Control", "no-store");
      const 概览 = await 管理服务.查询概览({
        entityType: 读取实体类型(req.query.entityType),
        statusCode: 读取可选文本(req.query.statusCode, 40),
        keyword: 读取可选文本(req.query.keyword, 120),
        page: 读取正整数(req.query.page, 1, 10_000),
        pageSize: 读取正整数(req.query.pageSize, 20, 100),
      });
      const baseUrl = 读取内部Crm地址(参数.env);
      const 凭据 = 概览.凭据状态;
      res.json(
        成功(req, 参数.build, {
          ...概览,
          记录: {
            ...概览.记录,
            数据: 概览.记录.数据.map((记录) => 附加外部链接(记录, baseUrl)),
          },
          运行条件: {
            workerEnabled:
              参数.env?.INTERNAL_CRM_SYNC_ENABLED === "true" ||
              参数.env?.INTERNAL_CRM_DIRECTORY_SYNC_ENABLED === "true",
            businessSyncEnabled: 参数.env?.INTERNAL_CRM_SYNC_ENABLED === "true",
            directorySyncIntervalHours: 读取目录同步间隔小时(
              参数.env?.INTERNAL_CRM_DIRECTORY_SYNC_INTERVAL_HOURS,
            ),
            baseUrlConfigured: Boolean(baseUrl),
            accountConfigured: Boolean(凭据.username),
            passwordConfigured: 凭据.passwordConfigured,
            credentialSource: 凭据.source,
            credentialEditable: 凭据.credentialEditable,
            credentialError: 凭据.credentialError,
          },
        }),
      );
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/mappings", async (req, res, next) => {
    try {
      读取超级管理员(req, 参数);
      const 管理服务 = 要求服务(service);
      res.setHeader("Cache-Control", "no-store");
      res.json(成功(req, 参数.build, { items: await 管理服务.查询映射() }));
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/directory", async (req, res, next) => {
    try {
      读取超级管理员(req, 参数);
      const 管理服务 = 要求服务(service);
      res.setHeader("Cache-Control", "no-store");
      const 目录 = await 管理服务.查询目录({
        keyword: 读取可选文本(req.query.keyword, 120),
        page: 读取正整数(req.query.page, 1, 10_000),
        pageSize: 读取正整数(req.query.pageSize, 20, 100),
      });
      res.json(成功(req, 参数.build, 目录));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/directory/sync", async (req, res, next) => {
    try {
      const 管理员 = 读取超级管理员(req, 参数);
      校验同源写请求(req, 参数.corsOrigin);
      const 管理服务 = 要求服务(service);
      const 状态 = await 管理服务.请求目录同步({
        username: 管理员.username,
        requestId: req.requestId,
      });
      res.json(成功(req, 参数.build, { 状态 }));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/credentials", async (req, res, next) => {
    try {
      const 管理员 = 读取超级管理员(req, 参数);
      校验同源写请求(req, 参数.corsOrigin);
      const 管理服务 = 要求服务(service);
      const body = 读取白名单请求体(req, ["username", "password"]);
      const username = 读取必填文本(body.username, "内部 CRM 集成账号", 120);
      const password = 读取密码文本(body.password, 256);
      const 凭据状态 = await 管理服务.保存凭据(
        { username, ...(password !== undefined ? { password } : {}) },
        { username: 管理员.username, requestId: req.requestId },
      );
      res.json(成功(req, 参数.build, { 凭据状态 }));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/mappings/:userId", async (req, res, next) => {
    try {
      const 管理员 = 读取超级管理员(req, 参数);
      校验同源写请求(req, 参数.corsOrigin);
      const 管理服务 = 要求服务(service);
      const userId = String(req.params.userId || "").trim();
      const body = 读取白名单请求体(req, [
        "internalCrmUserId",
        "internalCrmUsername",
        "internalCrmDepartmentId",
        "statusCode",
      ]);
      const statusCode = 读取映射状态(body.statusCode);
      const items = await 管理服务.保存映射(
        userId,
        {
          internalCrmUserId: 读取必填文本(body.internalCrmUserId, "内部 CRM 用户编号", 64),
          internalCrmUsername: 读取可选字段文本(body.internalCrmUsername, 120),
          internalCrmDepartmentId: 读取可选字段文本(body.internalCrmDepartmentId, 64),
          statusCode,
        },
        { username: 管理员.username, requestId: req.requestId },
      );
      res.json(成功(req, 参数.build, { items }));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/records/:id/retry", async (req, res, next) => {
    try {
      const 管理员 = 读取超级管理员(req, 参数);
      校验同源写请求(req, 参数.corsOrigin);
      const 管理服务 = 要求服务(service);
      const id = String(req.params.id || "").trim();
      const 已重试 = await 管理服务.重试记录(id, {
        username: 管理员.username,
        requestId: req.requestId,
      });
      if (!已重试) {
        throw new 应用错误(
          "V3_INTERNAL_CRM_RETRY_NOT_ALLOWED",
          "只有同步失败或待人工处理的记录可以重试。",
          409,
        );
      }
      res.json(成功(req, 参数.build, { id, statusCode: "pending" }));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/state", async (req, res, next) => {
    try {
      const 管理员 = 读取超级管理员(req, 参数);
      校验同源写请求(req, 参数.corsOrigin);
      const 管理服务 = 要求服务(service);
      const body = 读取白名单请求体(req, ["paused", "reason"]);
      if (typeof body.paused !== "boolean") {
        throw new 应用错误("V3_INTERNAL_CRM_STATE_INVALID", "暂停状态 paused 必须是布尔值。", 400);
      }
      const reason = 读取可选字段文本(body.reason, 200);
      const 运行状态 = await 管理服务.更新运行状态(
        { paused: body.paused, reason },
        { username: 管理员.username, requestId: req.requestId },
      );
      res.json(成功(req, 参数.build, { 运行状态 }));
    } catch (错误) {
      next(错误);
    }
  });

  return {
    router,
    关闭: async () => {
      await service?.关闭();
    },
  };
}

function 要求服务(service: 内部Crm同步管理服务 | null): 内部Crm同步管理服务 {
  if (!service) {
    throw new 应用错误("V3_INTERNAL_CRM_DB_REQUIRED", "未配置业务数据库。", 503);
  }
  return service;
}

function 读取超级管理员(req: Request, 参数: 内部Crm同步路由参数): 内部Crm同步管理员 {
  const session = { sessionSecret: 参数.sessionSecret, ...(参数.env ? { env: 参数.env } : {}) };
  const username = 读取请求会话用户名(req, session);
  const role = 读取请求会话角色(req, session);
  if (!username) {
    throw new 应用错误("V3_INTERNAL_CRM_AUTH_REQUIRED", "请先登录后再查看内部 CRM 同步。", 401);
  }
  if (role !== "superadmin") {
    throw new 应用错误(
      "V3_INTERNAL_CRM_PERMISSION_DENIED",
      "只有超级管理员可以管理内部 CRM 同步。",
      403,
    );
  }
  return { username, requestId: req.requestId };
}

function 成功(req: Request, build: 构建信息, data: unknown) {
  return 创建成功响应({ data, requestId: req.requestId, build });
}

function 校验同源写请求(req: Request, corsOrigin?: string): void {
  const origin = req.get("origin");
  if (!origin) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_ORIGIN_REQUIRED",
      "内部 CRM 同步写操作必须携带同源 Origin。",
      403,
    );
  }
  const 来源 = new URL(origin);
  const 同源 = 来源.host === req.get("host");
  const 受信任来源 =
    Boolean(corsOrigin) &&
    corsOrigin !== "*" &&
    来源.origin === new URL(corsOrigin as string).origin;
  if (!同源 && !受信任来源) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_ORIGIN_INVALID",
      "内部 CRM 同步写操作仅接受同源请求。",
      403,
    );
  }
}

function 读取内部Crm地址(env?: NodeJS.ProcessEnv): string {
  return String(env?.INTERNAL_CRM_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
}

function 读取目录同步间隔小时(值?: string): number {
  const 数值 = Number(值);
  if (!Number.isFinite(数值)) return 6;
  return Math.min(168, Math.max(1, Math.floor(数值)));
}

function 附加外部链接(记录: Record<string, unknown>, baseUrl: string): Record<string, unknown> {
  const externalId = String(记录.externalId || "").trim();
  if (!baseUrl || !externalId) return 记录;
  const path = 记录.entityType === "opportunity" ? "opportunities" : "customers";
  return {
    ...记录,
    externalUrl: `${baseUrl}/${path}/${encodeURIComponent(externalId)}`,
  };
}

function 读取实体类型(值: unknown): 内部Crm同步实体类型 | "" {
  const 文本值 = String(值 || "").trim();
  return 文本值 === "customer" || 文本值 === "opportunity" ? 文本值 : "";
}

function 读取可选文本(值: unknown, 最大长度: number): string {
  const 文本值 = String(值 || "").trim();
  if (文本值.length > 最大长度) {
    throw new 应用错误("V3_INTERNAL_CRM_QUERY_INVALID", "查询参数长度超出限制。", 400);
  }
  return 文本值;
}

function 读取正整数(值: unknown, 默认值: number, 最大值: number): number {
  const 数值 = Number(值 || 默认值);
  if (!Number.isInteger(数值) || 数值 < 1) return 默认值;
  return Math.min(数值, 最大值);
}

function 读取必填文本(值: unknown, 名称: string, 最大长度: number): string {
  const 文本值 = String(值 || "").trim();
  if (!文本值 || 文本值.length > 最大长度) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_MAPPING_INVALID",
      `${名称}不能为空且不能超过 ${最大长度} 个字符。`,
      400,
    );
  }
  return 文本值;
}

function 读取可选字段文本(值: unknown, 最大长度: number): string {
  const 文本值 = String(值 || "").trim();
  if (文本值.length > 最大长度) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_MAPPING_INVALID",
      `映射字段不能超过 ${最大长度} 个字符。`,
      400,
    );
  }
  return 文本值;
}

function 读取密码文本(值: unknown, 最大长度: number): string | undefined {
  if (值 === undefined) return undefined;
  if (typeof 值 !== "string") {
    throw new 应用错误("V3_INTERNAL_CRM_CREDENTIAL_INVALID", "内部 CRM 集成密码必须是文本。", 400);
  }
  if (值.length > 最大长度) {
    throw new 应用错误(
      "V3_INTERNAL_CRM_CREDENTIAL_INVALID",
      `内部 CRM 集成密码不能超过 ${最大长度} 个字符。`,
      400,
    );
  }
  return 值;
}

function 读取映射状态(值: unknown): "active" | "disabled" {
  if (值 === undefined || 值 === "") return "active";
  if (值 === "active" || 值 === "disabled") return 值;
  throw new 应用错误("V3_INTERNAL_CRM_MAPPING_INVALID", "映射状态不合法。", 400);
}

function 读取白名单请求体(req: Request, 允许字段: string[]): Record<string, unknown> {
  const 原始 =
    req.body && typeof req.body === "object" && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  const 未知字段 = Object.keys(原始).find((字段) => !允许字段.includes(字段));
  if (未知字段) {
    throw new 应用错误("V3_INTERNAL_CRM_BODY_INVALID", `请求包含未允许字段：${未知字段}。`, 400);
  }
  return 原始;
}
