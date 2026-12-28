<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElDialog, ElMessage, ElPopconfirm } from 'element-plus'
import {
  ArrowDown,
  ArrowUp,
  Layers,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-vue-next'
import { api } from '../api'
import { useDevice, useMission, useUser } from '../pinia'
import type { Step, Task, Template } from '../types/protocol'

const props = defineProps<{ blocked: boolean }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const user = useUser()
const d = useDevice()
const mission = useMission()
const templates = ref<Template[]>([])
const loading = ref(false)
const failed = ref(false)
const saving = ref(false)
const running = ref(false)
const visible = ref(false)
const editing = ref<string | null>(null)
const name = ref('')
const steps = ref<Step[]>([])
const actions = {
  move: { label: '直行', unit: 'm', min: -10, max: 10, initial: 1 },
  turn: { label: '转向', unit: '°', min: -360, max: 360, initial: 90 },
  wait: { label: '等待', unit: 's', min: 0, max: 60, initial: 1 },
  avoid_check: { label: '避障检测', unit: '', min: 0, max: 0, initial: 0 },
  stop: { label: '停止', unit: '', min: 0, max: 0, initial: 0 },
}
const busy = computed(() => loading.value || saving.value || running.value)
const blocked = computed(
  () => busy.value || props.blocked || !user.canControl || !d.online || d.locked || mission.active,
)
function valid(list: Step[]) {
  return (
    list.length > 0 &&
    list.length <= 20 &&
    list.every(({ action, value }) => {
      const rule = actions[action]
      return rule && Number.isFinite(value) && value >= rule.min && value <= rule.max
    })
  )
}
function describe(step: Step) {
  const rule = actions[step.action]
  return rule.label + (rule.unit ? ` ${step.value}${rule.unit}` : '')
}
async function load() {
  loading.value = true
  failed.value = false
  try {
    templates.value = (await api.get<Template[]>('/templates')).data
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

function open(item?: Template) {
  editing.value = item?.id ?? null
  name.value = item?.name ?? ''
  steps.value = item ? item.steps.map((step) => ({ ...step })) : [{ action: 'move', value: 1 }]
  visible.value = true
}
function reorder(index: number, delta: number) {
  const [step] = steps.value.splice(index, 1)
  if (step) steps.value.splice(index + delta, 0, step)
}
async function persist(removeId?: string) {
  if (!user.admin || busy.value) return
  const body = { name: name.value.trim(), steps: steps.value }
  if (removeId === undefined && (!body.name || !valid(body.steps))) return
  saving.value = true
  try {
    if (removeId !== undefined) await api.delete(`/templates/${encodeURIComponent(removeId)}`)
    else if (editing.value !== null)
      await api.put(`/templates/${encodeURIComponent(editing.value)}`, body)
    else await api.post('/templates', body)
    visible.value = false
    ElMessage.success(removeId === undefined ? '模板已保存' : '模板已删除')
    await load()
  } finally {
    saving.value = false
  }
}
async function run(item: Template) {
  if (blocked.value || !valid(item.steps)) return
  running.value = true
  emit('busy', true)
  try {
    const { data } = await api.post<Task>('/tasks', {
      type: 'sequence',
      name: item.name,
      steps: item.steps,
    })
    if (mission.task?.id !== data.id && (!mission.task || mission.task.ts <= data.ts))
      mission.task = data
    ElMessage.success('任务已下发')
  } finally {
    running.value = false
    emit('busy', false)
  }
}
</script>

<template>
  <section class="panel templates">
    <div class="head">
      <Layers :size="19" class="accent" />任务模板
      <button class="icon" aria-label="刷新模板" :disabled="busy" @click="load">
        <RefreshCw :size="15" />
      </button>
      <button v-if="user.admin" class="btn primary add" :disabled="busy" @click="open()">
        <Plus :size="15" />新建
      </button>
    </div>
    <div class="list">
      <div v-if="loading || failed || !templates.length" class="empty muted">
        {{ loading ? '正在加载…' : failed ? '加载失败，请刷新重试' : '暂无任务模板' }}
      </div>
      <div v-else v-for="item in templates" :key="item.id" class="entry">
        <details>
          <summary>
            {{ item.name }} <small class="muted">{{ item.steps.length }} 步</small>
          </summary>
          <p class="muted">{{ item.steps.map(describe).join(' → ') }}</p>
        </details>
        <button
          v-if="user.admin"
          class="icon"
          aria-label="编辑模板"
          title="编辑"
          :disabled="busy"
          @click="open(item)"
        >
          <Pencil :size="16" />
        </button>
        <ElPopconfirm
          v-if="user.admin"
          title="确认删除此模板？"
          confirm-button-text="删除"
          cancel-button-text="取消"
          @confirm="persist(item.id)"
        >
          <template #reference
            ><button class="icon remove" title="删除" aria-label="删除模板" :disabled="busy">
              <Trash2 :size="16" /></button
          ></template>
        </ElPopconfirm>
        <button
          v-if="user.canControl"
          class="btn run"
          :disabled="blocked || !valid(item.steps)"
          @click="run(item)"
        >
          <Play :size="14" />执行
        </button>
      </div>
    </div>
    <ElDialog
      v-if="user.admin"
      v-model="visible"
      :title="editing === null ? '新建任务模板' : '编辑任务模板'"
      width="min(550px, 96vw)"
      append-to-body
      :close-on-click-modal="false"
      :show-close="!saving"
      :close-on-press-escape="!saving"
    >
      <form class="editor" @submit.prevent="persist()">
        <input v-model="name" required placeholder="模板名称" aria-label="模板名称" />
        <div class="between">
          <strong>动作序列 · {{ steps.length }}/20</strong
          ><button
            type="button"
            class="btn"
            :disabled="steps.length >= 20"
            @click="steps.push({ action: 'move', value: 1 })"
          >
            ＋ 添加步骤
          </button>
        </div>
        <div class="steps">
          <div v-for="(step, i) in steps" :key="i" class="step">
            <small class="mono muted">{{ i + 1 }}</small>
            <select
              v-model="step.action"
              aria-label="动作"
              @change="step.value = actions[step.action].initial"
            >
              <option v-for="(rule, action) in actions" :key="action" :value="action">
                {{ rule.label }}
              </option>
            </select>
            <input
              v-if="actions[step.action].unit"
              v-model.number="step.value"
              required
              type="number"
              step="any"
              :min="actions[step.action].min"
              :max="actions[step.action].max"
              aria-label="动作参数"
            />
            <span v-else />
            <small>{{ actions[step.action].unit }}</small>
            <button
              class="icon"
              type="button"
              aria-label="上移"
              :disabled="!i"
              @click="reorder(i, -1)"
            >
              <ArrowUp :size="15" />
            </button>
            <button
              class="icon"
              type="button"
              aria-label="下移"
              :disabled="i === steps.length - 1"
              @click="reorder(i, 1)"
            >
              <ArrowDown :size="15" />
            </button>
            <button
              class="icon remove"
              type="button"
              aria-label="删除步骤"
              :disabled="steps.length === 1"
              @click="steps.splice(i, 1)"
            >
              <X :size="16" />
            </button>
          </div>
        </div>
        <small class="muted">直行 ±10 m（负值后退） · 转向 ±360°（正值左转） · 等待 0–60 s</small>
        <div class="row footer">
          <button class="btn" type="button" :disabled="saving" @click="visible = false">取消</button
          ><button class="btn primary" :disabled="busy || !name.trim() || !valid(steps)">
            保存模板
          </button>
        </div>
      </form>
    </ElDialog>
  </section>
</template>

<style scoped lang="scss">
.templates {
  min-width: 0;
}
.add {
  margin-left: auto;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
}
.icon {
  background: none;
  padding: 0;
  border: 0;
  color: var(--muted);
  cursor: pointer;
  width: 28px;
  height: 32px;
}
.icon:hover,
.btn.run {
  color: var(--accent);
}
.remove:hover {
  color: var(--red);
}
button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.list {
  max-height: 255px;
  overflow: auto;
  padding: 0 18px 10px;
}
.empty {
  text-align: center;
  padding: 26px 0;
}
.entry {
  display: flex;
  gap: 4px;
  align-items: flex-start;
  padding: 10px 0;
  border-top: 1px solid var(--line);
  font-size: 14px;
}
details {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  line-height: 32px;
}
p {
  margin: 4px 0;
  font-size: 13px;
  line-height: 1.8;
}
.editor {
  display: grid;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr);
}
.steps {
  max-height: 42vh;
  overflow: auto;
}
.step {
  display: grid;
  grid-template-columns: 20px 1fr 1fr 14px repeat(3, 28px);
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
}
input,
select {
  min-width: 0;
  background: var(--bg);
  border: 1px solid var(--line);
  color: var(--text);
  border-radius: 6px;
  padding: 9px 6px;
}
input:invalid:not(:placeholder-shown) {
  border-color: var(--red);
}
.footer {
  justify-content: flex-end;
}
@media (max-width: 420px) {
  .step {
    gap: 1px;
    grid-template-columns: 16px 1.2fr 1fr 12px repeat(3, 25px);
  }
  .step .icon {
    width: 25px;
  }
}
</style>
