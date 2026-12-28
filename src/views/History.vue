<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Activity, ClipboardList, Download, Pause, Play, RotateCcw, Search } from 'lucide-vue-next'
import { ElMessage, ElPagination } from 'element-plus'
import { api } from '../api'
import { empty, validate } from '../utils/validate'
import Trend from '../components/Trend.vue'
import type { Command, Sample, Task } from '../types/protocol'

type Records = { telemetry: Sample; tasks: Task; logs: Command }
type Kind = keyof Records
type Page<T> = { items: T[]; total: number }
const metrics = {
  acc: '加速度',
  gyro: '角速度',
  mag: '磁场',
  temp: '温度',
  humidity: '湿度',
  pressure: '气压',
  ultrasonic: '超声波',
}
const labels = {
  running: '执行中',
  paused: '已暂停',
  stopped: '已终止',
  success: '已完成',
  failed: '失败',
}
const names = { telemetry: '遥测数据', tasks: '任务记录', logs: '指令日志' }
const metric = ref<keyof typeof metrics>('acc')
const tab = ref<'tasks' | 'logs'>('tasks')
const preset = ref(60)
const from = ref(''),
  to = ref('')
const range = ref({ from: 0, to: 0 })
const exporting = ref<Kind>()
const samples = shallowRef<Sample[]>([])
const tasks = shallowRef<Task[]>([])
const logs = shallowRef<Command[]>([])
const sizes = { telemetry: 3600, tasks: 8, logs: 8 }
const pages = ref({ telemetry: 1, tasks: 1, logs: 1 })
const totals = ref({ telemetry: 0, tasks: 0, logs: 0 })
const loading = ref({ telemetry: false, tasks: false, logs: false })
const errors = ref({ telemetry: false, tasks: false, logs: false })
const requests = { telemetry: 0, tasks: 0, logs: 0 }
const local = (ts: number) =>
  new Date(ts - new Date(ts).getTimezoneOffset() * 60000).toISOString().slice(0, 19)
const stamp = (ts: number) => local(ts).replace('T', ' ')

// Use recorded timestamps instead of assuming a constant sample interval.
const speed = ref(1),
  playing = ref(false),
  cursor = ref(0)
const current = computed(() => samples.value[cursor.value])
const visible = computed(() => samples.value.slice(0, cursor.value + 1))
let timer: number | undefined
function pause() {
  window.clearTimeout(timer)
  playing.value = false
}
function seek(index: number) {
  pause()
  cursor.value = index
}
function play() {
  pause()
  const rows = samples.value
  if (rows.length < 2) return
  if (cursor.value >= rows.length - 1) cursor.value = 0
  playing.value = true
  const start = performance.now(),
    origin = rows[cursor.value].ts
  function tick() {
    const time = origin + (performance.now() - start) * speed.value
    while (rows[cursor.value + 1]?.ts <= time) cursor.value++
    const next = rows[cursor.value + 1]
    if (!next) return pause()
    timer = window.setTimeout(tick, Math.max(50, (next.ts - time) / speed.value))
  }
  tick()
}
onBeforeUnmount(pause)

