<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Download, Gamepad2, LockKeyhole, OctagonAlert, ScrollText } from 'lucide-vue-next'
import { ElPagination, ElPopconfirm } from 'element-plus'
import Joystick from '../components/Joystick.vue'
import TaskPanel from '../components/TaskPanel.vue'
import TemplateEditor from '../components/TemplateEditor.vue'
import { useDevice, useMission, useUser } from '../pinia'
import { api } from '../api'
import type { Command } from '../types/protocol'

const d = useDevice()
const user = useUser()
const mission = useMission()
const dispatching = ref(false)
const stopping = ref(false)
const unlocking = ref(false)
const stopFailed = ref(false)
const latched = ref(false)
const locked = computed(
  () => d.locked || stopFailed.value || latched.value || stopping.value || unlocking.value,
)
const reason = computed(() =>
  !user.canControl
    ? '只读模式'
    : locked.value
      ? '急停锁定'
      : !d.online
        ? '设备离线'
        : mission.active || dispatching.value
          ? '任务占用'
          : '',
)
const axes = [
  { key: 'v', label: '线速度', unit: 'm/s', max: 2, step: 0.1 },
  { key: 'w', label: '转向角速度', unit: '°/s', max: 120, step: 1 },
  { key: 'pitch', label: '俯仰角速度', unit: '°/s', max: 45, step: 1 },
] as const
const limits = ref({ v: 1, w: 60, pitch: 20 })
const direction = ref({ x: 0, y: 0, pitch: 0 })
const zero = { v: 0, w: 0, pitch: 0 }
const output = computed(() => ({
  v: Number((direction.value.y * limits.value.v).toFixed(2)),
  w: Math.round(-direction.value.x * limits.value.w),
  pitch: direction.value.pitch * limits.value.pitch,
}))
const moving = ref(false)
const failed = ref(false)
let timer: number | undefined
let session = 0
let sending = false

// 不排队补发旧速度。松手、失焦或状态锁定时立即撤销本轮输入。
function halt() {
  session++
  direction.value = { x: 0, y: 0, pitch: 0 }
  window.clearInterval(timer)
  if (!moving.value) return
  moving.value = false
  if (user.canControl && !d.locked) void api.post('/move', zero).catch(() => {})
}
async function tick() {
  if (!moving.value || sending || reason.value) return
  const id = session
  sending = true
  try {
    await api.post('/move', output.value, { timeout: 350 })
  } catch {
    if (id === session) {
      failed.value = true
      halt()
    }
  } finally {
    sending = false
  }
}
function drive(x: number, y: number, pitch: number) {
  if (!x && !y && !pitch) {
    failed.value = false
    halt()
    return
  }
  if (reason.value || failed.value) return
  direction.value = { x, y, pitch }
  if (moving.value) return
  moving.value = true
  timer = window.setInterval(tick, 100)
  void tick()
}
watch(
  reason,
  (value) => {
    if (value) halt()
  },
  { flush: 'sync' },
)
watch(
  () => d.locked,
  (value) => {
    if (value) latched.value = false
  },
  { flush: 'sync' },
)
async function estop() {
  if (!user.canControl || stopping.value) return
  stopping.value = true
  latched.value = true
  stopFailed.value = false
  try {
    await mission.estop()
    latched.value = !d.locked
  } catch (error) {
    // Store 会乐观置锁；请求失败不能将其视为设备已确认急停。
    stopFailed.value = true
    latched.value = true
    throw error
  } finally {
    stopping.value = false
  }
}
async function reset() {
  if (!user.canControl || !d.online || stopping.value || unlocking.value) return
  unlocking.value = true
  try {
    await mission.reset()
    latched.value = false
  } finally {
    unlocking.value = false
  }
}

