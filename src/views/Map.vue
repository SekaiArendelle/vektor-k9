<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Crosshair, LocateFixed, Map as MapIcon, Navigation, Route, Send, X } from 'lucide-vue-next'
import { api } from '../api'
import { useDevice, useMission, useUser } from '../pinia'
import type { Plan, Point, Task } from '../types/protocol'
import MapCanvas from '../components/MapCanvas.vue'
import TaskPanel from '../components/TaskPanel.vue'

const d = useDevice(),
  mission = useMission(),
  user = useUser()
const plan = ref<Plan>(),
  target = ref<Point>()
const planning = ref(false),
  sending = ref(false),
  failed = ref(false)
const blocked = computed(
  () => !user.canControl || !d.online || d.locked || mission.active || !d.world.size,
)
const activePath = computed(() => (mission.active ? mission.task?.path : undefined))
const path = computed(() => activePath.value ?? plan.value?.path ?? [])
const goal = computed(() =>
  activePath.value ? activePath.value[activePath.value.length - 1] : target.value,
)
const length = computed(() => {
  if (!activePath.value) return plan.value?.length
  return activePath.value.reduce((total, [x, y], i, points) => {
    const prev = points[i - 1]
    return total + (prev ? Math.hypot(x - prev[0], y - prev[1]) : 0)
  }, 0)
})
const hint = computed(() => {
  if (!d.online) return '连接中断，等待设备重连'
  if (d.locked) return '设备已急停，请先解除锁定'
  if (mission.active) return activePath.value ? '正在跟踪规划路径' : '序列任务进行中'
  if (!user.canControl) return '只读模式 · 可查看实时路径'
  if (planning.value) return '正在计算可行路径…'
  if (failed.value) return '规划失败，请重选目标或稍后重试'
  return plan.value ? '路径已生成，可重新选点或下发' : '点击地图空白位置设置目标点'
})
let version = 0
function clear() {
  version++
  target.value = plan.value = undefined
  failed.value = planning.value = false
}
watch(blocked, (value) => {
  if (value) clear()
})
async function select(point: Point) {
  if (blocked.value || sending.value) return
  clear()
  const request = version
  target.value = point
  planning.value = true
  try {
    const { data } = await api.post<Plan>('/plan', { goal: point })
    if (version !== request) return
    if (data.path.length) plan.value = data
    else failed.value = true
  } finally {
    if (version === request) {
      planning.value = false
      failed.value = !plan.value
    }
  }
}
async function submit() {
  if (blocked.value || sending.value || !plan.value) return
  sending.value = true
  const previous = mission.task?.id
  try {
    const { data } = await api.post<Task>('/tasks', { type: 'follow_path', path: plan.value.path })
    if (mission.task?.id === previous && !d.locked && d.online) mission.task = data
    clear()
  } finally {
    sending.value = false
  }
}
const format = (n?: number) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(2) : '—')
</script>

