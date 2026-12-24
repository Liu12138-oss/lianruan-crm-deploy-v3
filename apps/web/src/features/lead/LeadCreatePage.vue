<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { type 商机归属候选, 查询商机归属候选 } from "../../api/business-client.js";
import {
  type 线索详情,
  创建线索,
  更新线索,
  查询线索详情,
  线索企业规模选项,
  线索价值等级选项,
  线索客户资质选项,
  线索行业选项,
  线索来源选项,
  线索类型选项,
} from "../../api/lead-client.js";
import { 查询区域列表, type 区域 } from "../../api/organization-client.js";
import { use外壳前缀 } from "../../shared/navigation/shell-prefix.js";
import { useSessionStore } from "../../stores/session.js";
import { 是超级管理员 } from "../../shared/permission/role.js";

const 路由 = useRoute();
const 路由器 = useRouter();
const 外壳前缀 = use外壳前缀();
const 会话 = useSessionStore();

const 编号 = computed(() => String(路由.params.id || ""));
const 编辑中 = computed(() => Boolean(编号.value));
const 加载中 = ref(false);
const 提交中 = ref(false);
const 区域列表 = ref<区域[]>([]);
const 归属候选 = ref<商机归属候选>({
  regionId: "",
  regionName: "",
  regionManagers: [],
  primaryPartners: [],
  secondaryPartners: [],
});

const 表单 = reactive({
  线索名称: "",
  客户名称: "",
  统一社会信用代码: "",
  所属区域: "",
  线索类型: "ordinary_sales",
  线索来源: "",
  联系人: "",
  联系电话: "",
  联系邮箱: "",
  需求摘要: "",
  渠道商: "",
  负责人: "",
  行业: "",
  企业规模: "",
  客户资质: "",
  省份: "",
  城市: "",
  区县: "",
  定价策略: "",
  安全需求预估: "",
  价值等级: "high",
  关键信号: "",
  招标状态: "",
  招标标题: "",
  招标编号: "",
  招标链接: "",
});

const 渠道选项 = computed(() => [
  ...归属候选.value.primaryPartners,
  ...归属候选.value.secondaryPartners,
]);

const 标题 = computed(() => (编辑中.value ? "编辑线索" : "新建线索"));
const 是招投标线索 = computed(() => 表单.线索类型 === "tender");
const 价值等级自动为高 = computed(() => !编辑中.value || 表单.线索来源 === "vulnerability_scan");
const 价值等级说明 = computed(() => {
  if (!编辑中.value) return "手动新建线索固定为重点机会线索，无需人工选择。";
  if (表单.线索来源 === "vulnerability_scan") return "漏扫来源固定为重点机会线索，不允许降级。";
  return "批量导入默认培育跟进线索；完成首次有效沟通后，可由区管或超管人工调整。";
});

function 生成输入(): Record<string, unknown> {
  return {
    leadName: 表单.线索名称.trim(),
    customer: 表单.客户名称.trim(),
    ...(表单.统一社会信用代码.trim()
      ? { creditCode: 表单.统一社会信用代码.trim().toUpperCase() }
      : {}),
    regionId: 表单.所属区域,
    leadType: 表单.线索类型,
    source: 表单.线索来源,
    contact: 表单.联系人.trim(),
    phone: 表单.联系电话.trim(),
    ...(表单.联系邮箱.trim() ? { email: 表单.联系邮箱.trim() } : {}),
    requirement: 表单.需求摘要.trim(),
    ...(表单.渠道商 ? { partnerId: 表单.渠道商 } : {}),
    ...(表单.负责人 && !表单.渠道商 ? { ownerUserId: 表单.负责人 } : {}),
    ...(表单.行业 ? { industry: 表单.行业 } : {}),
    ...(表单.企业规模 ? { enterpriseScale: 表单.企业规模 } : {}),
    ...(表单.客户资质 ? { customerQualification: 表单.客户资质 } : {}),
    ...(表单.省份.trim() ? { province: 表单.省份.trim() } : {}),
    ...(表单.城市.trim() ? { city: 表单.城市.trim() } : {}),
    ...(表单.区县.trim() ? { district: 表单.区县.trim() } : {}),
    ...(表单.定价策略.trim() ? { pricingStrategy: 表单.定价策略.trim() } : {}),
    ...(表单.安全需求预估 !== "" ? { securityDemandAmount: 表单.安全需求预估 } : {}),
    valueLevel: 表单.价值等级,
    ...(表单.关键信号.trim() ? { keySignals: 表单.关键信号.trim() } : {}),
    ...(表单.招标状态.trim() || 表单.招标标题.trim() || 表单.招标编号.trim() || 表单.招标链接.trim()
      ? {
          tenderInfo: {
            ...(表单.招标状态.trim() ? { 状态: 表单.招标状态.trim() } : {}),
            ...(表单.招标标题.trim() ? { 标题: 表单.招标标题.trim() } : {}),
            ...(表单.招标编号.trim() ? { 编号: 表单.招标编号.trim() } : {}),
            ...(表单.招标链接.trim() ? { 链接: 表单.招标链接.trim() } : {}),
          },
        }
      : {}),
  };
}

