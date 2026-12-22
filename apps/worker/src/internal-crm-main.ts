import { pathToFileURL } from "node:url";

import { 校验内部Crm凭据加密密钥, 读取应用配置 } from "@lianruan/config";
import { 创建结构化日志器, type 日志器 } from "@lianruan/shared";

import { type 内部Crm同步工作器, 创建内部Crm同步工作器 } from "./internal-crm-worker.js";

export async function 启动内部Crm同步进程(): Promise<void> {
  const 环境 = process.env;
  const 配置 = 读取应用配置(环境);
  if (!配置.internalCrm.enabled && !配置.internalCrm.directorySyncEnabled) {
    throw new Error("内部 CRM 业务同步与用户目录同步均未启用，拒绝启动任务进程。");
  }
  const databaseUrl = 配置.database.url;
  const baseUrl = 配置.internalCrm.baseUrl;
  if (!databaseUrl) throw new Error("内部 CRM 同步任务缺少 DATABASE_URL。");
  if (!baseUrl) throw new Error("内部 CRM 同步任务缺少 INTERNAL_CRM_BASE_URL。");
  const credentialEncryptionKey = 校验内部Crm凭据加密密钥(配置.internalCrm.credentialEncryptionKey);
  const logger = 创建任务日志器(环境);
  const service = 创建内部Crm同步工作器({
    databaseUrl,
    baseUrl,
    businessSyncEnabled: 配置.internalCrm.enabled,
    directorySyncIntervalHours: 配置.internalCrm.directorySyncIntervalHours,
    ...(配置.internalCrm.username ? { envUsername: 配置.internalCrm.username } : {}),
    ...(配置.internalCrm.password ? { envPassword: 配置.internalCrm.password } : {}),
    ...(credentialEncryptionKey ? { credentialEncryptionKey } : {}),
    timeoutMs: 配置.internalCrm.requestTimeoutMs,
    pollIntervalMs: 配置.internalCrm.pollIntervalMs,
    claimBatchSize: 配置.internalCrm.claimBatchSize,
    maxAttempts: 配置.internalCrm.maxAttempts,
    logger,
  });
  logger.info("独立内部 CRM 同步进程已启动", {
    event: "internal_crm.process.started",
    baseUrl,
    businessSyncEnabled: 配置.internalCrm.enabled,
    directorySyncEnabled: 配置.internalCrm.directorySyncEnabled,
    directorySyncIntervalHours: 配置.internalCrm.directorySyncIntervalHours,
    accountConfigured: Boolean(配置.internalCrm.username && 配置.internalCrm.password),
    credentialEncryptionKeyConfigured: Boolean(credentialEncryptionKey),
  });
  await service.start();
  注册优雅停止(service, logger);
}

function 注册优雅停止(service: 内部Crm同步工作器, logger: 日志器): void {
  let 正在停止 = false;
  const 停止 = async (信号: NodeJS.Signals) => {
    if (正在停止) return;
    正在停止 = true;
    logger.info("内部 CRM 同步进程收到停止信号", {
      event: "internal_crm.process.stop_signal",
      signal: 信号,
    });
    try {
      await service.close();
      process.exit(0);
    } catch (错误) {
      logger.error("内部 CRM 同步进程停止失败", {
        event: "internal_crm.process.stop_failed",
        errorMessage: 错误 instanceof Error ? 错误.message : "停止失败，原因未知。",
      });
      process.exit(1);
    }
  };
  process.once("SIGINT", 停止);
  process.once("SIGTERM", 停止);
}

function 创建任务日志器(环境: NodeJS.ProcessEnv): 日志器 {
  const appEnv =
    (["development", "test", "staging", "production"] as const).find((值) => 值 === 环境.APP_ENV) ||
    "development";
  const minLevel =
    (["debug", "info", "warn", "error"] as const).find((值) => 值 === 环境.LOG_LEVEL) || "info";
  return 创建结构化日志器({
    service: "internal-crm-worker",
    appEnv,
    minLevel,
    defaultFields: {
      buildVersion: 环境.V3_BUILD_VERSION || "unknown",
      buildCommit: 环境.V3_BUILD_COMMIT || "unknown",
    },
    file: {
      enabled: appEnv === "production",
      dir: 环境.LOG_DIR || "/app/logs",
      fileName: "internal-crm-worker.log",
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  启动内部Crm同步进程().catch((错误: unknown) => {
    const logger = 创建结构化日志器({ service: "internal-crm-worker", appEnv: "development" });
    logger.error("内部 CRM 同步进程启动失败", {
      event: "internal_crm.process.start_failed",
      errorMessage: 错误 instanceof Error ? 错误.message : "启动失败，原因未知。",
    });
    process.exit(1);
  });
}
