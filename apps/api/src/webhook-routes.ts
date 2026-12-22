import type { 构建信息 } from "@lianruan/shared";
import { 创建成功响应, 应用错误, 是业务事件代码 } from "@lianruan/shared";
import type { Request, Router } from "express";
import { Router as createRouter } from "express";

import { 读取请求会话用户名, 读取请求会话角色 } from "./auth-routes.js";
import {
  type Webhook投递筛选,
  type Webhook管理服务,
  type Webhook管理用户,
  创建Webhook管理服务,
} from "./webhook-store.js";

export interface Webhook路由参数 {
  build: 构建信息;
  sessionSecret: string;
  databaseUrl?: string | undefined;
  encryptionKey?: string | undefined;
  corsOrigin?: string | undefined;
  workerEnabled: boolean;
  allowedCidrs: string[];
  env?: NodeJS.ProcessEnv | undefined;
  service?: Webhook管理服务 | undefined;
}

export function 创建Webhook路由(参数: Webhook路由参数): Router {
  const router = createRouter();
  const service =
    参数.service ||
    创建Webhook管理服务({
      ...(参数.databaseUrl ? { databaseUrl: 参数.databaseUrl } : {}),
      ...(参数.encryptionKey ? { encryptionKey: 参数.encryptionKey } : {}),
      allowedCidrs: 参数.allowedCidrs,
    });

  router.get("/overview", async (req, res, next) => {
    try {
      const 用户 = 读取管理员(req, 参数);
      const 概览 = await service.查询概览(用户);
      res.json(
        成功(req, 参数.build, {
          ...概览,
          readiness: {
            workerEnabled: 参数.workerEnabled,
            encryptionKeyConfigured: Boolean(参数.encryptionKey),
            httpPlaintextRisk: 概览.targets.some((目标) => 目标.protocol === "http"),
            historicalReplaySupported: false,
          },
        }),
      );
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/state", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const body = 读取白名单请求体(req, ["enabled", "confirm"]);
      校验确认(body);
      if (typeof body.enabled !== "boolean") {
        throw new 应用错误("V3_WEBHOOK_STATE_INVALID", "全局开关 enabled 必须是布尔值。", 400);
      }
      const 用户 = 读取管理员(req, 参数);
      const 概览 = await service.更新全局开关(用户, { enabled: body.enabled, confirm: true });
      res.json(成功(req, 参数.build, 概览));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/events", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const body = 读取白名单请求体(req, ["events", "confirm"]);
      校验确认(body);
      if (!Array.isArray(body.events)) {
        throw new 应用错误("V3_WEBHOOK_EVENTS_INVALID", "事件设置 events 必须是数组。", 400);
      }
      const 已见 = new Set<string>();
      const events = body.events.map((项) => {
        if (!项 || typeof 项 !== "object" || Array.isArray(项)) {
          throw new 应用错误("V3_WEBHOOK_EVENTS_INVALID", "事件设置项格式不正确。", 400);
        }
        const 记录 = 项 as Record<string, unknown>;
        拒绝未知字段(记录, ["eventCode", "enabled"]);
        if (typeof 记录.eventCode !== "string" || !是业务事件代码(记录.eventCode)) {
          throw new 应用错误(
            "V3_WEBHOOK_EVENT_CODE_INVALID",
            "事件类型不在 Webhook 事件目录内。",
            400,
          );
        }
        if (typeof 记录.enabled !== "boolean") {
          throw new 应用错误("V3_WEBHOOK_EVENTS_INVALID", "事件启用状态必须是布尔值。", 400);
        }
        if (已见.has(记录.eventCode)) {
          throw new 应用错误("V3_WEBHOOK_EVENTS_DUPLICATED", "同一事件类型不能重复提交。", 400);
        }
        已见.add(记录.eventCode);
        return { eventCode: 记录.eventCode, enabled: 记录.enabled };
      });
      const 用户 = 读取管理员(req, 参数);
      const 概览 = await service.更新事件设置(用户, { events, confirm: true });
      res.json(成功(req, 参数.build, 概览));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/targets", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const body = 读取白名单请求体(req, [
        "targetName",
        "protocol",
        "ip",
        "port",
        "path",
        "secret",
        "confirm",
      ]);
      校验确认(body);
      const 用户 = 读取管理员(req, 参数);
      const 目标 = await service.新增目标(用户, {
        targetName: 读取必填文本(body, "targetName", 100),
        protocol: 读取协议(body),
        ip: 读取必填文本(body, "ip", 64),
        port: 读取整数(body, "port", 1, 65535),
        path: 读取必填文本(body, "path", 2048),
        secret: 读取必填文本(body, "secret", 512),
        confirm: true,
      });
      res.status(201).json(成功(req, 参数.build, 目标));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/targets/:targetId", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const targetId = 读取UUID参数(req, "targetId");
      const body = 读取白名单请求体(req, [
        "targetName",
        "protocol",
        "ip",
        "port",
        "path",
        "secret",
        "rowVersion",
        "confirm",
      ]);
      校验确认(body);
      const 用户 = 读取管理员(req, 参数);
      const secret = 读取可选文本(body, "secret", 512);
      const 目标 = await service.编辑目标(用户, targetId, {
        targetName: 读取必填文本(body, "targetName", 100),
        protocol: 读取协议(body),
        ip: 读取必填文本(body, "ip", 64),
        port: 读取整数(body, "port", 1, 65535),
        path: 读取必填文本(body, "path", 2048),
        ...(secret ? { secret } : {}),
        rowVersion: 读取整数(body, "rowVersion", 1, Number.MAX_SAFE_INTEGER),
        confirm: true,
      });
      res.json(成功(req, 参数.build, 目标));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/targets/:targetId/status", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const targetId = 读取UUID参数(req, "targetId");
      const body = 读取白名单请求体(req, ["action", "reason", "rowVersion", "confirm"]);
      校验确认(body);
      const action = body.action;
      if (
        action !== "enable" &&
        action !== "disable" &&
        action !== "pause" &&
        action !== "resume"
      ) {
        throw new 应用错误("V3_WEBHOOK_TARGET_ACTION_INVALID", "目标状态动作不合法。", 400);
      }
      const reason = body.reason === undefined ? "" : 读取文本(body, "reason", 200);
      const 用户 = 读取管理员(req, 参数);
      const 目标 = await service.切换目标状态(用户, targetId, {
        action,
        reason,
        rowVersion: 读取整数(body, "rowVersion", 1, Number.MAX_SAFE_INTEGER),
        confirm: true,
      });
      res.json(成功(req, 参数.build, 目标));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/targets/:targetId/test", async (req, res, next) => {
    try {
      校验同源写请求(req, 参数.corsOrigin);
      const targetId = 读取UUID参数(req, "targetId");
      const body = 读取白名单请求体(req, ["confirm"]);
      校验确认(body);
      const 用户 = 读取管理员(req, 参数);
      res.status(202).json(成功(req, 参数.build, await service.创建试发(用户, targetId)));
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/targets/:targetId/tests/:testId", async (req, res, next) => {
    try {
      const 用户 = 读取管理员(req, 参数);
      const targetId = 读取UUID参数(req, "targetId");
      const testId = 读取UUID参数(req, "testId");
      res.json(成功(req, 参数.build, await service.查询试发(用户, targetId, testId)));
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/deliveries", async (req, res, next) => {
    try {
      拒绝未知查询参数(req, [
        "page",
        "pageSize",
        "eventId",
        "targetId",
        "eventCode",
        "statusCode",
        "from",
        "to",
      ]);
      const 用户 = 读取管理员(req, 参数);
      const 筛选 = 读取投递筛选(req);
      res.json(成功(req, 参数.build, await service.查询投递(用户, 筛选)));
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/deliveries/:deliveryId", async (req, res, next) => {
    try {
      const 用户 = 读取管理员(req, 参数);
      const deliveryId = 读取UUID参数(req, "deliveryId");
      res.json(成功(req, 参数.build, await service.查询投递详情(用户, deliveryId)));
    } catch (错误) {
      next(错误);
    }
  });

  return router;
}

function 成功(req: Request, build: 构建信息, data: unknown) {
  return 创建成功响应({ data, requestId: req.requestId, build });
}

function 读取管理员(req: Request, 参数: Webhook路由参数): Webhook管理用户 {
  const session = { sessionSecret: 参数.sessionSecret, ...(参数.env ? { env: 参数.env } : {}) };
  const username = 读取请求会话用户名(req, session);
  const role = 读取请求会话角色(req, session);
  if (!username) {
    throw new 应用错误("V3_WEBHOOK_AUTH_REQUIRED", "请先登录后再管理业务事件外发。", 401);
  }
  if (role !== "superadmin") {
    throw new 应用错误("V3_WEBHOOK_PERMISSION_DENIED", "只有超级管理员可以管理业务事件外发。", 403);
  }
  return { username, requestId: req.requestId };
}

function 校验同源写请求(req: Request, corsOrigin?: string): void {
  const origin = req.get("origin");
  if (!origin) {
    throw new 应用错误("V3_WEBHOOK_ORIGIN_REQUIRED", "Webhook 写操作必须携带同源 Origin。", 403);
  }
  try {
    const 来源地址 = new URL(origin);
    const 同源 = 来源地址.host === req.get("host");
    const 受信任前端来源 =
      Boolean(corsOrigin) &&
      corsOrigin !== "*" &&
      来源地址.origin === new URL(corsOrigin as string).origin;
    if (!同源 && !受信任前端来源) throw new Error("跨域");
  } catch {
    throw new 应用错误("V3_WEBHOOK_ORIGIN_INVALID", "Webhook 写操作仅接受同源请求。", 403);
  }
}

function 读取白名单请求体(req: Request, allowed: string[]): Record<string, unknown> {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new 应用错误("V3_WEBHOOK_BODY_INVALID", "请求体必须是 JSON 对象。", 400);
  }
  const body = req.body as Record<string, unknown>;
  拒绝未知字段(body, allowed);
  return body;
}

function 拒绝未知字段(body: Record<string, unknown>, allowed: string[]): void {
  const 未知字段 = Object.keys(body).filter((字段) => !allowed.includes(字段));
  if (未知字段.length) {
    throw new 应用错误(
      "V3_WEBHOOK_FIELD_NOT_ALLOWED",
      `请求包含不允许的字段：${未知字段.join("、")}。`,
      400,
    );
  }
}

function 校验确认(body: Record<string, unknown>): void {
  if (body.confirm !== true && body.confirm !== "确认") {
    throw new 应用错误("V3_WEBHOOK_CONFIRM_REQUIRED", "请完成二次确认后再执行该操作。", 400);
  }
}

function 读取文本(body: Record<string, unknown>, key: string, maxLength: number): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new 应用错误(
      "V3_WEBHOOK_FIELD_INVALID",
      `${key} 必须是 1 至 ${maxLength} 个字符的文本。`,
      400,
    );
  }
  return value.trim();
}