function 校验表单(): string {
  if (!表单.线索名称.trim()) return "请填写线索名称。";
  if (!表单.客户名称.trim()) return "请填写客户名称。";
  if (!表单.所属区域) return "请选择所属区域。";
  if (!表单.线索来源) return "请选择线索来源。";
  if (!是招投标线索.value && !表单.联系人.trim()) return "请填写联系人。";
  if (!是招投标线索.value && !表单.联系电话.trim()) return "请填写联系电话。";
  if (
    表单.联系电话.trim() &&
    !/^(?:1\d{10}|0\d{2,3}-?\d{7,8}(?:-\d{1,6})?|400-?\d{3}-?\d{4})$/.test(表单.联系电话.trim())
  ) {
    return "联系电话格式不正确，请填写 11 位手机号、400 电话或带区号的固定电话。";
  }
  if (表单.联系邮箱.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(表单.联系邮箱.trim())) {
    return "联系邮箱格式不正确。";
  }
  if (!表单.需求摘要.trim()) return "请填写需求摘要。";
  if (表单.需求摘要.trim().length > 2000) return "需求摘要不能超过 2000 个字符。";
  return "";
}

async function 加载区域(): Promise<void> {
  try {
    if (是超级管理员(会话.user)) {
      const 结果 = await 查询区域列表();
      区域列表.value = 结果.items.filter((项) => !项.statusCode || 项.statusCode === "active");
      return;
    }
    const 候选 = await 查询商机归属候选();
    归属候选.value = 候选;
    区域列表.value = 候选.regionId
      ? [{ id: 候选.regionId, regionCode: "", regionName: 候选.regionName }]
      : [];
    if (!表单.所属区域 && 候选.regionId) 表单.所属区域 = 候选.regionId;
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取所属区域失败。");
  }
}

async function 刷新归属候选(): Promise<void> {
  if (!表单.所属区域) {
    归属候选.value = {
      regionId: "",
      regionName: "",
      regionManagers: [],
      primaryPartners: [],
      secondaryPartners: [],
    };
    return;
  }
  try {
    归属候选.value = await 查询商机归属候选({ regionId: 表单.所属区域 });
    if (!渠道选项.value.some((项) => 项.partnerUuid === 表单.渠道商)) 表单.渠道商 = "";
    if (!归属候选.value.regionManagers.some((项) => 项.userId === 表单.负责人)) 表单.负责人 = "";
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取渠道与负责人候选失败。");
  }
}

async function 加载线索(): Promise<void> {
  if (!编辑中.value) return;
  加载中.value = true;
  try {
    const 线索 = await 查询线索详情(编号.value);
    填充表单(线索);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "读取线索失败。");
  } finally {
    加载中.value = false;
  }
}

