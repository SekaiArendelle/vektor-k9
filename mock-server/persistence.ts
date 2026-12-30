/**
 * 模块4历史持久化：JSONL 追加写入，启动时恢复最近记录。
 * 只由 mock-server/index.ts 显式开启；测试不传 dataDir 时不会落盘。
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Command, Sample, Task } from '../src/types/protocol.js'
import type { Alarm, Thresholds } from '../src/types/alarm.js'

export interface PersistenceOptions {
  dataDir: string | URL
  maxSamples?: number
  maxTasks?: number
  maxLogs?: number
  maxAlarms?: number
}

type JsonlName = 'telemetry' | 'tasks' | 'logs' | 'alarms'
const files: Record<JsonlName, string> = {
  telemetry: 'telemetry.jsonl',
  tasks: 'tasks.jsonl',
  logs: 'logs.jsonl',
  alarms: 'alarms.jsonl',
}
const maxBytes: Record<JsonlName, number> = {
  telemetry: 64 * 1024 * 1024,
  tasks: 8 * 1024 * 1024,
  logs: 16 * 1024 * 1024,
  alarms: 8 * 1024 * 1024,
}

const clampLimit = (value: number | undefined, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback

export class Persistence {
  readonly dir: string
  private readonly limits: Record<JsonlName, number>
  constructor(options: PersistenceOptions) {
    this.dir =
      typeof options.dataDir === 'string' ? options.dataDir : fileURLToPath(options.dataDir)
    this.limits = {
      telemetry: clampLimit(options.maxSamples, 172800),
      tasks: clampLimit(options.maxTasks, 1000),
      logs: clampLimit(options.maxLogs, 20000),
      alarms: clampLimit(options.maxAlarms, 5000),
    }
    mkdirSync(this.dir, { recursive: true })
  }

  private file(name: JsonlName) {
    return join(this.dir, files[name])
  }
  private readRows<T>(name: JsonlName): T[] {
    const file = this.file(name)
    if (!existsSync(file)) return []
    const rows: T[] = []
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const text = line.trim()
      if (!text) continue
      try {
        rows.push(JSON.parse(text) as T)
      } catch {
        // 单行损坏不影响其余历史记录。
      }
    }
    return rows
  }
  private writeRows<T>(name: JsonlName, rows: T[]) {
    const file = this.file(name)
    const temp = file + '.tmp'
    writeFileSync(
      temp,
      rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''),
    )
    renameSync(temp, file)
  }
  private append<T>(name: JsonlName, row: T) {
    const file = this.file(name)
    appendFileSync(file, JSON.stringify(row) + '\n')
    try {
      if (statSync(file).size > maxBytes[name]) {
        this.writeRows(name, this.readRows(name).slice(-this.limits[name]))
      }
    } catch {
      // 存储压缩失败不影响当前请求。
    }
  }

  /** 追加型记录（遥测、指令），加载时保留最后 limit 条。 */
  private loadBounded<T>(name: JsonlName): T[] {
    const rows = this.readRows<T>(name)
    const kept = rows.slice(-this.limits[name])
    if (kept.length !== rows.length) this.writeRows(name, kept)
    return kept
  }
  /** 可更新记录（任务、告警），同一 id 以最后写入的一行为准。 */
  private loadLatest<T extends { id: string; ts: number }>(name: JsonlName): T[] {
    const rows = this.readRows<T>(name)
    const latest = new Map<string, T>()
    for (const row of rows) latest.set(row.id, row)
    const kept = [...latest.values()].sort((a, b) => a.ts - b.ts).slice(-this.limits[name])
    if (rows.length !== kept.length) this.writeRows(name, kept)
    return kept
  }

  loadSamples(): Sample[] {
    return this.loadBounded<Sample>('telemetry')
  }
  appendSample(sample: Sample) {
    this.append('telemetry', sample)
  }

  loadTasks(): Task[] {
    // 进程中断时仍处于执行中的任务，重启后不能继续驱动模拟器，标记为已终止。
    return this.loadLatest<Task>('tasks').map((task) =>
      task.status === 'running' || task.status === 'paused'
        ? { ...task, status: 'stopped' as const, message: '服务重启，任务已终止' }
        : task,
    )
  }
  appendTask(task: Task) {
    this.append('tasks', task)
  }

  loadLogs(): Command[] {
    return this.loadBounded<Command>('logs')
  }
  appendLog(log: Command) {
    this.append('logs', log)
  }

  loadAlarms(): Alarm[] {
    return this.loadLatest<Alarm>('alarms')
  }
  appendAlarm(alarm: Alarm) {
    this.append('alarms', alarm)
  }

  loadThresholds(): Thresholds | undefined {
    const file = join(this.dir, 'thresholds.json')
    if (!existsSync(file)) return undefined
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Thresholds
    } catch {
      return undefined
    }
  }
  saveThresholds(rules: Thresholds) {
    const file = join(this.dir, 'thresholds.json')
    const temp = file + '.tmp'
    writeFileSync(temp, JSON.stringify(rules, null, 2) + '\n')
    renameSync(temp, file)
  }
}