function 读取必填文本(body: Record<string, unknown>, key: string, maxLength: number): string {
  return 读取文本(body, key, maxLength);
}

function 读取可选文本(
  body: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim().length > maxLength) {
    throw new 应用错误(
      "V3_WEBHOOK_FIELD_INVALID",
      `${key} 必须是不超过 ${maxLength} 个字符的文本。`,
      400,
    );
  }
  return value.trim() || undefined;
}

function 读取整数(body: Record<string, unknown>, key: string, min: number, max: number): number {
  const value = body[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new 应用错误("V3_WEBHOOK_FIELD_INVALID", `${key} 必须是 ${min} 至 ${max} 的整数。`, 400);
  }
  return value;
}

function 读取协议(body: Record<string, unknown>): "http" | "https" {
  if (body.protocol !== "http" && body.protocol !== "https") {
    throw new 应用错误("V3_WEBHOOK_PROTOCOL_INVALID", "目标协议只允许 http 或 https。", 400);
  }
  return body.protocol;
}

function 读取UUID参数(req: Request, key: string): string {
  const value = String(req.params[key] || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new 应用错误("V3_WEBHOOK_ID_INVALID", "Webhook 记录编号格式不正确。", 400);
  }
  return value;
}

function 拒绝未知查询参数(req: Request, allowed: string[]): void {
  const 未知参数 = Object.keys(req.query).filter((参数) => !allowed.includes(参数));
  if (未知参数.length) {
    throw new 应用错误(
      "V3_WEBHOOK_QUERY_NOT_ALLOWED",
      `查询包含不允许的参数：${未知参数.join("、")}。`,
      400,
    );
  }
}