function 填充表单(线索: 线索详情): void {
  表单.线索名称 = 线索.标题;
  表单.客户名称 = 线索.客户名称;
  表单.统一社会信用代码 = String(线索.原始数据.creditCode || "");
  表单.所属区域 = 线索.区域编号;
  表单.线索类型 = 线索.线索类型;
  表单.线索来源 = 线索.来源;
  表单.联系人 = 线索.联系人;
  表单.联系电话 = 线索.联系电话;
  表单.联系邮箱 = 线索.联系邮箱;
  表单.需求摘要 = 线索.需求摘要;
  表单.渠道商 = 线索.渠道编号;
  表单.负责人 = 线索.负责人编号;
  表单.行业 = 线索.行业;
  表单.企业规模 = 线索.企业规模;
  表单.客户资质 = 线索.客户资质;
  表单.省份 = 线索.省份;
  表单.城市 = 线索.城市;
  表单.区县 = 线索.区县;
  表单.定价策略 = 线索.定价策略;
  表单.安全需求预估 = 线索.安全需求预估 ? String(线索.安全需求预估) : "";
  表单.价值等级 = 线索.价值等级 || "unrated";
  表单.关键信号 = 线索.关键信号
    .map((项) => [项.类型, 项.内容, 项.级别].filter(Boolean).join("|"))
    .join("\n");
  表单.招标状态 = 线索.招标信息.状态 || "";
  表单.招标标题 = 线索.招标信息.标题 || "";
  表单.招标编号 = 线索.招标信息.编号 || "";
  表单.招标链接 = 线索.招标信息.链接 || "";
}

async function 提交(): Promise<void> {
  const 错误提示 = 校验表单();
  if (错误提示) {
    ElMessage.warning(错误提示);
    return;
  }
  提交中.value = true;
  try {
    if (编辑中.value) {
      const 线索 = await 更新线索(编号.value, 生成输入());
      ElMessage.success(`线索「${线索.标题}」已保存。`);
    } else {
      const 线索 = await 创建线索(生成输入());
      ElMessage.success(`线索「${线索.标题}」已创建，当前状态为待跟进。`);
    }
    await 路由器.push(`${外壳前缀.value}/leads`);
  } catch (错误) {
    ElMessage.error(错误 instanceof Error ? 错误.message : "保存线索失败。");
  } finally {
    提交中.value = false;
  }
}

function 返回(): void {
  void 路由器.push(`${外壳前缀.value}/leads`);
}

watch(
  () => 表单.所属区域,
  () => {
    void 刷新归属候选();
  },
);

watch(
  () => 表单.线索来源,
  (来源) => {
    if (!编辑中.value || 来源 === "vulnerability_scan") 表单.价值等级 = "high";
  },
);

onMounted(async () => {
  await 加载区域();
  await 加载线索();
  if (!编辑中.value && !表单.所属区域 && 区域列表.value.length === 1) {
    表单.所属区域 = 区域列表.value[0]?.id || "";
  }
});
</script>

