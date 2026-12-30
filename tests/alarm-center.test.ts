import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import type { Frame, Role, Sample } from '../src/types/protocol.js'
import { AlarmCenter, defaultThresholds } from '../mock-server/alarm-center.js'
import { createRobotServer } from '../mock-server/server.js'
import { empty } from '../src/utils/validate.js'

const enough = (extra: Partial<Sample> = {}): Sample => ({
  ...empty,
  ts: 1000,
  battery: 90,
  mode: '待机',
  acc: [0, 0, 9.81],
  gyro: [0, 0, 0],
  mag: [32, 0, 41],
  temp: 24,
  humidity: 50,
  pressure: 1013,
  ultrasonic: 2,
  ...extra,
})

test('alarm center: server thresholds, hysteresis, ack, filters, validation and CSV escaping', () => {
  const emitted: string[] = []
  const center = new AlarmCenter({ onAlarm: (alarm) => emitted.push(alarm.message) })
  const rules = defaultThresholds()
  rules.temp = [30, 40]
  center.updateThresholds(rules)
  center.observe(enough())
  center.observe(enough({ ts: 1500 }))
  assert.equal(emitted.length, 1)
  assert.match(emitted[0], /温度.*越界.*30 ~ 40/)
  center.observe(enough({ ts: 2000, temp: 35 }))
  center.observe(enough({ ts: 2500, temp: 24 }))
  assert.equal(emitted.length, 2)
  const threshold = center.query({ type: 'threshold', source: 'temp' }).items[0]
  assert.equal(threshold.level, 'warning')
  assert.equal(threshold.type, 'threshold')
  assert.equal(threshold.source, 'temp')
  assert.equal(threshold.value, 24)
  assert.deepEqual(threshold.threshold, [30, 40])
  assert.equal(threshold.ack, false)

  // 低电量关键告警由模拟器发送，阈值中心不重复生成 20% 以下电池阈值告警。
  const low = new AlarmCenter()
  low.updateThresholds({ ...defaultThresholds(), battery: [30, 100] })
  low.observe(enough({ battery: 10 }))
  assert.equal(low.query({ source: 'battery' }).total, 0)

  const device = center.device('急停已锁定', 3000)
  assert.equal(device.level, 'critical')
  assert.equal(device.type, 'device')
  const acked = center.ack(device.id, 'operator')
  assert.equal(acked.ack, true)
  assert.equal(acked.ackBy, 'operator')
  assert.equal(center.ack(device.id, 'admin').ackBy, 'operator')
  assert.equal(center.query({ ack: 'true' }).total, 1)
  assert.equal(center.query({ ack: 'false' }).total, 2)
  assert.equal(center.query({ type: 'device', level: 'critical' }).total, 1)
  assert.throws(() => center.ack('missing', 'admin'), /告警记录不存在/)

  assert.throws(() => center.updateThresholds({ ...defaultThresholds(), temp: [40, 30] }), /下限/)
  assert.throws(() => center.updateThresholds({ ...defaultThresholds(), temp: [-51, 40] }), /超出/)
  assert.throws(
    () => center.updateThresholds({ ...defaultThresholds(), gravity: [0, 1] }),
    /未知阈值项/,
  )
  assert.throws(
    () => center.updateThresholds({ ...defaultThresholds(), temp: [0, NaN as number] }),
    /有限数字/,
  )
  assert.throws(() => center.query({ level: 'fatal' }), /告警级别/)
  assert.throws(() => center.query({ ack: 'maybe' }), /确认状态/)

  const injection = new AlarmCenter()
  injection.device('=SUM(A1:A2)', 4000)
  const csv = injection.csv()
  assert.match(csv, /^\ufeff/)
  assert.match(csv, /"'=SUM\(A1:A2\)"/)
})

