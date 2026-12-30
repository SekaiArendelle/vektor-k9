import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { api } from '../api'
import { RobotSocket } from '../ws/RobotSocket'
import { empty, validate, limits } from '../utils/validate'
import type { Role, Pose, Sample, World, Task, Frame } from '../types/protocol'
import type { Alarm, AlarmLevel, AlarmType, Thresholds } from '../types/alarm'
import { cloneThresholds, thresholdKeys } from '../types/alarm'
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
  type Notice = {
    id?: string
    message: string
    ts: number
    level?: AlarmLevel
    type?: AlarmType
    ack?: boolean
    ackBy?: string
    ackAt?: number
    local?: boolean
  }
  const defaults = () => {
    const out = {} as Thresholds
    for (const key of thresholdKeys) out[key] = [limits[key][0], limits[key][1]]
    return out
  }
  const entries = ref<Notice[]>([]),
    unread = ref(0),
    banner = ref(''),
    rules = ref<Thresholds>(defaults())
  function noticeFromAlarm(alarm: Alarm): Notice {
    return {
      id: alarm.id,
      message: alarm.message,
      ts: alarm.ts,
      level: alarm.level,
      type: alarm.type,
      ack: alarm.ack,
      ackBy: alarm.ackBy,
      ackAt: alarm.ackAt,
    }
  }
  function raise(message: string, alarm?: Alarm) {
    if (alarm && entries.value.some((entry) => entry.id === alarm.id)) return
    if (!alarm && entries.value[0]?.message === message && Date.now() - entries.value[0].ts < 3000)
      return
    entries.value.unshift(alarm ? noticeFromAlarm(alarm) : { message, ts: Date.now(), local: true })
    entries.value.splice(200)
    unread.value++
    banner.value = message
  }
  function applyRules(next: Thresholds) {
    rules.value = cloneThresholds(next)
    localStorage.rules = JSON.stringify(rules.value)
  }
  async function loadRules() {
    const { data } = await api.get<Thresholds>('/settings/thresholds')
    applyRules(data)
    return data
  }
  async function saveRules(next: Thresholds) {
    const { data } = await api.put<Thresholds>('/settings/thresholds', next)
    applyRules(data)
    return data
  }
  async function loadRecent(size = 50) {
    const { data } = await api.get<{ items: Alarm[]; total: number }>('/history/alarms', {
      params: { page: 1, size },
    })
    const local = entries.value.filter((entry) => entry.local)
    entries.value = [...local, ...data.items.map(noticeFromAlarm)]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 200)
  }
  return { entries, unread, banner, rules, raise, applyRules, loadRules, saveRules, loadRecent }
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
  void alarm.loadRules().catch(() => {})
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
        break
      }
      case 'alarm':
        alarm.raise(f.payload.message, f.payload.alarm)
        break
      case 'thresholds':
        alarm.applyRules(f.payload)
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
