import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Frame, Point, Pose, Sample, Step, Task, World } from '../../src/types/protocol.js'
import { clear, distance, hit, lengthOf, plan, range, radius } from './planner.js'

const rad = Math.PI / 180
const clamp = (v: number, max: number) => Math.min(max, Math.max(-max, v))
const angle = (v: number) => (v + 720) % 360
const noise = (span: number) => (Math.random() - 0.5) * span
const round = (v: number) => Math.round(v * 1000) / 1000
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function append<T>(list: T[], item: T, limit: number) {
  list.push(item)
  if (list.length > limit) list.shift()
}

export class Simulator {
  readonly world: World = JSON.parse(readFileSync(new URL('./map.json', import.meta.url), 'utf8'))
  readonly pose: Pose = {
    x: 10,
    y: 2,
    yaw: 90,
    pitch: 0,
    roll: 0,
    v: 0,
    w: 0,
    dynamic: this.world.dynamic,
  }
  readonly tasks: Task[] = []
  readonly samples: Sample[] = []
  task: Task | null = null
  locked = false
  private manualUntil = 0
  private manualSince = 0
  private pitchRate = 0
  private odom = 0
  private battery = 96
  private low = false
  private fault = ''
  private patrol = 1.1
  private lastSpeed = 0
  private steps: Step[] = []
  private index = 0
  private done = 0
  private route: Point[] = []
  private travelled = 0
  private blocked = 0
  private recheck = 0
  private nextSample = 0
  private previous: number