<template>
  <div class="vui war-artboard-plain 线索表单页">
    <header class="war-form-head">
      <div>
        <button class="返回按钮" type="button" @click="返回">← 返回线索列表</button>
        <h1>{{ 标题 }}</h1>
        <p>
          未指定渠道时由内部负责人跟进；指定渠道后由渠道员工申请认领，所属区管审批通过后才能跟进和转客户报备。
        </p>
      </div>
      <div class="button-row">
        <button type="button" class="button primary" :disabled="提交中 || 加载中" @click="提交">
          {{ 提交中 ? "保存中…" : 编辑中 ? "保存线索" : "创建线索" }}
        </button>
      </div>
    </header>

    <section class="panel" v-loading="加载中">
      <div class="section">
        <div class="section-head"><strong>线索与客户</strong><span>* 为必填项</span></div>
        <div class="section-body">
          <div class="form-grid">
            <div class="form-field full">
              <label class="form-label required">线索名称</label>
              <input
                v-model="表单.线索名称"
                class="form-control"
                maxlength="120"
                placeholder="如：某银行终端安全改造线索"
              />
            </div>
            <div class="form-field">
              <label class="form-label required">客户名称</label>
              <input
                v-model="表单.客户名称"
                class="form-control"
                maxlength="120"
                placeholder="请输入客户全称"
              />
            </div>
            <div class="form-field">
              <label class="form-label">统一社会信用代码</label>
              <input
                v-model="表单.统一社会信用代码"
                class="form-control"
                maxlength="18"
                placeholder="选填，18 位信用代码"
              />
            </div>
            <div class="form-field">
              <label class="form-label required">所属区域</label>
              <select v-model="表单.所属区域" class="form-control">
                <option value="" disabled>请选择所属区域</option>
                <option v-for="区域 in 区域列表" :key="区域.id" :value="区域.id">
                  {{ 区域.regionName }}
                </option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label required">线索类型</label>
              <select v-model="表单.线索类型" class="form-control">
                <option v-for="类型 in 线索类型选项" :key="类型.值" :value="类型.值">
                  {{ 类型.标签 }}
                </option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label required">线索来源</label>
              <select v-model="表单.线索来源" class="form-control">
                <option value="" disabled>请选择线索来源</option>
                <option v-for="来源 in 线索来源选项" :key="来源.值" :value="来源.值">
                  {{ 来源.标签 }}
                </option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">归属渠道商</label>
              <select v-model="表单.渠道商" class="form-control" :disabled="编辑中">
                <option value="">暂不指定渠道商</option>
                <option v-for="渠道 in 渠道选项" :key="渠道.partnerUuid" :value="渠道.partnerUuid">
                  {{ 渠道.partnerName }}（{{
                    渠道.partnerLevelCode === "primary" ? "一级分销" : "二级分销"
                  }}）
                </option>
              </select>
              <span v-if="编辑中" class="form-hint"
                >归属渠道请在“线索管理”详情中使用“分派渠道”，以便记录分派原因和审批留痕。</span
              >
            </div>
            <div class="form-field">
              <label class="form-label">负责人</label>
              <select v-model="表单.负责人" class="form-control" :disabled="Boolean(表单.渠道商)">
                <option value="">
                  {{ 表单.渠道商 ? "指定渠道商后由渠道自行分配" : "暂不指定负责人" }}
                </option>
                <option
                  v-for="负责人 in 归属候选.regionManagers"
                  :key="负责人.userId"
                  :value="负责人.userId"
                >
                  {{ 负责人.displayName }}（{{ 负责人.username }}）
                </option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-head">
          <strong>企业画像</strong><span>用于线索研判、批量导入与客户档案带入</span>
        </div>
        <div class="section-body">
          <div class="form-grid">
            <div class="form-field">
              <label class="form-label">行业</label>
              <select v-model="表单.行业" class="form-control">
                <option value="">未填写</option>
                <option v-for="行业 in 线索行业选项" :key="行业" :value="行业">{{ 行业 }}</option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">企业规模</label>
              <select v-model="表单.企业规模" class="form-control">
                <option value="">未填写</option>
                <option v-for="规模 in 线索企业规模选项" :key="规模" :value="规模">
                  {{ 规模 }}
                </option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">客户资质</label>
              <select v-model="表单.客户资质" class="form-control">
                <option value="">未填写</option>
                <option v-for="资质 in 线索客户资质选项" :key="资质" :value="资质">
                  {{ 资质 }}
                </option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">价值等级</label>
              <select v-model="表单.价值等级" class="form-control" :disabled="价值等级自动为高">
                <option v-for="等级 in 线索价值等级选项" :key="等级.值" :value="等级.值">
                  {{ 等级.标签 }}
                </option>
              </select>
              <span class="form-hint">{{ 价值等级说明 }}</span>
            </div>
            <div class="form-field">
              <label class="form-label">省份</label>
              <input
                v-model="表单.省份"
                class="form-control"
                maxlength="40"
                placeholder="如：山东省"
              />
            </div>
            <div class="form-field">
              <label class="form-label">城市</label>
              <input
                v-model="表单.城市"
                class="form-control"
                maxlength="40"
                placeholder="如：济南市"
              />
            </div>
            <div class="form-field">
              <label class="form-label">区县</label>
              <input
                v-model="表单.区县"
                class="form-control"
                maxlength="40"
                placeholder="如：历下区"
              />
            </div>
            <div class="form-field">
              <label class="form-label">定价策略</label>
              <input
                v-model="表单.定价策略"
                class="form-control"
                maxlength="100"
                placeholder="如：AI / 未上市商贸企业 / 大于10个资产"
              />
            </div>
            <div class="form-field">
              <label class="form-label">安全需求预估（万元）</label>
              <input
                v-model="表单.安全需求预估"
                class="form-control"
                type="number"
                min="0"
                step="0.01"
                placeholder="选填"
              />
            </div>
            <div class="form-field full">
              <label class="form-label">关键信号</label>
              <textarea
                v-model="表单.关键信号"
                class="form-control"
                rows="3"
                placeholder="每行一条，格式：类型|内容|级别，例如：高危端口|5985暴露|高"
              />
              <span class="form-hint">最多 20 条；列表只展示前两条，其余显示数量。</span>
            </div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-head">
          <strong>招标信息</strong><span>招投标类线索可补充公告信息</span>
        </div>
        <div class="section-body">
          <div class="form-grid">
            <div class="form-field">
              <label class="form-label">招标状态</label>
              <input
                v-model="表单.招标状态"
                class="form-control"
                maxlength="30"
                placeholder="如：招标中"
              />
            </div>
            <div class="form-field">
              <label class="form-label">招标标题</label>
              <input
                v-model="表单.招标标题"
                class="form-control"
                maxlength="200"
                placeholder="选填"
              />
            </div>
            <div class="form-field">
              <label class="form-label">招标编号</label>
              <input
                v-model="表单.招标编号"
                class="form-control"
                maxlength="80"
                placeholder="选填"
              />
            </div>
            <div class="form-field">
              <label class="form-label">招标链接</label>
              <input
                v-model="表单.招标链接"
                class="form-control"
                maxlength="500"
                placeholder="选填"
              />
            </div>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-head">
          <strong>联系人与需求</strong><span>用于后续跟进和转客户报备</span>
        </div>
        <div class="section-body">
          <div class="form-grid">
            <div class="form-field">
              <label :class="['form-label', { required: !是招投标线索 }]">联系人</label>
              <input
                v-model="表单.联系人"
                class="form-control"
                maxlength="50"
                :placeholder="是招投标线索 ? '可留空，后续补充' : '联系人姓名'"
              />
            </div>
            <div class="form-field">
              <label :class="['form-label', { required: !是招投标线索 }]">联系电话</label>
              <input
                v-model="表单.联系电话"
                class="form-control"
                maxlength="24"
                :placeholder="是招投标线索 ? '可留空，后续补充' : '手机号、400 或固定电话'"
              />
            </div>
            <div class="form-field">
              <label class="form-label">联系邮箱</label>
              <input
                v-model="表单.联系邮箱"
                class="form-control"
                maxlength="254"
                type="email"
                placeholder="选填"
              />
            </div>
            <div class="form-field full">
              <label class="form-label required">需求摘要</label>
              <textarea
                v-model="表单.需求摘要"
                class="form-control"
                rows="5"
                maxlength="2000"
                placeholder="项目背景、采购范围、时间节点与关键诉求"
              ></textarea>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.war-form-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 18px;
  padding: 22px 24px;
  border: 1px solid #dce7f3;
  border-radius: 12px;
  background: linear-gradient(120deg, #fff, #f3f8ff);
}

.war-form-head h1 {
  margin: 7px 0 5px;
  font-size: 22px;
}

.war-form-head p {
  margin: 0;
  color: #60748c;
  font-size: 11px;
}

.线索表单页 :deep(.form-control) {
  min-height: 32px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #ffffff;
  font: inherit;
  font-size: 11px;
}

.线索表单页 :deep(textarea.form-control) {
  resize: vertical;
}

.form-hint {
  display: block;
  margin-top: 5px;
  color: var(--text-3);
  font-size: 10px;
  line-height: 1.5;
}
</style>
