/** 模块4服务端 CSV 导出：统一 BOM、转义和公式注入防护。 */
import type { Alarm } from '../src/types/alarm.js'
import type { Sample, Task } from '../src/types/protocol.js'

const statusNames: Record<Task['status'], string> = {
  running: '执行中',
  paused: '已暂停',
  stopped: '已终止',
  success: '已完成',
  failed: '失败',
}
const levelNames: Record<Alarm['level'], string> = {
  info: '提示',
  warning: '警告',
  critical: '严重',
}
const typeNames: Record<Alarm['type'], string> = {
  threshold: '阈值',
  device: '设备',
  task: '任务',
  system: '系统',
}

function localTime(ts: number) {
  return new Date(ts - new Date(ts).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ')
}
function quote(value: unknown) {
  const text = String(value ?? '')
    .replace(/^([=+@\-\t\r])/, "'$1")
    .replaceAll('"', '""')
  return `"${text}"`
}
function row(fields: unknown[]) {
  return fields.map(quote).join(',') + '\r\n'
}
function document(header: string[], rows: unknown[][]) {
  return '\ufeff' + header.map(quote).join(',') + '\r\n' + rows.map(row).join('')
}

export function csvSamples(samples: Sample[]) {
  return document(
    [
      '时间戳',
      '时间',
      '模式',
      '电量(%)',
      'AccX',
      'AccY',
      'AccZ',
      'GyroX',
      'GyroY',
      'GyroZ',
      'MagX',
      'MagY',
      'MagZ',
      '温度',
      '湿度',
      '气压',
      '超声波',
      '里程',
      '异常字段',
    ],
    samples.map((s) => [
      s.ts,
      localTime(s.ts),
      s.mode,
      s.battery,
      ...s.acc,
      ...s.gyro,
      ...s.mag,
      s.temp,
      s.humidity,
      s.pressure,
      s.ultrasonic,
      s.odom,
      s.bad?.join(';'),
    ]),
  )
}

export function csvTasks(tasks: Task[]) {
  return document(
    ['时间戳', '时间', '任务ID', '任务名称', '状态', '进度(%)', '说明', '路径'],
    tasks.map((t) => [
      t.ts,
      localTime(t.ts),
      t.id,
      t.name,
      statusNames[t.status],
      t.progress,
      t.message,
      JSON.stringify(t.path),
    ]),
  )
}

export function csvAlarms(alarms: Alarm[]) {
  return document(
    ['时间戳', '时间', '级别', '类型', '来源', '告警内容', '是否确认', '确认人', '确认时间'],
    alarms.map((a) => [
      a.ts,
      localTime(a.ts),
      levelNames[a.level],
      typeNames[a.type],
      a.source,
      a.message,
      a.ack ? '是' : '否',
      a.ackBy,
      a.ackAt === undefined ? '' : localTime(a.ackAt),
    ]),
  )
}
