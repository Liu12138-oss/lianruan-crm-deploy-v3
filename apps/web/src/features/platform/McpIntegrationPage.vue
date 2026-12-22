<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";

import { type MCP概览, 读取MCP概览 } from "../../api/mcp-client.js";
import type { 指标项 } from "../../components/war/types.js";
import WarKpis from "../../components/war/WarKpis.vue";
import { 日期时间文本 } from "../../shared/format/business-format.js";

const 路由器 = useRouter();
const 加载中 = ref(true);
const 刷新中 = ref(false);
const 错误 = ref("");
const 概览 = ref<MCP概览 | null>(null);

const 指标 = computed<指标项[]>(() => {
  const 服务 = 概览.value?.service;
  const 审计 = 概览.value?.audit;
  return [
    {
      label: "MCP 协议服务",
      value: 服务?.serviceEnabled ? "已启用" : "未启用",
      note: 服务?.serviceEnabled ? "当前配置允许 MCP 服务运行" : "保持关闭，不影响现有业务",
    },
    {
      label: "V3 API 桥接",
      value: 服务?.apiBridgeEnabled ? "已启用" : "未启用",
      note: 服务?.apiBridgeEnabled ? "内部只读接口已允许调用" : "内部接口桥接保持关闭",
    },
    {
      label: "只读工具",
      value: String(概览.value?.tools.length || 0),
      unit: "个",
      note: "全部为只读查询，不提供写入、审批或导出能力",
    },
    {
      label: "近 24 小时调用",
      value: String(审计?.totalCalls || 0),
      unit: "次",
      note: 审计?.available
        ? `成功 ${审计.successCalls} 次，失败 ${审计.failedCalls} 次`
        : "审计暂不可用",
    },
    {
      label: "最近调用",
      value: 审计?.lastCalledAt ? 日期时间文本(审计.lastCalledAt) : "暂无",
      note: "仅展示脱敏摘要，不展示令牌和请求正文",
    },
  ];
});

onMounted(() => void 加载());

async function 加载(): Promise<void> {
  刷新中.value = true;
  错误.value = "";
  try {
    概览.value = await 读取MCP概览();
  } catch (异常) {
    错误.value = 异常 instanceof Error ? 异常.message : "MCP 接入信息加载失败。";
  } finally {
    加载中.value = false;
    刷新中.value = false;
  }
}

function 启用状态文本(启用: boolean | undefined): string {
  return 启用 ? "已启用" : "未启用";
}

function 配置状态文本(已配置: boolean | undefined): string {
  return 已配置 ? "已配置" : "未配置";
}

function 状态样式(启用: boolean | undefined): string {
  return 启用 ? "green" : "amber";
}
</script>