async function fetchPage<K extends Kind>(
  kind: K,
  page: number,
  size: number,
  interval = range.value,
) {
  const { data } = await api.get<Page<Records[K]>>(`/history/${kind}`, {
    params: { ...interval, page, size },
  })
  return data
}
async function load(kind: Kind, page: number) {
  const id = ++requests[kind]
  loading.value[kind] = true
  errors.value[kind] = false
  pages.value[kind] = page
  if (kind === 'telemetry') {
    seek(0)
    samples.value = []
  } else if (kind === 'tasks') tasks.value = []
  else logs.value = []
  let ok = false
  try {
    const data = await fetchPage(kind, page, sizes[kind])
    if (requests[kind] !== id) return
    totals.value[kind] = data.total
    if (kind === 'telemetry') {
      // 回放采用实时管道的逐轴校验；导出的原始记录仍包含故障标识。
      let prev = empty
      samples.value = (data.items as Sample[]).map((raw) => {
        prev = validate(raw, prev)
        return prev
      })
      seek(Math.max(0, samples.value.length - 1))
    } else if (kind === 'tasks') tasks.value = data.items as Task[]
    else logs.value = data.items as Command[]
    ok = true
  } finally {
    if (requests[kind] === id) {
      loading.value[kind] = false
      errors.value[kind] = !ok
    }
  }
}
async function query(minutes = preset.value) {
  if (minutes) {
    const now = Date.now()
    from.value = local(now - minutes * 60000)
    to.value = local(now)
  }
  const start = Date.parse(from.value),
    end = Date.parse(to.value)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    ElMessage.warning('请选择有效的起止时间')
    return
  }
  preset.value = minutes
  range.value = { from: start, to: end + 999 }
  totals.value = { telemetry: 0, tasks: 0, logs: 0 }
  await Promise.all([load('telemetry', 1), load('tasks', 1), load('logs', 1)])
}
onMounted(() => query())

