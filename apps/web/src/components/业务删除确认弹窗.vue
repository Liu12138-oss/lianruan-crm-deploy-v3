<script setup lang="ts">
import { computed, ref, watch } from "vue";

const 属性 = defineProps<{
  modelValue: boolean;
  业务类型: string;
  业务名称: string;
  直接删除: boolean;
  允许物理删除?: boolean;
  提交中?: boolean;
}>();

const 发射 = defineEmits<{
  "update:modelValue": [value: boolean];
  确认: [原因: string, 物理删除: boolean];
}>();

const 删除原因 = ref("");
const 已确认影响 = ref(false);
const 物理删除 = ref(false);
const 原因错误 = ref("");

const 动作名称 = computed(() =>
  物理删除.value ? "物理删除（不可恢复）" : 属性.直接删除 ? "直接删除并归档" : "提交删除审批",
);
const 影响说明 = computed(() =>
  物理删除.value
    ? `删除后「${属性.业务名称}」及其报备、商机、报价将从数据库物理删除，无法恢复；订单保留，但会解除与客户/报价的关联，订单中的客户名称快照保留。`
    : 属性.直接删除
      ? `删除后「${属性.业务名称}」将从正常业务列表隐藏，但不会物理清除，审批留痕和操作审计仍可追溯。`
      : `提交后「${属性.业务名称}」不会立即删除，需由超级管理员在审核中心审批通过后才会归档。`,
);

watch(
  () => 属性.modelValue,
  (打开) => {
    if (!打开) return;
    删除原因.value = "";
    已确认影响.value = false;
    物理删除.value = false;
    原因错误.value = "";
  },
);

function 关闭() {
  if (属性.提交中) return;
  发射("update:modelValue", false);
}

function 提交() {
  const 原因 = 删除原因.value.trim();
  if (!原因) {
    原因错误.value = "请填写删除原因，便于审批和后续审计追溯。";
    return;
  }
  if (原因.length > 500) {
    原因错误.value = "删除原因不能超过 500 个字符。";
    return;
  }
  if (!已确认影响.value) {
    原因错误.value = "请先确认已了解删除影响。";
    return;
  }
  原因错误.value = "";
  发射("确认", 原因, 物理删除.value);
}
</script>

<template>
  <div v-if="modelValue" class="删除弹窗遮罩" @click.self="关闭">
    <section class="删除弹窗" role="dialog" aria-modal="true" aria-labelledby="删除业务标题">
      <header class="删除弹窗头">
        <div>
          <span class="删除提示标记">删除</span>
          <h2 id="删除业务标题">{{ 动作名称 }}·{{ 业务类型 }}</h2>
          <p>{{ 业务名称 }}</p>
        </div>
        <button type="button" class="删除弹窗关闭" aria-label="关闭" :disabled="提交中" @click="关闭">
          ×
        </button>
      </header>

      <div class="删除弹窗正文">
        <p class="删除影响说明">{{ 影响说明 }}</p>
        <label class="删除字段">
          <span>删除原因 <em>必填</em></span>
          <textarea
            v-model="删除原因"
            rows="4"
            maxlength="500"
            placeholder="请说明删除原因，例如重复录入、测试数据、业务已撤销等。"
            :disabled="提交中"
          />
          <small>{{ 删除原因.length }}/500</small>
        </label>
        <label v-if="允许物理删除" class="删除确认项 物理删除项">
          <input v-model="物理删除" type="checkbox" :disabled="提交中" />
          <span>物理删除（不可恢复；会删除商机和报价，订单保留但解除关联）</span>
        </label>
        <label class="删除确认项">
          <input v-model="已确认影响" type="checkbox" :disabled="提交中" />
          <span>我已确认删除影响，并知悉系统将保留审批记录与操作审计。</span>
        </label>
        <p v-if="原因错误" class="删除错误">{{ 原因错误 }}</p>
      </div>

      <footer class="删除弹窗底部">
        <button type="button" class="删除次要按钮" :disabled="提交中" @click="关闭">取消</button>
        <button type="button" class="删除危险按钮" :disabled="提交中" @click="提交">
          {{ 提交中 ? "处理中…" : 动作名称 }}
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.删除弹窗遮罩 {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgb(15 23 42 / 46%);
  backdrop-filter: blur(2px);
}

.删除弹窗 {
  width: min(520px, 100%);
  overflow: hidden;
  border: 1px solid #e5c7c7;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 24px 80px rgb(15 23 42 / 24%);
}

.删除弹窗头 {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid #f1e4e4;
  background: linear-gradient(180deg, #fff8f8 0%, #fff 100%);
}

.删除提示标记 {
  display: inline-flex;
  margin-bottom: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #fdecec;
  color: #b42318;
  font-size: 12px;
  font-weight: 700;
}

.删除弹窗头 h2 {
  margin: 0;
  color: #1f2937;
  font-size: 18px;
  line-height: 1.4;
}

.删除弹窗头 p {
  margin: 6px 0 0;
  color: #64748b;
  font-size: 14px;
}

.删除弹窗关闭 {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #64748b;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}

.删除弹窗关闭:hover:not(:disabled) {
  background: #f1f5f9;
  color: #0f172a;
}

.删除弹窗正文 {
  display: grid;
  gap: 14px;
  padding: 18px 22px;
}

.删除影响说明 {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid #f3d6d6;
  border-radius: 9px;
  background: #fffafa;
  color: #7f1d1d;
  font-size: 13px;
  line-height: 1.7;
}

.删除字段 {
  display: grid;
  gap: 7px;
}

.删除字段 > span {
  color: #334155;
  font-size: 13px;
  font-weight: 700;
}

.删除字段 em {
  margin-left: 4px;
  color: #b42318;
  font-style: normal;
  font-size: 12px;
}

.删除字段 textarea {
  width: 100%;
  resize: vertical;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid #d7dee8;
  border-radius: 9px;
  background: #fff;
  color: #0f172a;
  font: inherit;
  line-height: 1.6;
}

.删除字段 textarea:focus {
  border-color: #d92d20;
  outline: 2px solid rgb(217 45 32 / 12%);
}

.删除字段 small {
  justify-self: end;
  color: #94a3b8;
  font-size: 12px;
}

.删除确认项 {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: #475569;
  font-size: 13px;
  line-height: 1.6;
  cursor: pointer;
}

.删除确认项 input {
  margin-top: 3px;
  accent-color: #d92d20;
}

.物理删除项 {
  color: #b42318;
  font-weight: 700;
}

.删除错误 {
  margin: 0;
  color: #b42318;
  font-size: 13px;
}

.删除弹窗底部 {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 22px 18px;
  border-top: 1px solid #eef2f7;
  background: #fbfdff;
}

.删除次要按钮,
.删除危险按钮 {
  min-width: 92px;
  padding: 9px 14px;
  border-radius: 9px;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.删除次要按钮 {
  border: 1px solid #d7dee8;
  background: #fff;
  color: #475569;
}

.删除危险按钮 {
  border: 1px solid #b42318;
  background: #b42318;
  color: #fff;
}

.删除次要按钮:disabled,
.删除危险按钮:disabled,
.删除弹窗关闭:disabled {
  opacity: 0.58;
  cursor: not-allowed;
}
</style>