function 读取投递筛选(req: Request): Webhook投递筛选 {
  const page = 读取查询整数(req, "page", 1, 100000, 1);
  const pageSize = 读取查询整数(req, "pageSize", 1, 100, 20);
  const eventId = 读取可选查询文本(req, "eventId", 64);
  const targetId = 读取可选查询文本(req, "targetId", 64);
  const eventCode = 读取可选查询文本(req, "eventCode", 128);
  const statusCode = 读取可选查询文本(req, "statusCode", 32);
  const from = 读取可选时间(req, "from");
  const to = 读取可选时间(req, "to");
  if (eventId && !/^[0-9a-f-]{36}$/i.test(eventId)) {
    throw new 应用错误("V3_WEBHOOK_ID_INVALID", "事件编号格式不正确。", 400);
  }
  if (targetId && !/^[0-9a-f-]{36}$/i.test(targetId)) {
    throw new 应用错误("V3_WEBHOOK_ID_INVALID", "目标编号格式不正确。", 400);
  }
  if (eventCode && !是业务事件代码(eventCode)) {
    throw new 应用错误("V3_WEBHOOK_EVENT_CODE_INVALID", "事件类型不在 Webhook 事件目录内。", 400);
  }
  if (
    statusCode &&
    !["pending", "retry_wait", "processing", "succeeded", "failed", "paused"].includes(statusCode)
  ) {
    throw new 应用错误("V3_WEBHOOK_DELIVERY_STATUS_INVALID", "投递状态筛选值不合法。", 400);
  }
  return {
    page,
    pageSize,
    ...(eventId ? { eventId } : {}),
    ...(targetId ? { targetId } : {}),
    ...(eventCode ? { eventCode } : {}),
    ...(statusCode ? { statusCode } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

function 读取查询整数(
  req: Request,
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const value = req.query[key];
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new 应用错误("V3_WEBHOOK_QUERY_INVALID", `${key} 必须是整数。`, 400);
  }
  const 数值 = Number(value);
  if (!Number.isSafeInteger(数值) || 数值 < min || 数值 > max) {
    throw new 应用错误("V3_WEBHOOK_QUERY_INVALID", `${key} 超出允许范围。`, 400);
  }
  return 数值;
}

function 读取可选查询文本(req: Request, key: string, maxLength: number): string | undefined {
  const value = req.query[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new 应用错误("V3_WEBHOOK_QUERY_INVALID", `${key} 查询值格式不正确。`, 400);
  }
  return value.trim();
}

function 读取可选时间(req: Request, key: string): string | undefined {
  const value = 读取可选查询文本(req, key, 64);
  if (!value) return undefined;
  if (!Number.isFinite(new Date(value).getTime())) {
    throw new 应用错误("V3_WEBHOOK_QUERY_INVALID", `${key} 必须是有效时间。`, 400);
  }
  return value;
}