<template>
  <section class="vui war-artboard-plain MCP接入页">
    <div class="配置返回行">
      <button class="返回按钮" type="button" @click="路由器.push('/admin/organization')">
        ← 返回管理配置
      </button>
    </div>

    <header class="MCP页头">
      <div>
        <span class="页面标签">管理配置</span>
        <h1>MCP 接入</h1>
        <p>查看受控只读 MCP 服务的配置边界、工具目录和近期调用审计。</p>
      </div>
      <button class="刷新按钮" type="button" :disabled="刷新中" @click="加载">
        {{ 刷新中 ? "刷新中…" : "刷新信息" }}
      </button>
    </header>

    <WarKpis :items="指标" :加载中="加载中" />

    <p v-if="错误" class="页面错误">{{ 错误 }}</p>

    <div v-if="概览" class="MCP内容网格">
      <section class="panel">
        <header class="panel-head">
          <div>
            <h2>服务与安全边界</h2>
            <p>以当前 V3 API 进程可见配置为准，不展示任何密钥或私钥路径。</p>
          </div>
        </header>
        <div class="panel-body">
          <div class="状态列表">
            <div>
              <span>MCP 协议服务</span>
              <strong class="状态值" :class="状态样式(概览.service.serviceEnabled)">
                {{ 启用状态文本(概览.service.serviceEnabled) }}
              </strong>
            </div>
            <div>
              <span>V3 API 桥接</span>
              <strong class="状态值" :class="状态样式(概览.service.apiBridgeEnabled)">
                {{ 启用状态文本(概览.service.apiBridgeEnabled) }}
              </strong>
            </div>
            <div>
              <span>真实只读工具</span>
              <strong class="状态值" :class="状态样式(概览.service.realToolsEnabled)">
                {{ 启用状态文本(概览.service.realToolsEnabled) }}
              </strong>
            </div>
            <div>
              <span>协议版本</span>
              <strong>{{ 概览.service.protocolVersion }}</strong>
            </div>
            <div>
              <span>内部只读接口</span>
              <strong>{{ 概览.service.internalPath }}</strong>
            </div>
            <div>
              <span>外部 HTTPS</span>
              <strong>{{ 概览.service.externalHttpsRequired ? "强制要求" : "未强制" }}</strong>
            </div>
            <div>
              <span>API 校验公钥</span>
              <strong class="状态值" :class="状态样式(概览.service.publicKeyConfigured)">
                {{ 配置状态文本(概览.service.publicKeyConfigured) }}
              </strong>
            </div>
            <div>
              <span>服务签名密钥</span>
              <strong class="状态值" :class="状态样式(概览.service.serviceKeyConfigured)">
                {{ 配置状态文本(概览.service.serviceKeyConfigured) }}
              </strong>
            </div>
            <div>
              <span>显式身份映射</span>
              <strong class="状态值" :class="状态样式(概览.service.identityMappingConfigured)">
                {{ 配置状态文本(概览.service.identityMappingConfigured) }}
              </strong>
            </div>
            <div>
              <span>本地测试模式</span>
              <strong>{{ 概览.service.localTestMode ? "开启" : "关闭" }}</strong>
            </div>
          </div>
        </div>
      </section>

      <section class="panel">
        <header class="panel-head">
          <div>
            <h2>权限与数据边界</h2>
            <p>MCP 不扩大账号原有权限，也不绕过字段脱敏和对象范围校验。</p>
          </div>
        </header>
        <div class="panel-body">
          <ul class="边界说明">
            <li>每次工具调用都重新校验账号状态、业务读取权限和对象数据范围。</li>
            <li>只返回当前账号原本有权查看的摘要，不提供跨区域或跨渠道读取。</li>
            <li>联系方式、成本、底价等字段沿用 V3 现有角色字段策略。</li>
            <li>令牌、密码、私钥、签名密钥和数据库连接信息不会出现在本页面。</li>
            <li>当前页面仅展示与审计，不提供客户端授权、工具启停或数据写操作。</li>
          </ul>
        </div>
      </section>

      <section class="panel 宽面板">
        <header class="panel-head">
          <div>
            <h2>只读工具目录</h2>
            <p>当前已注册的 MCP 工具均为只读查询能力。</p>
          </div>
          <span class="数量标记">共 {{ 概览.tools.length }} 个</span>
        </header>
        <div class="panel-body flush">
          <table class="工具表">
            <thead>
              <tr>
                <th>工具名称</th>
                <th>工具标识</th>
                <th>用途</th>
                <th>能力</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="工具 in 概览.tools" :key="工具.code">
                <td>
                  <strong>{{ 工具.name }}</strong>
                </td>
                <td>
                  <code>{{ 工具.code }}</code>
                </td>
                <td>{{ 工具.description }}</td>
                <td><span class="只读标签">只读</span></td>
              </tr>
              <tr v-if="!概览.tools.length">
                <td colspan="4" class="空状态">当前没有可展示的 MCP 工具。</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel 宽面板">
        <header class="panel-head">
          <div>
            <h2>调用审计</h2>
            <p>仅展示近 {{ 概览.audit.windowHours }} 小时的脱敏调用摘要。</p>
          </div>
          <span class="数量标记" :class="{ 降级: !概览.audit.available }">
            {{ 概览.audit.available ? "审计可用" : "审计暂不可用" }}
          </span>
        </header>
        <div class="panel-body">
          <p class="审计说明">{{ 概览.audit.notice }}</p>
          <div class="审计汇总">
            <div>
              <span>总调用</span><strong>{{ 概览.audit.totalCalls }}</strong>
            </div>
            <div>
              <span>成功</span><strong>{{ 概览.audit.successCalls }}</strong>
            </div>
            <div>
              <span>失败</span><strong>{{ 概览.audit.failedCalls }}</strong>
            </div>
            <div>
              <span>最近调用</span>
              <strong>{{
                概览.audit.lastCalledAt ? 日期时间文本(概览.audit.lastCalledAt) : "暂无"
              }}</strong>
            </div>
          </div>
        </div>
        <div class="panel-body flush">
          <table class="审计表">
            <thead>
              <tr>
                <th>调用时间</th>
                <th>调用工具</th>
                <th>操作账号</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="记录 in 概览.audit.recentCalls" :key="`${记录.calledAt}-${记录.toolCode}`">
                <td>{{ 日期时间文本(记录.calledAt) }}</td>
                <td>{{ 记录.toolName }}</td>
                <td>{{ 记录.operator }}</td>
                <td>
                  <span class="结果标签" :class="记录.resultCode">
                    {{ 记录.resultName }}
                  </span>
                </td>
              </tr>
              <tr v-if="!概览.audit.recentCalls.length">
                <td colspan="4" class="空状态">
                  {{
                    概览.audit.available
                      ? "近 24 小时暂无 MCP 调用记录。"
                      : "审计服务恢复后将在此展示调用摘要。"
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.MCP接入页 {
  display: grid;
  align-content: start;
  gap: 16px;
  min-height: 0;
  padding-top: 0 !important;
  background: transparent;
  color: #172b4d;
}

.配置返回行 {
  display: flex;
  align-items: flex-start;
  padding: 0 25px;
}

.配置返回行 .返回按钮 {
  margin: 0;
  transform: translateY(-6px);
}

.MCP页头 {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 24px;
  border: 1px solid #dce7f3;
  border-radius: 12px;
  background: linear-gradient(120deg, #fff, #f3f8ff);
}

.页面标签 {
  display: block;
  color: #2f69ed;
  font-size: 11px;
  font-weight: 700;
}

.MCP页头 h1 {
  margin: 6px 0 4px;
  font-size: 22px;
}

.MCP页头 p {
  margin: 0;
  color: #60748c;
  font-size: 12px;
}

.刷新按钮 {
  min-height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 8px;
  color: #fff;
  background: #2367d1;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.刷新按钮:disabled {
  opacity: 0.6;
  cursor: wait;
}

.页面错误 {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid #f2c8c8;
  border-radius: 8px;
  color: #b42323;
  background: #fff5f5;
  font-size: 12px;
}

.MCP内容网格 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.MCP内容网格 > .panel {
  min-width: 0;
  margin-top: 0;
}

.宽面板 {
  grid-column: 1 / -1;
}

.状态列表 {
  display: grid;
  gap: 8px;
}

.状态列表 > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 9px 11px;
  border: 1px solid #e4edf6;
  border-radius: 8px;
  background: #f8fbff;
}

.状态列表 span {
  color: #6a7e94;
  font-size: 11px;
}

.状态列表 strong {
  overflow-wrap: anywhere;
  color: #1f3b5f;
  font-size: 12px;
  text-align: right;
}

.状态值 {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  font-weight: 700;
}

.状态值.green {
  color: #116b4b;
  background: #e8f7ef;
}

.状态值.amber {
  color: #8a5c00;
  background: #fff5db;
}

.边界说明 {
  display: grid;
  gap: 9px;
  margin: 0;
  padding-left: 18px;
  color: #405b78;
  font-size: 12px;
  line-height: 1.7;
}

.数量标记 {
  padding: 4px 9px;
  border-radius: 999px;
  color: #2367d1;
  background: #eaf2ff;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.数量标记.降级 {
  color: #8a5c00;
  background: #fff5db;
}

.工具表,
.审计表 {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

.工具表 th,
.工具表 td,
.审计表 th,
.审计表 td {
  padding: 10px 12px;
  border-bottom: 1px solid #e9f0f7;
  text-align: left;
  vertical-align: middle;
}

.工具表 th,
.审计表 th {
  color: #6a7e94;
  font-weight: 700;
  white-space: nowrap;
}

.工具表 tbody tr:last-child td,
.审计表 tbody tr:last-child td {
  border-bottom: 0;
}

.工具表 code {
  color: #31597f;
  font-family: "Times New Roman", "楷体_GB2312", serif;
  font-size: 11px;
  overflow-wrap: anywhere;
}

.只读标签 {
  display: inline-flex;
  padding: 3px 8px;
  border-radius: 999px;
  color: #116b4b;
  background: #e8f7ef;
  font-size: 11px;
  font-weight: 700;
}

.结果标签 {
  display: inline-flex;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}

.结果标签.success {
  color: #116b4b;
  background: #e8f7ef;
}

.结果标签.failed {
  color: #a12424;
  background: #fff0f0;
}

.审计说明 {
  margin: 0 0 12px;
  color: #60748c;
  font-size: 11px;
}

.审计汇总 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.审计汇总 > div {
  display: grid;
  gap: 5px;
  padding: 10px 12px;
  border: 1px solid #e4edf6;
  border-radius: 8px;
  background: #f8fbff;
}

.审计汇总 span {
  color: #6a7e94;
  font-size: 11px;
}

.审计汇总 strong {
  overflow-wrap: anywhere;
  color: #1f3b5f;
  font-size: 12px;
}

.空状态 {
  padding: 20px;
  color: #7b8da2;
  text-align: center;
}

@media (max-width: 1100px) {
  .MCP内容网格,
  .审计汇总 {
    grid-template-columns: 1fr;
  }
}
</style>