  constructor(
    private emit: (frame: Frame) => void = () => {},
    now = Date.now(),
  ) {
    this.previous = now
    this.report(now)
  }
  get position(): Point {
    return [this.pose.x, this.pose.y]
  }
  get active() {
    return this.task?.status === 'running' || this.task?.status === 'paused'
  }
  private get mode() {
    if (this.locked) return '急停'
    if (this.active) return this.task?.status === 'paused' ? '暂停' : '自动'
    return this.manualUntil ? '手动' : '待机'
  }
  private alarm(message: string) {
    this.emit({ type: 'alarm', ts: Date.now(), payload: { message } })
  }
  private progress(ts = Date.now()) {
    this.emit({ type: 'task_progress', ts, payload: this.task })
  }
  private brake() {
    this.manualUntil = this.pose.v = this.pose.w = this.pitchRate = 0
  }
  private available() {
    if (this.locked) throw new ApiError('急停锁定，请先复位', 409)
    if (this.active) throw new ApiError('已有任务，请先终止', 409)
  }
  move(v: number, w: number, pitch: number, now = Date.now()) {
    this.available()
    this.advanceManual(now)
    this.manualSince = now
    this.pose.v = v
    this.pose.w = w
    this.pitchRate = pitch
    this.manualUntil = v || w || pitch ? now + 350 : 0
  }
  emergency(lock: boolean) {
    this.locked = lock
    this.brake()
    if (lock) {
      if (this.active) this.finish('stopped', '急停终止')
      this.alarm('急停已锁定')
    }
    this.report(Date.now())
  }
  start(name: string, steps: Step[], path?: Point[]) {
    this.available()
    if (path) {
      if (distance(this.position, path[0]) > 1e-6) path = [this.position, ...path]
      if (!path.every((p, i) => clear(this.world, path![i - 1] ?? p, p, false)))
        throw new ApiError('路径越界或穿过障碍物')
    }
    this.brake()
    this.steps = steps
    this.route = path?.slice(1) ?? []
    this.index = this.done = this.travelled = this.blocked = this.recheck = 0
    this.task = {
      id: randomUUID(),
      ts: Date.now(),
      name,
      progress: 0,
      status: 'running',
      message: '执行中',
      path,
    }
    append(this.tasks, this.task, 1000)
    this.progress()
    return this.task
  }
  control(id: string, action: string) {
    const t = this.task
    if (!t || t.id !== id) throw new ApiError('找不到当前任务', 404)
    if (!this.active) throw new ApiError('任务已结束', 409)
    if (action === 'stop') this.finish('stopped', '已终止')
    else {
      if ((action === 'pause') !== (t.status === 'running'))
        throw new ApiError('任务状态不允许该操作', 409)
      this.brake()
      t.status = action === 'pause' ? 'paused' : 'running'
      t.message = action === 'pause' ? '已暂停' : '继续执行'
      this.progress()
    }
    return t
  }
  private finish(status: 'failed' | 'success' | 'stopped', message: string) {
    this.brake()
    const t = this.task!
    t.status = status
    t.message = message
    if (status === 'success') t.progress = 100
    if (status === 'failed') this.alarm(message)
    this.progress()
  }
  private translate(d: number, yaw = this.pose.yaw) {
    const p = this.pose
    const to: Point = [p.x + d * Math.cos(yaw * rad), p.y + d * Math.sin(yaw * rad)]
    if (!clear(this.world, this.position, to)) return false
    p.x = to[0]
    p.y = to[1]
    this.odom += Math.abs(d)
    return true
  }
  // Integrate only time actually covered by a command, including the final
  // partial tick before release or watchdog expiry. Never extrapolate past it.
  private advanceManual(now: number) {
    if (!this.manualUntil) return
    const elapsed = Math.max(0, Math.min(now, this.manualUntil) - this.manualSince) / 1000
    this.manualSince = now
    const p = this.pose,
      turn = p.w * elapsed
    if (!this.translate(p.v * elapsed, p.yaw + turn / 2)) {
      this.brake()
      this.alarm('移动受阻，已停车')
    } else {
      p.yaw = angle(p.yaw + turn)
      p.pitch = clamp(p.pitch + elapsed * this.pitchRate, 45)
      if (now >= this.manualUntil) this.brake()
    }
  }
  private patrolTick(dt: number) {
    const r = this.world.dynamic
    const next = { ...r, x: r.x + dt * this.patrol }
    if (next.x < 1 || next.x > 18 || hit(this.position, 0, 0, next, radius + 0.15) === 0)
      this.patrol *= -1
    else r.x = next.x
  }
  // Track the next visible waypoint. Re-check remaining edges as the patrol
  // crosses them; keep the original destination and already earned progress.
  private follow(dt: number) {
    const t = this.task!,
      p = this.pose,
      here = this.position
    this.recheck -= dt
    if (
      this.recheck <= 0 &&
      this.route.some((q, i) => !clear(this.world, this.route[i - 1] ?? here, q))
    ) {
      this.recheck = 0.5
      const replacement = plan(this.world, here, this.route[this.route.length - 1])
      if (!replacement) {
        if (!this.blocked) {
          t.message = '等待动态障碍移开'
          this.progress()
        }
        this.blocked += 0.5
        if (this.blocked > 15) this.finish('failed', '目标持续不可达')
        return false
      }
      this.route = replacement.path.slice(1)
      if (!this.steps.length) t.path = replacement.path
      t.message = '动态避障：已重新规划路径'
      this.progress()
    } else if (this.blocked && this.recheck > 0) return false
    if (this.blocked) {
      this.blocked = 0
      t.message = '恢复追踪'
    }
    const q = this.route[0],
      gap = distance(here, q)
    if (gap > 1e-7) {
      const target = Math.atan2(q[1] - p.y, q[0] - p.x) / rad
      const error = angle(target - p.yaw + 180) - 180
      p.w = clamp(error / dt, 120)
      p.yaw = angle(p.yaw + p.w * dt)
      if (Math.abs(error) > 120 * dt) return false
      const d = Math.min(gap, dt * 1.2)
      if (!this.translate(d)) {
        this.recheck = 0
        return false
      }
      p.v = d / dt
      this.travelled += d
      if (d < gap) return false
    }
    this.route.shift()
    return this.route.length === 0
  }
  private avoid(dt: number) {
    if (this.route.length) return this.follow(dt)
    const a = this.pose.yaw * rad,
      dx = Math.cos(a),
      dy = Math.sin(a)
    if (range(this.world, this.position, dx, dy) > 1.5) return true
    if ((this.done += dt) < 0.4) {
      this.task!.message = '前方有障碍，暂停检测'
      return false
    }
    // Find a clear parallel lane, with a short offset then forward leg.
    for (const width of [0.8, 1.5, 2.5, 3.5])
      for (const side of [width, -width]) {
        const b: Point = [this.pose.x - dy * side, this.pose.y + dx * side]
        const c: Point = [b[0] + dx * 1.8, b[1] + dy * 1.8]
        // Round the corner with a sampled quadratic arc; test all chords
        // against the same inflated geometry used for normal path following.
        const arc: Point[] = []
        for (let i = 1; i <= 6; i++) {
          const u = i / 6,
            v = 1 - u
          arc.push([
            v * v * this.pose.x + 2 * v * u * b[0] + u * u * c[0],
            v * v * this.pose.y + 2 * v * u * b[1] + u * u * c[1],
          ])
        }
        if (arc.every((q, i) => clear(this.world, arc[i - 1] ?? this.position, q))) {
          this.route = arc
          this.task!.message = '绕行中'
          this.progress()
          return false
        }
      }
    this.finish('failed', '无安全绕行空间')
    return false
  }
  private execute(dt: number) {
    this.brake()
    const t = this.task!,
      p = this.pose
    if (!this.steps.length) {
      if (this.follow(dt)) this.finish('success', '已到达目标')
      else if (this.travelled) {
        const remaining = lengthOf([this.position, ...this.route])
        t.progress = Math.max(
          t.progress,
          Math.floor((99 * this.travelled) / (this.travelled + remaining)),
        )
      }
      return
    }
    const { action, value } = this.steps[this.index]
    const amount = Math.abs(value),
      sign = Math.sign(value)
    if (action === 'stop') {
      this.finish('success', '执行停止指令')
      return
    }
    if (action === 'avoid_check') {
      if (!this.avoid(dt)) return
    } else {
      const d = Math.min(amount - this.done, dt * (action === 'turn' ? 90 : 1))
      if (action === 'move') {
        if (!this.translate(sign * d)) {
          this.finish('failed', '移动受阻，已安全停车')
          return
        }
        p.v = (sign * d) / dt
      } else if (action === 'turn') {
        p.w = (sign * d) / dt
        p.yaw = angle(p.yaw + sign * d)
      }
      this.done += d
      if (this.done + 1e-8 < amount) {
        t.progress = Math.floor((100 * (this.index + this.done / amount)) / this.steps.length)
        return
      }
    }
    this.done = 0
    this.index++
    if (this.index === this.steps.length) this.finish('success', '序列完成')
    else {
      t.progress = Math.floor((100 * this.index) / this.steps.length)
      t.message = `执行步骤 ${this.index + 1}`
      this.progress()
    }
  }
  tick(now = Date.now()) {
    const dt = Math.min(0.2, (now - this.previous) / 1000)
    if (dt <= 0) return
    this.previous = now
    this.patrolTick(dt)
    const p = this.pose
    if (this.task?.status === 'running') this.execute(dt)
    else this.advanceManual(now)
    p.roll = round(Math.sin(this.odom * 12) * Math.abs(p.v) * 1.5)
    this.battery = Math.max(
      0,
      this.battery - dt * (0.002 + Math.abs(p.v) * 0.01 + Math.abs(p.w) * 0.00005),
    )
    this.emit({ type: 'pose', ts: now, payload: p })
    if (now >= this.nextSample) this.report(now)
  }
  inject(kind: string) {
    if (kind === 'restore') {
      this.battery = 96
      this.low = false
      this.fault = ''
    } else if (kind === 'low_battery') this.battery = 10
    else this.fault = kind
    this.report(Date.now())
  }
  private report(ts: number) {
    const p = this.pose,
      a = p.yaw * rad,
      dx = Math.cos(a),
      dy = Math.sin(a)
    const delta = Math.max(0.1, (ts - (this.samples.at(-1)?.ts ?? ts)) / 1000)
    const sample: Sample = {
      ts,
      mode: this.mode,
      battery: Math.round(this.battery * 10) / 10,
      acc: [
        (p.v - this.lastSpeed) / delta + noise(0.08),
        p.v * p.w * rad + noise(0.08),
        9.81 + noise(0.1),
      ].map(round),
      gyro: [noise(0.2), this.pitchRate + noise(0.2), p.w + noise(0.2)].map(round),
      mag: [32 * dx + noise(0.3), -32 * dy + noise(0.3), 41 + noise(0.3)].map(round),
      temp: round(24 + p.y * 0.08 + noise(0.3)),
      humidity: round(52 - p.x * 0.2 + noise(0.5)),
      pressure: round(1013 + noise(0.6)),
      ultrasonic: round(range(this.world, this.position, dx, dy)),
      odom: round(this.odom),
    }
    this.lastSpeed = p.v
    if (this.fault) {
      // JSON serializes non-finite numbers as null; keep the frame parseable.
      sample.acc[0] = this.fault === 'nan' ? NaN : 9999
      sample.bad = ['acc']
      this.alarm(`IMU 异常：${this.fault}`)
      this.fault = ''
    }
    if (!this.low && this.battery <= 20) {
      this.low = true
      this.alarm('电量不足，请及时充电')
    }
    // 2 Hz 留出调度与浏览器绘制余量，最多保留约 24 小时。
    append(this.samples, sample, 172800)
    this.nextSample =
      this.nextSample && ts >= this.nextSample && ts - this.nextSample < 200
        ? this.nextSample + 500
        : ts + 500
    this.emit({ type: 'telemetry', ts, payload: sample })
    this.progress(ts)
  }
}
