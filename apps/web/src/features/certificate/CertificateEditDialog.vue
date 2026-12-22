<script setup lang="ts">
import { ElMessage } from "element-plus";
import { computed, reactive, ref, watch } from "vue";

import {
  更新成员证书,
  生成组织幂等键,
  type 成员证书,
  type 证书模板,
} from "../../api/organization-client.js";

const 属性 = defineProps<{
  可见: boolean;
  证书: 成员证书 | null;
  模板列表: 证书模板[];
}>();
const 发出 = defineEmits<{
  "update:可见": [值: boolean];
  已保存: [];
}>();

const 提交中 = ref(false);
const 表单 = reactive({
  certificationTemplateId: "",
  certificateNo: "",
  issuedOn: "",
  expiresOn: "",
  issueStatusCode: "issued",
  examWrittenScore: null as number | null,
  examInterviewScore: null as number | null,
  issueBatch: "",
  certificationRegion: "",
  importRemark: "",
});

const 模板选项 = computed(() => {
  const 列表 = [...属性.模板列表];
  const 当前 = 属性.证书;
  if (当前?.certificationTemplateId && !列表.some((模板) => 模板.id === 当前.certificationTemplateId)) {
    列表.unshift({
      id: 当前.certificationTemplateId,
      templateCode: 当前.templateCode || "",
      templateName: 当前.templateName,
      category: 当前.category || "other",
      certificationFamily: 当前.certificationFamily ?? null,
      certificationLevel: 当前.certificationLevel ?? null,
      directionCode: 当前.directionCode ?? null,
      directionName: 当前.directionName ?? null,
      validityMonths: null,
      statusCode: "disabled",
      rowVersion: 0,
    });
  }
  return 列表;
});

function 日期值(值: string | null | undefined): string {
  return String(值 || "").slice(0, 10);
}

watch(
  () => [属性.可见, 属性.证书] as const,
  () => {
    if (!属性.可见 || !属性.证书) return;
    表单.certificationTemplateId = 属性.证书.certificationTemplateId || "";
    表单.certificateNo = 属性.证书.certificateNo || "";
    表单.issuedOn = 日期值(属性.证书.issuedOn);
    表单.expiresOn = 日期值(属性.证书.expiresOn);
    表单.issueStatusCode = 属性.证书.issueStatusCode || "issued";
    表单.examWrittenScore = 属性.证书.examWrittenScore ?? null;
    表单.examInterviewScore = 属性.证书.examInterviewScore ?? null;
    表单.issueBatch = 属性.证书.issueBatch || "";
    表单.certificationRegion = 属性.证书.certificationRegion || "";
    表单.importRemark = 属性.证书.importRemark || "";
  },
  { immediate: true },
);

function 关闭(): void {
  发出("update:可见", false);
}

async function 保存(): Promise<void> {
  if (!属性.证书 || 提交中.value) return;
  if (!表单.certificationTemplateId) {
    ElMessage.warning("请选择证书模板。");
    return;
  }
  if (!表单.issuedOn) {
    ElMessage.warning("请选择颁发日期。");
    return;
  }
  提交中.value = true;
  try {
    await 更新成员证书(
      属性.证书.id,
      {
        certificationTemplateId: 表单.certificationTemplateId,
        certificateNo: 表单.certificateNo.trim(),
        issuedOn: 表单.issuedOn,
        expiresOn: 表单.expiresOn || "",
        issueStatusCode: 表单.issueStatusCode,
        examWrittenScore: 表单.examWrittenScore,
        examInterviewScore: 表单.examInterviewScore,
        issueBatch: 表单.issueBatch.trim(),
        certificationRegion: 表单.certificationRegion.trim(),
        importRemark: 表单.importRemark.trim(),
      },
      { rowVersion: 属性.证书.rowVersion, 幂等键: 生成组织幂等键() },
    );
    ElMessage.success("证书已更新。");
    发出("已保存");
    关闭();
  } catch (异常) {
    ElMessage.error(异常 instanceof Error ? 异常.message : "证书更新失败。");
  } finally {
    提交中.value = false;
  }
}
</script>

