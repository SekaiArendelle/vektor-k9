/** 告警记录、级别与阈值配置的共享类型；前端与模拟后端共用。 */

export const alarmLevels = ['info', 'warning', 'critical'] as const
export type AlarmLevel = (typeof alarmLevels)[number]

export const alarmTypes = ['threshold', 'device', 'task', 'system'] as const
export type AlarmType = (typeof alarmTypes)[number]

export const thresholdKeys = [
  'acc',
  'gyro',
  'mag',
  'temp',
  'humidity',
  'pressure',
  'ultrasonic',
  'battery',
] as const
export type ThresholdKey = (typeof thresholdKeys)[number]
export type Thresholds = Record<ThresholdKey, [number, number]>

/** 后端接受阈值的硬边界，避免管理员把量程设成无意义的值。 */
export const thresholdBounds: Record<ThresholdKey, [number, number]> = {
  acc: [-50, 50],
  gyro: [-250, 250],
  mag: [-120, 120],
  temp: [-50, 100],
  humidity: [0, 100],
  pressure: [300, 1200],
  ultrasonic: [0, 32],
  battery: [0, 100],
}

export interface Alarm {
  id: string
  ts: number
  level: AlarmLevel
  type: AlarmType
  message: string
  source?: string
  value?: number
  threshold?: [number, number]
  ack: boolean
  ackBy?: string
  ackAt?: number
}

export function cloneThresholds(rules: Thresholds): Thresholds {
  const out = {} as Thresholds
  for (const key of thresholdKeys) out[key] = [rules[key][0], rules[key][1]]
  return out
}
