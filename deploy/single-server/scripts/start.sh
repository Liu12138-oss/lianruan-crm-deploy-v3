#!/usr/bin/env bash
set -euo pipefail

install_root="${INSTALL_ROOT:-/opt/lianruan-crm-v3}"
if [ -f "${install_root}/config/deploy.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "${install_root}/config/deploy.env"
  set +a
fi
http_port="${HTTP_PORT:-80}"

读取配置() {
  local key="$1"
  local config_file="${install_root}/config/v3.env"
  if [ -n "${!key:-}" ]; then
    printf '%s' "${!key}"
    return
  fi
  if [ -f "${config_file}" ]; then
    awk -F '=' -v key="${key}" '$1 == key { value=substr($0, length(key) + 2) } END { print value }' "${config_file}" | tr -d '\r'
  fi
}

读取MCP配置() {
  local key="$1"
  local config_file="${install_root}/config/mcp.env"
  if [ -f "${config_file}" ]; then
    awk -F '=' -v key="${key}" '$1 == key { value=substr($0, length(key) + 2) } END { print value }' "${config_file}" | tr -d '\r'
  fi
}

cd "${install_root}/compose"

echo "启动联软CRM V3单机服务。"
# 升级或手工恢复可能把上传根目录重新创建为 root:root；API 容器固定以 node(1000:1000) 运行，
# 启动前统一校正附件目录，避免客户报备、商机跟进和订单合同附件上传因 EACCES 失败。
if [ "$(id -u)" = "0" ]; then
  mkdir -p \
    "${install_root}/data/uploads/order-preapproval" \
    "${install_root}/data/uploads/order-contract-attachments" \
    "${install_root}/data/uploads/registration-attachments" \
    "${install_root}/data/uploads/opportunity-followup-attachments"
  chown 1000:1000 "${install_root}/data/uploads"
  chmod 755 "${install_root}/data/uploads"
  chown -R 1000:1000 "${install_root}/data/uploads"
fi
docker compose up -d postgres redis-state redis-cache

if [ -x "${install_root}/scripts/migrate-db.sh" ]; then
  INSTALL_ROOT="${install_root}" "${install_root}/scripts/migrate-db.sh"
else
  echo "未找到数据库迁移脚本，跳过数据库迁移。"
fi

docker compose up -d api-1 api-2 worker nginx

mcp_enabled="$(读取MCP配置 V3_MCP_ENABLED)"
api_mcp_enabled="$(读取配置 V3_MCP_API_ENABLED)"
if [ "${mcp_enabled}" = "true" ]; then
  if [ "${api_mcp_enabled}" != "true" ]; then
    echo "MCP已启用但V3_MCP_API_ENABLED不是true，拒绝启动MCP profile。" >&2
    exit 1
  fi
  echo "显式启动MCP profile；外部HTTPS入口仍需Nginx证书模板单独启用。"
  docker compose --profile mcp up -d mcp
else
  echo "MCP保持默认关闭，确保MCP profile已停止。"
  docker compose --profile mcp stop mcp || true
fi

message_worker_enabled="$(读取配置 MESSAGE_WORKER_ENABLED)"
if [ "${message_worker_enabled}" = "true" ]; then
  message_event_cutover_at="$(读取配置 MESSAGE_EVENT_CUTOVER_AT)"
  if [ -z "${message_event_cutover_at}" ]; then
    echo "消息工作进程已启用但未配置 MESSAGE_EVENT_CUTOVER_AT，拒绝启动消息 profile。" >&2
    exit 1
  fi
  echo "显式启动站内消息 profile。"
  docker compose --profile message up -d worker-message-critical worker-message-maintenance
  echo "显式启动外部投递消息 profile；通道仍默认关闭，仅在超管保存、试发或启用后才会处理对应投递。"
  docker compose --profile message-external up -d worker-message-integration
else
  echo "统一消息工作进程保持默认关闭，确保所有消息 profile 已停止。"
  docker compose --profile message --profile message-external stop worker-message-integration worker-message-maintenance worker-message-critical || true
fi

order_preapproval_worker_enabled="$(读取配置 ORDER_PREAPPROVAL_WORKER_ENABLED)"
if [ "${order_preapproval_worker_enabled}" = "true" ]; then
  order_preapproval_event_cutover_at="$(读取配置 ORDER_PREAPPROVAL_EVENT_CUTOVER_AT)"
  if [ -z "${order_preapproval_event_cutover_at}" ]; then
    echo "订单预审任务进程已启用但未配置 ORDER_PREAPPROVAL_EVENT_CUTOVER_AT，拒绝启动订单预审 profile。" >&2
    exit 1
  fi
  echo "显式启动渠道产品订单预审任务；该任务只处理切换时间后的预审发件箱事件。"
  docker compose --profile order-preapproval up -d worker-order-preapproval
else
  echo "订单预审任务进程保持默认关闭，确保订单预审 profile 已停止。"
  docker compose --profile order-preapproval stop worker-order-preapproval || true
fi

webhook_worker_enabled="$(读取配置 WEBHOOK_WORKER_ENABLED)"
if [ "${webhook_worker_enabled}" = "true" ]; then
  webhook_encryption_key="$(读取配置 WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY)"
  if [ -z "${webhook_encryption_key}" ]; then
    echo "Webhook 任务进程已启用但未配置 WEBHOOK_TARGET_SECRET_ENCRYPTION_KEY，拒绝启动 webhook profile。" >&2
    exit 1
  fi
  webhook_log_dir="${install_root}/logs/worker-webhook"
  mkdir -p "${webhook_log_dir}"
  chown 1000:1000 "${webhook_log_dir}"
  chmod 750 "${webhook_log_dir}"
  echo "显式启动业务事件外发 Webhook 独立任务；数据库业务外发总开关仍以管理页设置为准。"
  docker compose --profile webhook up -d worker-webhook
else
  echo "业务事件外发 Webhook 任务保持默认关闭，确保 webhook profile 已停止。"
  docker compose --profile webhook stop worker-webhook || true
fi

internal_crm_business_enabled="$(读取配置 INTERNAL_CRM_SYNC_ENABLED)"
internal_crm_directory_enabled="$(读取配置 INTERNAL_CRM_DIRECTORY_SYNC_ENABLED)"
if [ "${internal_crm_business_enabled}" = "true" ] || [ "${internal_crm_directory_enabled}" = "true" ]; then
  internal_crm_base_url="$(读取配置 INTERNAL_CRM_BASE_URL)"
  internal_crm_username="$(读取配置 INTERNAL_CRM_USERNAME)"
  internal_crm_password="$(读取配置 INTERNAL_CRM_PASSWORD)"
  internal_crm_credential_key="$(读取配置 INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY)"
  if [ -z "${internal_crm_base_url}" ]; then
    echo "内部 CRM 同步或用户目录同步已启用但未配置 INTERNAL_CRM_BASE_URL，拒绝启动 internal-crm profile。" >&2
    exit 1
  fi
  if { [ -z "${internal_crm_username}" ] || [ -z "${internal_crm_password}" ]; } && [ -z "${internal_crm_credential_key}" ]; then
    echo "内部 CRM 同步或用户目录同步已启用但未配置环境变量账号，且未配置 INTERNAL_CRM_CREDENTIAL_ENCRYPTION_KEY，无法通过管理页保存集成账号，拒绝启动 internal-crm profile。" >&2
    exit 1
  fi
  internal_crm_log_dir="${install_root}/logs/worker-internal-crm"
  mkdir -p "${internal_crm_log_dir}"
  chown 1000:1000 "${internal_crm_log_dir}"
  chmod 750 "${internal_crm_log_dir}"
  echo "显式启动内部 CRM 独立任务（业务同步=${internal_crm_business_enabled}，用户目录同步=${internal_crm_directory_enabled}）；管理页集成账号、暂停状态和同步队列均以数据库设置为准。"
  docker compose --profile internal-crm up -d worker-internal-crm
else
  echo "内部 CRM 同步任务保持默认关闭，确保 internal-crm profile 已停止。"
  docker compose --profile internal-crm stop worker-internal-crm || true
fi

echo "等待健康检查通过。"
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${http_port}/health/ready" >/dev/null 2>&1; then
    echo "服务就绪检查通过。"
    docker compose ps
    exit 0
  fi
  sleep 2
done

echo "服务启动后未在预期时间内通过就绪检查，请查看容器日志。" >&2
docker compose ps
exit 1
