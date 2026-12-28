import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { api } from '../api'
import { RobotSocket } from '../ws/RobotSocket'
import { empty, validate, limits, metrics } from '../utils/validate'
import type { Role, Pose, Sample, World, Task, Frame } from '../types/protocol'
export const useUser = defineStore('user', () => {
  const role = ref<Role>(sessionStorage.role || 'viewer')
  const admin = computed(() => role.value === 'admin')
  const canControl = computed(() => role.value !== 'viewer')
  async function login(username: Role, password: string) {
    const { data } = await api.post('/auth/login', { username, password })
    sessionStorage.token = data.token
    sessionStorage.role = role.value = data.role
  }
  return { role, admin, canControl, login }
})
export const useAlarm = defineStore('alarm', () => {
  const entries = ref<{ message: string; ts: number }[]>([]),
    unread = ref(0),
    banner = ref('')
  const rules = ref<typeof limits>(
    JSON.parse(localStorage.rules || 'null') || structuredClone(limits),
  )
  let previous = new Set<string>()
  function raise(message: string) {
    if (entries.value[0]?.message === message && Date.now() - entries.value[0].ts < 3000) return
    entries.value.unshift({ message, ts: Date.now() })
    entries.value.splice(200)
    unread.value++
    banner.value = message
  }
  /** 阈值事件仅在进入越界区间时触发，恢复后重新布防。 */
  function check(sample: Sample) {
    const current = new Set<string>()
    for (const key of Object.keys(rules.value) as (keyof typeof limits)[]) {
      const [min, max] = rules.value[key]
      const value = sample[key]
      for (const [i, n] of (Array.isArray(value) ? value : [value]).entries()) {
        const id = key + i
        if (n < min || n > max) {
          current.add(id)
          if (!previous.has(id))
            raise(
              (key === 'battery' ? '电量' : metrics[key][0]) +
                (Array.isArray(value) ? ' XYZ'[i + 1] : '') +
                ' 越界：' +
                n.toFixed(2) +
                '，范围 ' +
                min +
                ' ~ ' +
                max,
            )
        }
      }
    }
    previous = current
    if (sample.bad?.length) raise('异常数据 ' + sample.bad.join('、') + '，已沿用上一帧有效值')
  }
  return { entries, unread, banner, rules, raise, check }
})
export const useDevice = defineStore('device', () => {
  const online = ref(false),
    retry = ref(0),
    sample = shallowRef<Sample>(empty)
  const dynamic = { x: 0, y: 0, w: 0, h: 0 }
  const pose = shallowRef<Pose>({ x: 10, y: 2, yaw: 90, pitch: 0, roll: 0, v: 0, w: 0, dynamic })
  const world = ref<World>({ size: 20, obstacles: [], dynamic })
  const locked = ref(false)
  return { online, retry, sample, pose, world, locked }
})
export const useMission = defineStore('mission', () => {
  const task = shallowRef<Task | null>(null)
  const active = computed(() => ['running', 'paused'].includes(task.value?.status || ''))
  async function action(cmd: 'pause' | 'resume' | 'stop') {
    if (task.value) await api.post('/tasks/' + task.value.id + '/' + cmd)
  }
  async function estop() {
    useDevice().locked = true
    await api.post('/e-stop')
  }
  async function reset() {
    await api.post('/reset')
    useDevice().locked = false
  }
  return { task, active, action, estop, reset }
})
export const useTelemetry = defineStore('telemetry', () => {
  const samples = shallowRef<Sample[]>([])
  const ring: Sample[] = []
  let next = 0
  /** 固定 300 帧，向图表暴露时间有序的浅快照，避免深层代理。 */
  function push(s: Sample) {
    ring[next] = s
    next = (next + 1) % 300
    samples.value = ring.slice(next).concat(ring.slice(0, next))
  }
  return { samples, push }
})
/** 路由共享实时订阅；重连时同步地图，位姿与任务按服务端快照覆盖。 */
export function connect() {
  const d = useDevice(),
    m = useMission(),
    alarm = useAlarm(),
    t = useTelemetry()
  function receive(f: Frame) {
    if (!d.online) {
      if (alarm.banner.startsWith('机器狗离线')) alarm.banner = ''
      d.online = true
      d.retry = 0
      api
        .get<World>('/map')
        .then((r) => (d.world = r.data))
        .catch(() => {})
    }
    switch (f.type) {
      case 'pose':
        if (
          [
            f.payload.x,
            f.payload.y,
            f.payload.yaw,
            f.payload.pitch,
            f.payload.roll,
            f.payload.v,
            f.payload.w,
          ].every(Number.isFinite)
        )
          d.pose = f.payload
        else alarm.raise('位姿数据异常')
        break
      case 'telemetry': {
        const s = validate(f.payload, d.sample)
        d.sample = s
        d.locked = s.mode === '急停'
        if (
          (!d.locked && alarm.banner === '急停已锁定') ||
          (s.battery > alarm.rules.battery[0] && /^(电量不足|电量 越界)/.test(alarm.banner))
        )
          alarm.banner = ''
        t.push(s)
        alarm.check(s)
        break
      }
      case 'alarm':
        alarm.raise(f.payload.message)
        break
      case 'task_progress':
        m.task = f.payload
        break
    }
  }
  return new RobotSocket(
    sessionStorage.token,
    receive,
    (seconds) => {
      if (seconds === 2) api.get('/map').catch(() => {})
      if (d.online || !d.retry) alarm.raise('机器狗离线，正在尝试重新连接')
      d.online = false
      d.retry = seconds
    },
    () => window.dispatchEvent(new Event('expired')),
  )
}