async function fixture(t: TestContext, dataDir?: string, dev = true) {
  const server = createRobotServer({ dev, dataDir })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let stopped = false
  const close = () =>
    stopped
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          stopped = true
          server.close(() => resolve())
        })
  t.after(close)
  const addr = server.address()
  assert(addr && typeof addr === 'object')
  const host = `127.0.0.1:${addr.port}`
  function request(path: string, token = '', body?: object, method = body ? 'POST' : 'GET') {
    return fetch(`http://${host}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  async function call(path: string, token = '', body?: object, status = 200, method?: string) {
    const res = await request(path, token, body, method)
    const data = await res.json()
    assert.equal(res.status, status, `${path}: ${JSON.stringify(data)}`)
    return data
  }
  async function login(username: Role): Promise<string> {
    const data = await call('/auth/login', '', { username, password: '123456' })
    return data.token
  }
  return { request, call, login, close, url: `ws://${host}/ws?token=` }
}

async function waitFor<T>(label: string, read: () => Promise<T | undefined>, timeout = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const value = await read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
  throw new Error(`timeout waiting for ${label}`)
}

test('HTTP: server thresholds, alarms, ack permissions, filters, WS broadcast and server exports', async (t) => {
  const { request, call, login, close, url } = await fixture(t)
  const admin = await login('admin'),
    operator = await login('operator'),
    viewer = await login('viewer')

  const defaults = await call('/settings/thresholds', viewer)
  assert.deepEqual(defaults.temp, [0, 40])
  await call('/settings/thresholds', viewer, defaults, 403, 'PUT')
  await call('/settings/thresholds', operator, defaults, 403, 'PUT')
  const invalid = { ...defaults, temp: [40, 30] }
  await call('/settings/thresholds', admin, invalid, 400, 'PUT')
  const custom = { ...defaults, temp: [30, 40] }
  assert.deepEqual((await call('/settings/thresholds', admin, custom, 200, 'PUT')).temp, [30, 40])
  assert.deepEqual((await call('/settings/thresholds', viewer)).temp, [30, 40])

  const threshold = await waitFor('server threshold alarm', async () => {
    const page = await call('/history/alarms?source=temp&type=threshold&ack=false', viewer)
    return page.total > 0 ? page.items[0] : undefined
  })
  assert.match(threshold.message, /温度.*越界/)
  assert.equal(threshold.level, 'warning')

  const frames: Frame[] = []
  const ws = new WebSocket(url + admin)
  ws.on('message', (data) => frames.push(JSON.parse(data.toString())))
  await once(ws, 'open')
  await waitFor('initial thresholds frame', async () =>
    frames.some((f) => f.type === 'thresholds' && f.payload.temp[0] === 30) ? true : undefined,
  )
  await call('/settings/thresholds', admin, defaults, 200, 'PUT')
  await waitFor('broadcast thresholds frame', async () =>
    frames.some((f) => f.type === 'thresholds' && f.payload.temp[0] === 0) ? true : undefined,
  )
  ws.close()

  await call('/e-stop', operator, {})
  const critical = await waitFor('critical device alarm', async () => {
    const page = await call('/history/alarms?type=device&level=critical', viewer)
    return (
      page.items.find((item: { message: string }) => item.message.includes('急停')) ?? undefined
    )
  })
  await call('/alarms/' + critical.id + '/ack', viewer, {}, 403)
  const acked = await call('/alarms/' + critical.id + '/ack', operator, {})
  assert.equal(acked.ack, true)
  assert.equal(acked.ackBy, 'operator')
  assert((await call('/history/alarms?ack=true', viewer)).total >= 1)
  await call('/history/alarms?level=fatal', viewer, undefined, 400)

  const alarmCsv = await request('/alarms/export?type=threshold', viewer)
  assert.match(alarmCsv.headers.get('Content-Type')!, /text\/csv/)
  assert.match(await alarmCsv.text(), /温度.*越界/)
  const telemetryCsv = await request('/history/telemetry/export', viewer)
  assert.match(telemetryCsv.headers.get('Content-Type')!, /text\/csv/)
  assert.match(await telemetryCsv.text(), /AccX/)
  const taskCsv = await request('/history/tasks/export', viewer)
  assert.match(taskCsv.headers.get('Content-Type')!, /text\/csv/)
  assert.match(await taskCsv.text(), /任务ID/)

  await call('/reset', operator, {})
  await call('/tasks', operator, {
    type: 'sequence',
    name: '立即结束',
    steps: [{ action: 'stop', value: 0 }],
  })
  const done = await waitFor('finished task history', async () => {
    const page = await call('/history/tasks?status=success', viewer)
    return page.items.find((task: { name: string }) => task.name === '立即结束') ?? undefined
  })
  assert(done.id)
  assert.equal(
    (await call('/history/tasks?status=nonsense', viewer, undefined, 400)).message.length > 0,
    true,
  )
  await call('/history/logs?user=admin', viewer)
  await call('/history/logs?user=operator', viewer)
  await close()
})

test('persistence: threshold, telemetry, task, log and alarm survive restart', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'vektor-k9-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const first = await fixture(t, directory)
  const admin = await first.login('admin'),
    operator = await first.login('operator')
  const defaults = await first.call('/settings/thresholds', admin)
  const custom = { ...defaults, temp: [5, 35] }
  await first.call('/settings/thresholds', admin, custom, 200, 'PUT')
  const task = await first.call('/tasks', operator, {
    type: 'sequence',
    name: '持久化任务',
    steps: [{ action: 'stop', value: 0 }],
  })
  await waitFor('persisted task finish', async () => {
    const page = await first.call('/history/tasks?status=success', admin)
    return page.items.some((item: { id: string }) => item.id === task.id) ? true : undefined
  })
  await first.call('/e-stop', operator, {})
  await new Promise((resolve) => setTimeout(resolve, 650))
  const oldSamples = (await first.call('/history/telemetry?size=3600', admin)).total
  const oldAlarms = (await first.call('/history/alarms?size=100', admin)).total
  const oldLogs = (await first.call('/history/logs?size=100', admin)).total
  assert(oldSamples > 0 && oldAlarms > 0 && oldLogs > 0)
  await first.close()

  const second = await fixture(t, directory)
  const nextAdmin = await second.login('admin')
  assert.deepEqual((await second.call('/settings/thresholds', nextAdmin)).temp, [5, 35])
  assert((await second.call('/history/telemetry?size=3600', nextAdmin)).total >= oldSamples)
  assert((await second.call('/history/alarms?size=100', nextAdmin)).total >= oldAlarms)
  assert((await second.call('/history/logs?size=100', nextAdmin)).total >= oldLogs)
  assert(
    (await second.call('/history/tasks?status=success&size=100', nextAdmin)).items.some(
      (item: { name: string }) => item.name === '持久化任务',
    ),
  )
  await second.close()
})