<template>
  <div class="map-layout">
    <section class="panel chart">
      <div class="head">
        <MapIcon class="accent" :size="19" />实时地图
        <span class="muted mono scale">{{ d.world.size }} × {{ d.world.size }} m · 0.5 m / 格</span>
      </div>
      <div class="stage">
        <div class="board">
          <MapCanvas
            :world="d.world"
            :pose="d.pose"
            :path="path"
            :goal="goal"
            :progress="activePath ? (mission.task?.progress ?? 0) : 0"
            :disabled="blocked || sending"
            @select="select"
          />
        </div>
        <div v-if="!d.online || !d.world.size" class="overlay">
          {{ !d.online ? '设备离线 · 重连中…' : '正在加载地图…' }}
        </div>
      </div>
      <div class="legend muted">
        <span><Navigation class="accent" :size="14" fill="currentColor" />机器狗</span>
        <span><i />静态障碍</span><span><i class="dynamic" />动态障碍</span>
        <span><i class="route" />规划路径</span><span><i class="done" />已行驶</span>
      </div>
    </section>
    <aside>
      <section class="panel">
        <div class="head">
          <Route :size="19" class="accent" />路径规划 <small class="tag mono">A*</small>
        </div>
        <div class="body">
          <div class="row hint" aria-live="polite"><Crosshair :size="16" />{{ hint }}</div>
          <dl>
            <div>
              <dt>目标坐标 (m)</dt>
              <dd class="mono">{{ goal ? `${format(goal[0])}, ${format(goal[1])}` : '—' }}</dd>
            </div>
            <div>
              <dt>路径长度</dt>
              <dd class="mono accent">{{ format(length) }} m</dd>
            </div>
            <div>
              <dt>路径节点</dt>
              <dd class="mono">{{ path.length || '—' }}</dd>
            </div>
          </dl>
          <div v-if="user.canControl" class="row actions">
            <button class="btn primary" :disabled="blocked || sending || !plan" @click="submit">
              <Send :size="16" />{{ sending ? '下发中…' : '下发路径' }}
            </button>
            <button
              class="btn"
              :disabled="!target || sending || blocked"
              @click="target && select(target)"
            >
              重规划
            </button>
            <button
              class="btn"
              title="清除目标"
              aria-label="清除目标"
              :disabled="!target || sending"
              @click="clear"
            >
              <X :size="16" />
            </button>
          </div>
        </div>
      </section>
      <TaskPanel />
      <section class="panel">
        <div class="head"><LocateFixed :size="19" class="accent" />实时位姿</div>
        <div class="pose">
          <div
            v-for="item in [
              { label: 'X / m', n: d.pose.x },
              { label: 'Y / m', n: d.pose.y },
              { label: '偏航 / °', n: d.pose.yaw },
              { label: '速度 / m/s', n: d.pose.v },
            ]"
            :key="item.label"
          >
            <small class="muted">{{ item.label }}</small><strong class="mono">{{
              format(item.n)
            }}</strong>
          </div>
        </div>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.map-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(340px, 27vw, 410px);
  gap: 18px;
}
aside {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.chart {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.scale,
.tag {
  margin-left: auto;
  font-size: 12px;
  font-weight: 500;
}
.tag {
  color: var(--accent);
  background: #c0fa5114;
  border-radius: 5px;
  padding: 4px 9px;
}
.stage {
  flex: 1;
  display: grid;
  place-items: center;
  position: relative;
  background: radial-gradient(ellipse, #1b2932, #0e141a);
  border-block: 1px solid var(--line);
}
.board {
  width: min(100%, clamp(560px, 68vh, 820px));
  min-width: 0;
}
.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: #101319ad;
}
.legend,
.legend span {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.legend {
  padding: 16px 10px;
  gap: 12px 22px;
  flex-wrap: wrap;
  font-size: 12px;
}
i {
  width: 12px;
  height: 12px;
  border-radius: 2px;
  background: #44505d;
  border: 1px solid #788797;
}
.dynamic {
  background: #844d25;
  border-color: #ffad58;
}
.route,
.done {
  height: 0;
  width: 20px;
  border: 0;
  border-top: 2px dashed var(--cyan);
}
.done {
  border-top: 3px solid var(--accent);
}
.body {
  padding: 0 20px 20px;
  font-size: 14px;
}
.hint {
  background: #45dfea0c;
  color: var(--cyan);
  border-radius: 8px;
  font-size: 13px;
  padding: 12px;
}
dl {
  margin: 16px 0 0;
  display: grid;
  gap: 14px;
}
dl div {
  display: flex;
  justify-content: space-between;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
.actions {
  margin-top: 20px;
  gap: 7px;
}
.actions .btn {
  padding-inline: 11px;
  justify-content: center;
}
.primary {
  flex: 1;
}
.pose {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding: 0 20px 20px;
}
strong {
  display: block;
  margin-top: 5px;
  font-size: 20px;
  font-weight: 500;
}
@media (max-width: 1199px) {
  .map-layout {
    grid-template-columns: 100%;
  }
  .board {
    width: min(100%, 680px);
  }
}
@media (max-width: 480px) {
  .scale {
    font-size: 10px;
  }
  .legend {
    gap: 10px;
  }
  .actions .btn {
    padding-inline: 8px;
  }
}
</style>
