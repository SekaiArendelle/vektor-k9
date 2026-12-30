/**
 * 模块4告警中心：服务端阈值评估、结构化告警记录、确认、筛选与导出。
 * 不修改模拟器：在 server.ts 的帧回调中同时观察遥测帧和模拟器的告警帧。
 */
import { randomUUID } from 'node:crypto'
import {
  alarmLevels,
  alarmTypes,
  cloneThresholds,
  thresholdBounds,
  thresholdKeys,
  type Alarm,
  type AlarmLevel,
  type AlarmType,
  type ThresholdKey,
  type Thresholds,
} from '../src/types/alarm.js'
import { metrics, limits } from '../src/utils/validate.js'
import type { Sample } from '../src/types/protocol.js'
import { ApiError } from './world/simulator.js'
import { csvAlarms } from './exports.js'

const MAX_RECORDS = 5000

export function defaultThresholds(): Thresholds {
  const out = {} as Thresholds
  for (const key of thresholdKeys) {
    const pair = limits[key]
    out[key] = [pair[0], pair[1]]
  }
  return out
}

function validateThresholds(input: unknown, partial = false, base?: Thresholds): Thresholds {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    throw new ApiError('阈值配置格式错误')
  const source = input as Record<string, unknown>
  for (const key of Object.keys(source))
    if (!thresholdKeys.includes(key as ThresholdKey)) throw new ApiError(`未知阈值项：${key}`)
  const out = partial && base ? cloneThresholds(base) : ({} as Thresholds)
  for (const key of thresholdKeys) {
    if (partial && source[key] === undefined) continue
    const pair = source[key]
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((value) => typeof value !== 'number' || !Number.isFinite(value))
    )
      throw new ApiError('每个阈值必须是 [下限, 上限] 两个有限数字')
    const [min, max] = pair as [number, number]
    const [boundMin, boundMax] = thresholdBounds[key]
    if (min >= max) throw new ApiError(`${key} 下限必须小于上限`)
    if (min < boundMin || max > boundMax)
      throw new ApiError(`${key} 阈值超出允许范围 ${boundMin} ~ ${boundMax}`)
    out[key] = [min, max]
  }
  return out
}

function text(value: unknown, label = '查询参数') {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new ApiError(`${label}格式错误`)
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}
function integer(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined || value === '') return fallback
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new ApiError('时间或分页参数错误')
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < min || number > max)
    throw new ApiError('时间或分页参数错误')
  return number
}

interface AlarmFilter {
  from: number
  to: number
  level?: AlarmLevel
  type?: AlarmType
  source?: string
  ack?: boolean
}

export interface AlarmCenterOptions {
  records?: Alarm[]
  thresholds?: Thresholds
  onChange?: (record: Alarm) => void
  onAlarm?: (record: Alarm) => void
  onThresholds?: (rules: Thresholds) => void
}

export class AlarmCenter {
  private records: Alarm[]
  private rules: Thresholds
  private previous = new Set<string>()
  private readonly onChange?: (record: Alarm) => void
  private readonly onAlarm?: (record: Alarm) => void
  private readonly onThresholds?: (rules: Thresholds) => void

  constructor(options: AlarmCenterOptions = {}) {
    this.records = [...(options.records ?? [])].sort((a, b) => a.ts - b.ts).slice(-MAX_RECORDS)
    this.rules = defaultThresholds()
    if (options.thresholds !== undefined) {
      try {
        this.rules = validateThresholds(options.thresholds)
      } catch {
        // 损坏或过期的本地阈值配置回退到默认值。
      }
    }
    this.onChange = options.onChange
    this.onAlarm = options.onAlarm
    this.onThresholds = options.onThresholds
  }

  get thresholds(): Thresholds {
    return cloneThresholds(this.rules)
  }
  get count() {
    return this.records.length
  }

  private create(input: Omit<Alarm, 'id' | 'ts' | 'ack'>, ts = Date.now()): Alarm {
    const record: Alarm = { id: randomUUID(), ts, ack: false, ...input }
    this.records.push(record)
    if (this.records.length > MAX_RECORDS) this.records.splice(0, this.records.length - MAX_RECORDS)
    this.onChange?.(record)
    return record
  }