<template>
  <div v-if="属性.可见" class="证书编辑遮罩" @click.self="关闭">
    <section class="证书编辑弹窗">
      <header>
        <div>
          <h2>编辑证书 · {{ 属性.证书?.displayName }}</h2>
          <p>只修改证书与期限，不会改变持有人、渠道归属和历史审计。</p>
        </div>
        <button type="button" @click="关闭">×</button>
      </header>
      <div class="证书编辑表单">
        <label class="全宽"
          >证书模板
          <select v-model="表单.certificationTemplateId">
            <option value="">请选择证书模板</option>
            <option v-for="模板 in 模板选项" :key="模板.id" :value="模板.id">
              {{ 模板.templateName }}
            </option>
          </select>
        </label>
        <label>证书编号<input v-model="表单.certificateNo" placeholder="可留空" /></label>
        <label>发证状态
          <select v-model="表单.issueStatusCode">
            <option value="issued">已发证</option>
            <option value="pending_issue">待发证</option>
          </select>
        </label>
        <label>颁发日期<input v-model="表单.issuedOn" type="date" /></label>
        <label>到期日期<input v-model="表单.expiresOn" type="date" placeholder="留空按模板有效期计算" /></label>
        <label>笔试成绩<input v-model.number="表单.examWrittenScore" type="number" min="0" max="100" /></label>
        <label>面试成绩<input v-model.number="表单.examInterviewScore" type="number" min="0" max="100" /></label>
        <label>发证批次<input v-model="表单.issueBatch" placeholder="如 第18期" /></label>
        <label>认证区域<input v-model="表单.certificationRegion" placeholder="如 北区、东区" /></label>
        <label class="全宽">备注<textarea v-model="表单.importRemark" rows="2"></textarea></label>
      </div>
      <footer>
        <button type="button" class="次按钮" @click="关闭">取消</button>
        <button type="button" class="主按钮" :disabled="提交中" @click="保存">
          {{ 提交中 ? "保存中…" : "保存证书" }}
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.证书编辑遮罩 {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(18, 33, 55, 0.42);
  backdrop-filter: blur(4px);
}
.证书编辑弹窗 {
  width: min(760px, 94vw);
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 24px 70px rgba(15, 32, 60, 0.24);
}
.证书编辑弹窗 header,
.证书编辑弹窗 footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid #e7eef6;
}
.证书编辑弹窗 footer {
  justify-content: flex-end;
  border-top: 1px solid #e7eef6;
  border-bottom: 0;
}
.证书编辑弹窗 h2 {
  margin: 0;
  font-size: 16px;
}
.证书编辑弹窗 p {
  margin: 5px 0 0;
  color: #75869a;
  font-size: 11px;
}
.证书编辑弹窗 header button {
  width: 32px;
  height: 32px;
  border: 0;
  color: #75869a;
  background: #f2f5f9;
  font-size: 20px;
  cursor: pointer;
}
.证书编辑表单 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  padding: 20px;
  max-height: calc(100vh - 220px);
  overflow-y: auto;
}
.证书编辑表单 label {
  display: grid;
  gap: 7px;
  color: #425970;
  font-size: 11px;
  font-weight: 700;
}
.证书编辑表单 .全宽 {
  grid-column: 1 / -1;
}
.证书编辑表单 input,
.证书编辑表单 select,
.证书编辑表单 textarea {
  min-height: 34px;
  padding: 6px 9px;
  border: 1px solid #d7e3ef;
  border-radius: 6px;
  font: inherit;
  color: #22384f;
  background: #fff;
}
.次按钮,
.主按钮 {
  min-height: 34px;
  padding: 0 15px;
  border-radius: 7px;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.次按钮 {
  border: 1px solid #d7e3ef;
  color: #31506e;
  background: #fff;
}
.主按钮 {
  border: 0;
  color: #fff;
  background: #2367d1;
}
</style>
