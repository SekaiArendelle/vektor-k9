import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Request } from 'express'
import type { Command, Point, Step, Template } from '../src/types/protocol.js'
import { ApiError } from './world/simulator.js'

export function bounded(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
}
export function point(p: unknown): p is Point {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
}
function validStep(s: Step) {
  if (!s || !Number.isFinite(s.value)) return false
  switch (s.action) {
    case 'move':
      return Math.abs(s.value) <= 10
    case 'turn':
      return Math.abs(s.value) <= 360
    case 'wait':
      return bounded(s.value, 0, 60)
    case 'avoid_check':
    case 'stop':
      return true
    default:
      return false
  }
}
export function sequence(body: Partial<Template>) {
  const { name, steps } = body
  if (typeof name !== 'string' || !name.trim() || name.length > 80)
    throw new ApiError('名称应为 1-80 个字符')
  if (!Array.isArray(steps) || !steps.length || steps.length > 20 || !steps.every(validStep))
    throw new ApiError('步骤数量或参数无效')
  return { name: name.trim(), steps: steps.map(({ action, value }) => ({ action, value })) }
}

export class Templates {
  items: Template[] = [
    {
      id: 'patrol',
      name: '往返巡检',
      steps: [
        { action: 'move', value: 3 },
        { action: 'turn', value: 180 },
        { action: 'avoid_check', value: 0 },
        { action: 'move', value: 3 },
        { action: 'turn', value: 180 },
      ],
    },
  ]
  constructor(private file?: URL) {
    if (file && existsSync(file)) this.items = JSON.parse(readFileSync(file, 'utf8'))
  }
  update(id: string | undefined, body?: Partial<Template>) {
    if (id && !this.items.some((t) => t.id === id)) throw new ApiError('模板不存在', 404)
    const next = this.items.filter((t) => t.id !== id)
    const item = body ? { id: id ?? randomUUID(), ...sequence(body) } : undefined
    if (item) next.push(item)
    if (this.file) {
      const temp = new URL(this.file.href + '.tmp')
      writeFileSync(temp, JSON.stringify(next, null, 2))
      renameSync(temp, this.file)
    }
    this.items = next
    return item ?? { ok: true }
  }
}

function integer(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !bounded(Number(value), min, max))
    throw new ApiError('时间或分页参数错误')
  return Number(value)
}
export function inRange<T extends { ts: number }>(req: Request, list: T[]) {
  const from = integer(req.query.from, 0),
    to = integer(req.query.to, Number.MAX_SAFE_INTEGER)
  if (from > to) throw new ApiError('开始时间晚于结束时间')
  return list.filter((r) => r.ts >= from && r.ts <= to)
}
export function history<T extends { ts: number }>(req: Request, list: T[], ascending = false) {
  const page = integer(req.query.page, 1, 1),
    size = integer(req.query.size, 20, 1, 3600)
  const rows = inRange(req, list)
  if (!ascending) rows.reverse()
  return { items: rows.slice((page - 1) * size, page * size), total: rows.length }
}
export function csv(logs: Command[]) {
  const quote = (v: string | number) =>
    '"' +
    String(v)
      .replace(/^([=+@\-\t\r])/, "'$1")
      .replaceAll('"', '""') +
    '"'
  return (
    '\ufeffts,user,type,params,result\r\n' +
    logs
      .reverse()
      .map(({ ts, user, type, params, result }) =>
        [ts, user, type, params, result].map(quote).join(','),
      )
      .join('\r\n')
  )
}