function csvLine(fields: unknown[]) {
  return (
    fields
      .map((value) => {
        let str = String(value ?? '')
        if (typeof value === 'string' && /^\s*[=+@-]/.test(str)) str = "'" + str
        return `"${str.replaceAll('"', '""')}"`
      })
      .join(',') + '\r\n'
  )
}
function serialize(row: Sample | Task) {
  if ('id' in row)
    return csvLine([
      row.ts,
      stamp(row.ts),
      row.id,
      row.name,
      labels[row.status],
      row.progress,
      row.message,
      JSON.stringify(row.path),
    ])
  return csvLine([
    row.ts,
    stamp(row.ts),
    row.mode,
    row.battery,
    ...row.acc,
    ...row.gyro,
    ...row.mag,
    row.temp,
    row.humidity,
    row.pressure,
    row.ultrasonic,
    row.odom,
    row.bad?.join(';'),
  ])
}
async function download(kind: Kind) {
  if (exporting.value) return
  exporting.value = kind
  const interval = range.value
  try {
    let blob: Blob
    if (kind === 'logs') {
      const { data } = await api.get<Blob>('/logs/export', {
        params: interval,
        responseType: 'blob',
      })
      blob = data
    } else {
      const header =
        kind === 'tasks'
          ? '时间戳,时间,任务ID,任务名称,状态,进度(%),说明,路径'
          : '时间戳,时间,模式,电量(%),AccX,AccY,AccZ,GyroX,GyroY,GyroZ,MagX,MagY,MagZ,温度,湿度,气压,超声波,里程,异常字段'
      const parts = ['\uFEFF' + header + '\r\n']
      let page = 1,
        count = 0
      while (true) {
        const { items, total } = await fetchPage(kind, page++, 3600, interval)
        parts.push(items.map(serialize).join(''))
        count += items.length
        if (!items.length || count >= total) break
      }
      blob = new Blob(parts, { type: 'text/csv;charset=utf-8' })
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${names[kind]}_${interval.from}_${interval.to}.csv`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  } finally {
    exporting.value = undefined
  }
}
</script>

<template>
  <div class="history">
    <form class="panel filters row" @submit.prevent="query()">
      <div class="switch row">
        <button
          v-for="n in [15, 60, 1440]"
          :key="n"
          type="button"
          :class="{ selected: preset === n }"
          @click="query(n)"
        >
          {{ n === 15 ? '近 15 分钟' : `近 ${n / 60} 小时` }}
        </button>
      </div>
      <div class="dates row">
        <input
          v-model="from"
          type="datetime-local"
          step="1"
          aria-label="开始时间"
          required
          @input="preset = 0"
        />
        <span class="muted">至</span>
        <input
          v-model="to"
          type="datetime-local"
          step="1"
          aria-label="结束时间"
          required
          @input="preset = 0"
        />
      </div>
      <button class="btn primary" type="submit"><Search :size="16" />查询</button>
    </form>

    <section class="panel">
      <div class="head">
        <Activity class="accent" :size="19" />遥测回放
        <small class="muted mono">{{ totals.telemetry }} 条</small>
        <button
          class="btn export"
          :disabled="!!exporting || !totals.telemetry"
          title="导出查询范围内所有遥测"
          @click="download('telemetry')"
        >
          <Download :size="15" />{{ exporting === 'telemetry' ? '导出中…' : '导出 CSV' }}
        </button>
      </div>
      <div class="metrics row">
        <button
          v-for="(title, key) in metrics"
          :key="key"
          :class="{ selected: metric === key }"
          @click="metric = key"
        >
          {{ title }}
        </button>
      </div>
      <div class="plot">
        <Trend v-if="samples.length" :samples="visible" :metric="metric" />
        <div v-else class="empty muted">
          {{
            loading.telemetry
              ? '加载中…'
              : errors.telemetry
                ? '读取失败，请重新查询'
                : '该时段暂无遥测数据'
          }}
        </div>
      </div>
      <div v-if="current" class="player">
        <div class="row summary mono">
          <time class="accent">{{ stamp(current.ts) }}</time>
          <span>{{ current.mode }}</span><span>电量 {{ current.battery }}%</span>
          <span v-if="current.bad?.length" class="failed">异常：{{ current.bad.join('、') }}</span>
          <span class="muted">{{ cursor + 1 }} / {{ samples.length }}</span>
        </div>
        <div class="row">
          <button
            class="btn primary"
            :disabled="samples.length < 2"
            :aria-label="playing ? '暂停' : '播放'"
            @click="playing ? pause() : play()"
          >
            <component :is="playing ? Pause : Play" :size="16" fill="currentColor" />
          </button>
          <button class="btn" aria-label="回到本页起点" @click="seek(0)">
            <RotateCcw :size="15" />
          </button>
          <input
            type="range"
            min="0"
            :max="samples.length - 1"
            :value="cursor"
            aria-label="回放位置"
            @input="seek(($event.target as HTMLInputElement).valueAsNumber)"
          />
          <select v-model.number="speed" aria-label="播放倍速" @change="playing && play()">
            <option v-for="v in [0.5, 1, 2, 4, 8, 16]" :key="v" :value="v">{{ v }}×</option>
          </select>
        </div>
      </div>
      <div v-if="totals.telemetry > sizes.telemetry" class="pager row">
        <span class="muted">分段回放</span>
        <ElPagination
          small
          layout="prev,pager,next"
          :pager-count="5"
          :page-size="sizes.telemetry"
          :total="totals.telemetry"
          :current-page="pages.telemetry"
          @current-change="load('telemetry', $event)"
        />
      </div>
    </section>

    <section class="panel">
      <div class="head">
        <ClipboardList class="accent" :size="19" />
        <div class="switch row">
          <button :class="{ selected: tab === 'tasks' }" @click="tab = 'tasks'">任务记录</button>
          <button :class="{ selected: tab === 'logs' }" @click="tab = 'logs'">指令日志</button>
        </div>
        <button class="btn export" :disabled="!!exporting || !totals[tab]" @click="download(tab)">
          <Download :size="15" />{{ exporting === tab ? '导出中…' : '导出 CSV' }}
        </button>
      </div>
      <div class="scroll">
        <table v-if="tab === 'tasks'">
          <thead>
            <tr>
              <th>创建时间</th>
              <th>任务名称</th>
              <th>状态</th>
              <th>进度</th>
              <th>执行信息</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in tasks" :key="item.id">
              <td class="mono">{{ stamp(item.ts) }}</td>
              <td :title="item.id">{{ item.name }}</td>
              <td :class="item.status">{{ labels[item.status] }}</td>
              <td class="mono">{{ Math.round(item.progress) }}%</td>
              <td class="muted">{{ item.message || '—' }}</td>
            </tr>
          </tbody>
        </table>
        <table v-else>
          <thead>
            <tr>
              <th>执行时间</th>
              <th>操作人</th>
              <th>指令</th>
              <th>参数</th>
              <th>结果</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, i) in logs" :key="i">
              <td class="mono">{{ stamp(item.ts) }}</td>
              <td>{{ item.user }}</td>
              <td class="mono">{{ item.type }}</td>
              <td class="muted mono params" :title="item.params">{{ item.params || '—' }}</td>
              <td>{{ item.result }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="loading[tab] || errors[tab] || !totals[tab]" class="empty muted">
        {{
          loading[tab]
            ? '加载中…'
            : errors[tab]
              ? '读取失败，请重新查询'
              : `该时段暂无${names[tab]}`
        }}
      </div>
      <div v-if="totals[tab]" class="pager row">
        <span class="muted">共 {{ totals[tab] }} 条</span>
        <ElPagination
          :key="tab"
          small
          layout="prev,pager,next"
          :pager-count="5"
          :page-size="sizes[tab]"
          :total="totals[tab]"
          :current-page="pages[tab]"
          @current-change="load(tab, $event)"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.history {
  display: grid;
  gap: 18px;
  grid-template-columns: 100%;
}
.filters,
.metrics,
.summary,
.pager {
  flex-wrap: wrap;
}
.filters {
  padding: 16px 20px;
  gap: 14px;
}
.switch {
  background: var(--bg);
  border-radius: 9px;
  gap: 3px;
  padding: 4px;
}
.switch button,
.metrics button {
  border: none;
  padding: 7px 12px;
  font: inherit;
  font-weight: 500;
  font-size: 13px;
  color: var(--muted);
  background: none;
  cursor: pointer;
  border-radius: 6px;
  white-space: nowrap;
}
.switch button:hover,
.metrics button:hover {
  color: var(--text);
}
.switch .selected,
.metrics .selected {
  background: #c0fa5116;
  color: var(--accent);
}
.dates {
  flex: 1;
}
input:not([type='range']),
select {
  min-width: 0;
  color-scheme: dark;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 8px;
  font-size: 13px;
}
input:not([type='range']) {
  flex: 1;
}
.export,
.summary .muted {
  margin-left: auto;
}
.export {
  font-size: 12px;
}
small {
  font-size: 12px;
  font-weight: 400;
}
.metrics {
  gap: 4px;
  margin: 0 20px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
.plot {
  height: clamp(250px, 32vh, 380px);
  margin: 8px 14px;
}
.empty {
  height: 100%;
  min-height: 98px;
  display: grid;
  place-items: center;
  font-size: 14px;
}
.player {
  margin: 0 20px 18px;
  border-top: 1px solid var(--line);
  padding-top: 14px;
}
.summary {
  font-size: 13px;
  margin-bottom: 12px;
  gap: 8px 18px;
}
input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--accent);
  cursor: pointer;
}
.scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  white-space: nowrap;
  text-align: left;
}
th,
td {
  padding: 13px 20px;
  border-bottom: 1px solid var(--line);
}
th {
  font-weight: 500;
  color: var(--muted);
  background: #0002;
}
td:last-child {
  white-space: normal;
  min-width: 140px;
  overflow-wrap: anywhere;
}
.params {
  max-width: 320px;
  text-overflow: ellipsis;
  overflow: hidden;
}
tbody tr:hover {
  background: #ffffff04;
}
.success {
  color: var(--accent);
}
.running {
  color: var(--cyan);
}
.failed {
  color: var(--red);
}
.paused {
  color: #ffad58;
}
.pager {
  justify-content: space-between;
  font-size: 13px;
  padding: 12px 20px;
}
@media (max-width: 860px) {
  .dates {
    flex-basis: 100%;
  }
  .filters .btn {
    flex: 1;
    justify-content: center;
  }
}
@media (max-width: 600px) {
  .dates {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .dates span {
    display: none;
  }
  .head,
  .filters,
  .pager {
    padding-inline: 12px;
    gap: 6px;
  }
  .head > svg {
    display: none;
  }
  .switch button,
  .metrics button,
  .export {
    padding-inline: 8px;
    font-size: 12px;
  }
  .metrics,
  .player {
    margin-inline: 12px;
  }
  .plot {
    margin-inline: 0;
  }
  .summary .muted {
    margin-left: 0;
  }
}
</style>
