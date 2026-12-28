import type { Sample } from '../types/protocol'
export const metrics = {
  acc: ['加速度', 'm/s²'],
  gyro: ['陀螺仪', '°/s'],
  mag: ['磁力计', 'μT'],
  temp: ['温度', '°C'],
  humidity: ['湿度', '%'],
  pressure: ['气压', 'hPa'],
  ultrasonic: ['超声波', 'm'],
} as const
export type Metric = keyof typeof metrics
export const limits: Record<Metric | 'battery', number[]> = {
  acc: [-14, 14],
  gyro: [-125, 125],
  mag: [-70, 70],
  temp: [0, 40],
  humidity: [10, 85],
  pressure: [950, 1080],
  ultrasonic: [0.35, 30],
  battery: [20, 100],
}
export const empty: Sample = {
  ts: 0,
  battery: 0,
  mode: '等待数据',
  acc: [0, 0, 0],
  gyro: [0, 0, 0],
  mag: [0, 0, 0],
  temp: 0,
  humidity: 0,
  pressure: 0,
  ultrasonic: 0,
  odom: 0,
}
/** 按传感器量程逐通道检查；允许转向、制动和低电量事件造成的合法阶跃。 */
export function validate(raw: Sample, prev: Sample): Sample {
  const out = { ...raw }
  const bad: string[] = []
  function check(n: number, p: number, max: number, key: string, min = -max, delta = max * 2) {
    if (!Number.isFinite(n) || n < min || n > max || (prev.ts && Math.abs(n - p) > delta)) {
      bad.push(key)
      return p
    }
    return n
  }
  for (const key of ['acc', 'gyro', 'mag'] as const) {
    out[key] = prev[key].map((p, i) =>
      check(raw[key]?.[i], p, { acc: 50, gyro: 250, mag: 120 }[key], key + '.' + 'XYZ'[i]),
    )
  }
  out.temp = check(raw.temp, prev.temp, 100, 'temp', -50, 10)
  out.humidity = check(raw.humidity, prev.humidity, 100, 'humidity', 0, 25)
  out.pressure = check(raw.pressure, prev.pressure, 1200, 'pressure', 300, 50)
  out.ultrasonic = check(raw.ultrasonic, prev.ultrasonic, 32, 'ultrasonic', 0)
  out.battery = check(raw.battery, prev.battery, 100, 'battery', 0)
  out.odom = check(raw.odom, prev.odom, 1e9, 'odom', 0)
  out.mode = raw.mode || prev.mode
  out.bad = bad
  return out
}
