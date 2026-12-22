import { pathToFileURL } from "node:url";

import { 掩码敏感配置, 读取应用配置 } from "@lianruan/config";
import { 创建结构化日志器, type 日志器 } from "@lianruan/shared";

import { type Webhook任务服务, 启动Webhook任务服务 } from "./webhook-worker.js";

export async function 启动独立Webhook进程(): Promise<void> {
  const config = 读取应用配置();
  const logger = 创建任务日志器(config);
  const service = await 启动Webhook任务服务(config, logger);
  logger.info("独立 Webhook 任务进程已启动", {
    event: "webhook.process.started",
    config: 掩码敏感配置(config),
  });
  注册优雅停止(service, logger);
}

function 注册优雅停止(service: Webhook任务服务, logger: 日志器): void {
  let 正在停止 = false;
  const 停止 = async (信号: NodeJS.Signals) => {
    if (正在停止) return;
    正在停止 = true;
    logger.info("Webhook 任务进程收到停止信号", {
      event: "webhook.process.stop_signal",
      signal: 信号,
    });
    try {
      await service.close();
      process.exit(0);
    } catch (错误) {
      logger.error("Webhook 任务进程停止失败", {
        event: "webhook.process.stop_failed",
        errorMessage: 错误 instanceof Error ? 错误.message : "停止失败，原因未知。",
      });
      process.exit(1);
    }
  };
  process.once("SIGINT", 停止);
  process.once("SIGTERM", 停止);
}

function 创建任务日志器(config: ReturnType<typeof 读取应用配置>): 日志器 {
  return 创建结构化日志器({
    service: "webhook-worker",
    appEnv: config.appEnv,
    minLevel: config.logLevel,
    defaultFields: {
      buildVersion: config.build.version,
      buildCommit: config.build.commit,
    },
    file: {
      ...config.log.file,
      fileName: "webhook-worker.log",
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  启动独立Webhook进程().catch((错误: unknown) => {
    const logger = 创建结构化日志器({ service: "webhook-worker", appEnv: "development" });
    logger.error("Webhook 任务进程启动失败", {
      event: "webhook.process.start_failed",
      errorMessage: 错误 instanceof Error ? 错误.message : "启动失败，原因未知。",
    });
    process.exit(1);
  });
}