const logs = ref<Command[]>([])
const page = ref(1)
const size = 8
const total = ref(0)
const logError = ref(false)
const exporting = ref(false)
let snapshot = 0
let reading = false
let poll: number | undefined
let request = 0
async function loadLogs(auto = false) {
  if (auto && (reading || page.value !== 1 || document.hidden || logError.value)) return
  const id = ++request
  reading = true
  if (page.value === 1) snapshot = Date.now()
  try {
    const { data } = await api.get<{ items: Command[]; total: number }>('/history/logs', {
      params: { from: 0, to: snapshot, page: page.value, size },
    })
    if (id !== request) return
    logs.value = data.items
    total.value = data.total
    logError.value = false
  } catch {
    if (id === request) logError.value = true
  } finally {
    if (id === request) reading = false
  }
}
watch(page, () => loadLogs())
async function download() {
  exporting.value = true
  try {
    const to = Date.now()
    const { data } = await api.get<Blob>('/logs/export', {
      params: { from: 0, to },
      responseType: 'blob',
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = `commands-${to}.csv`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } finally {
    exporting.value = false
  }
}
onMounted(() => {
  void loadLogs()
  poll = window.setInterval(() => loadLogs(true), 2500)
})
onBeforeUnmount(() => {
  halt()
  window.clearInterval(poll)
})
</script>

<template>
  <div class="control">
    <section class="panel manual">
      <div class="head">
        <Gamepad2 class="accent" :size="20" />手动控制
        <span class="status" :class="{ ready: !reason && !failed }">{{
          reason || (failed ? '发送失败，请松开重试' : moving ? '操控中' : '就绪')
        }}</span>
      </div>
      <div class="drive">
        <Joystick :disabled="!!reason" @change="drive" />
        <div class="limits">
          <label v-for="axis in axes" :key="axis.key">
            <span class="between"
              >{{ axis.label }}上限
              <span class="mono">{{ limits[axis.key] }} {{ axis.unit }}</span></span
            >
            <input
              v-model.number="limits[axis.key]"
              type="range"
              min="0"
              :max="axis.max"
              :step="axis.step"
              :disabled="!!reason"
            />
          </label>
          <div class="muted hint">拖动摇杆或按方向键移动，按住 Q / E 调整俯仰。松开即停。</div>
        </div>
      </div>
      <div class="readout">
        <div v-for="axis in axes" :key="axis.key">
          <div class="muted">{{ axis.label }}指令</div>
          <strong class="mono" :class="{ accent: output[axis.key] }">{{
            output[axis.key].toFixed(axis.key === 'v' ? 2 : 0)
          }}</strong>
          <small class="muted">{{ axis.unit }}</small>
        </div>
      </div>
    </section>
    <div v-if="user.canControl" class="safety">
      <button
        v-if="!d.locked || stopping || stopFailed"
        class="btn danger emergency"
        :disabled="stopping"
        @click="estop"
      >
        <OctagonAlert :size="28" />{{
          stopping ? '正在急停…' : stopFailed || latched ? '急停未确认 · 重试' : '紧急停止'
        }}
      </button>
      <ElPopconfirm
        v-else
        title="确认设备周围安全，解除急停？"
        width="230"
        confirm-button-text="解除"
        cancel-button-text="取消"
        @confirm="reset"
      >
        <template #reference
          ><button class="btn emergency unlock" :disabled="!d.online || unlocking">
            <LockKeyhole :size="24" />{{ unlocking ? '正在解除…' : '已急停 · 解除锁定' }}
          </button></template
        >
      </ElPopconfirm>
    </div>
    <div class="side">
      <TaskPanel />
      <TemplateEditor :blocked="locked || moving" @busy="dispatching = $event" />
    </div>
    <section class="panel logs">
      <div class="head">
        <ScrollText class="accent" :size="19" />指令日志
        <button class="btn row" :disabled="exporting" @click="download">
          <Download :size="15" />导出 CSV
        </button>
      </div>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>时间</th>
              <th>操作人</th>
              <th>指令</th>
              <th>参数</th>
              <th>结果</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="logError">
              <td colspan="5" class="empty">
                <button class="btn" @click="loadLogs()">加载失败，重新加载</button>
              </td>
            </tr>
            <tr v-else-if="!logs.length">
              <td colspan="5" class="empty muted">暂无指令记录</td>
            </tr>
            <tr v-else v-for="(log, i) in logs" :key="`${log.ts}-${i}`">
              <td class="mono">
                {{ new Date(log.ts).toLocaleString('zh-CN', { hour12: false }) }}
              </td>
              <td>{{ log.user }}</td>
              <td>{{ log.type }}</td>
              <td class="mono muted" :title="log.params">{{ log.params }}</td>
              <td :title="log.result">{{ log.result }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="pager between">
        <small class="muted">共 {{ total }} 条</small>
        <ElPagination
          v-model:current-page="page"
          :pager-count="5"
          :page-size="size"
          :total="total"
          layout="prev, pager, next"
          size="small"
        />
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.control {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1.65fr) minmax(350px, 1fr);
  grid-template-rows: auto 1fr auto;
}
.manual {
  grid-area: 1 / 1 / 3 / 2;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.safety,
.side {
  grid-column: 2;
}
.side {
  display: grid;
  gap: 16px;
  align-content: start;
  min-width: 0;
}
.status {
  margin-left: auto;
  font-size: 13px;
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 7px;
}
.status::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.ready {
  color: var(--accent);
}
.drive {
  display: grid;
  align-items: center;
  flex: 1;
  grid-template-columns: 1fr 1fr;
  padding: 16px 6% 26px;
  gap: 7%;
}
.limits {
  display: grid;
  gap: 22px;
  font-size: 14px;
}
.limits .mono {
  color: var(--accent);
}
input {
  display: block;
  width: 100%;
  margin: 10px 0 0;
  accent-color: var(--accent);
  cursor: pointer;
}
.hint {
  font-size: 13px;
  line-height: 1.7;
}
.readout {
  border-top: 1px solid var(--line);
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  text-align: center;
  padding: 20px 0;
  font-size: 13px;
}
.readout > div + div {
  border-left: 1px solid var(--line);
}
.readout strong {
  display: inline-block;
  font-size: 24px;
  margin: 6px 5px 0 0;
}
.btn.emergency {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: center;
  height: 68px;
  width: 100%;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 1px;
}
.btn.unlock {
  border: 1px solid var(--red);
  color: var(--red);
}
button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.logs {
  grid-column: 1 / -1;
  min-width: 0;
}
.logs button {
  margin-left: auto;
}
.scroll {
  overflow: auto;
}
table {
  width: 100%;
  min-width: 740px;
  border-collapse: collapse;
  text-align: left;
  font-size: 13px;
}
th,
td {
  padding: 12px 20px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
}
th {
  color: var(--muted);
  background: #0002;
  font-weight: 500;
}
.empty {
  text-align: center;
}
.pager {
  padding: 14px 18px;
  flex-wrap: wrap;
}
@media (max-width: 1199px) {
  .control {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
  }
  .manual,
  .safety,
  .side {
    grid-area: auto;
  }
  .safety {
    grid-row: 1;
  }
}
@media (max-width: 620px) {
  .control,
  .side {
    gap: 12px;
  }
  .drive {
    grid-template-columns: 1fr;
    gap: 16px;
    padding: 0 16px 14px;
  }
  .limits {
    gap: 8px;
    font-size: 12px;
  }
  label {
    display: grid;
    align-items: center;
    grid-template-columns: 55% 1fr;
    gap: 12px;
  }
  input {
    margin: 0;
    height: 24px;
    min-width: 0;
  }
  .hint {
    display: none;
  }
  .btn.emergency {
    height: 54px;
  }
  .readout {
    font-size: 11px;
    padding: 12px 0;
  }
  .readout strong {
    font-size: 18px;
  }
  .pager {
    padding: 12px 8px;
  }
}
</style>