  /** 模拟器原有的设备/任务告警统一写入告警中心，并保留原始 message 字段。 */
  device(message: string, ts = Date.now()): Alarm {
    const type: AlarmType = /目标持续不可达|移动受阻|无安全绕行空间/.test(message)
      ? 'task'
      : 'device'
    const level: AlarmLevel = /急停|电量不足/.test(message) ? 'critical' : 'warning'
    return this.create({ level, type, message }, ts)
  }

  /** 判断未确认的告警：只在进入越界区间时触发，恢复后才重新计数。 */
  observe(sample: Sample) {
    // 坏帧由模拟器发出 IMU 异常事件；不再重复生成阈值告警。
    if (sample.bad?.length) return
    const current = new Set<string>()
    for (const key of thresholdKeys) {
      const [min, max] = this.rules[key]
      const value = sample[key]
      const values = Array.isArray(value) ? value : [value]
      for (let index = 0; index < values.length; index++) {
        const number = values[index]
        if (typeof number !== 'number' || !Number.isFinite(number)) continue
        // 20% 以下的电量由模拟器的“电量不足”关键告警负责，避免同一次低电量发两条。
        if (key === 'battery' && number <= 20) continue
        const axis = Array.isArray(value) ? 'XYZ'[index] : ''
        const id = key + axis
        if (number < min || number > max) {
          current.add(id)
          if (!this.previous.has(id)) {
            const label = key === 'battery' ? '电量' : metrics[key][0]
            const record = this.create(
              {
                level: 'warning',
                type: 'threshold',
                message:
                  label +
                  (axis ? ` ${axis}` : '') +
                  ` 越界：${number.toFixed(2)}，范围 ${min} ~ ${max}`,
                source: key,
                value: number,
                threshold: [min, max],
              },
              sample.ts,
            )
            this.onAlarm?.(record)
          }
        }
      }
    }
    this.previous = current
  }

  updateThresholds(input: unknown): Thresholds {
    const next = validateThresholds(input, true, this.rules)
    this.rules = next
    this.previous.clear()
    this.onThresholds?.(cloneThresholds(next))
    return cloneThresholds(next)
  }

  ack(id: string, user: string): Alarm {
    const index = this.records.findIndex((record) => record.id === id)
    if (index < 0) throw new ApiError('告警记录不存在', 404)
    const current = this.records[index]
    if (current.ack) return current
    const next: Alarm = { ...current, ack: true, ackBy: user, ackAt: Date.now() }
    this.records[index] = next
    this.onChange?.(next)
    return next
  }

  private parseFilter(query: Record<string, unknown>): AlarmFilter {
    const from = integer(query.from, 0)
    const to = integer(query.to, Number.MAX_SAFE_INTEGER)
    if (from > to) throw new ApiError('开始时间晚于结束时间')
    const level = text(query.level, '告警级别')
    if (level !== undefined && !alarmLevels.includes(level as AlarmLevel))
      throw new ApiError('告警级别参数错误')
    const type = text(query.type, '告警类型')
    if (type !== undefined && !alarmTypes.includes(type as AlarmType))
      throw new ApiError('告警类型参数错误')
    const source = text(query.source, '来源')
    const ackText = text(query.ack, '确认状态')
    let ack: boolean | undefined
    if (ackText === 'true' || ackText === '1') ack = true
    else if (ackText === 'false' || ackText === '0') ack = false
    else if (ackText !== undefined) throw new ApiError('确认状态参数错误')
    return {
      from,
      to,
      level: level as AlarmLevel | undefined,
      type: type as AlarmType | undefined,
      source,
      ack,
    }
  }

  private filtered(query: Record<string, unknown>): Alarm[] {
    const filter = this.parseFilter(query)
    return this.records.filter(
      (record) =>
        record.ts >= filter.from &&
        record.ts <= filter.to &&
        (filter.level === undefined || record.level === filter.level) &&
        (filter.type === undefined || record.type === filter.type) &&
        (filter.source === undefined || record.source === filter.source) &&
        (filter.ack === undefined || record.ack === filter.ack),
    )
  }

  query(query: Record<string, unknown> = {}) {
    const page = integer(query.page, 1, 1)
    const size = integer(query.size, 20, 1, 3600)
    const rows = this.filtered(query).sort((a, b) => b.ts - a.ts)
    return {
      items: rows.slice((page - 1) * size, page * size),
      total: rows.length,
    }
  }

  csv(query: Record<string, unknown> = {}) {
    return csvAlarms(this.filtered(query).sort((a, b) => a.ts - b.ts))
  }
}
