import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import type { Frame, Role } from '../src/types/protocol.js'
import { createRobotServer } from '../mock-server/server.js'
import { clear, plan } from '../mock-server/world/planner.js'
import { Simulator } from '../mock-server/world/simulator.js'

async function fixture(t: TestContext, dev = true) {
  const server = createRobotServer({ dev })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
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
    if (status >= 400) assert.equal(typeof data.message, 'string')
    return data
  }
  async function login(username: Role): Promise<string> {
    const data = await call('/auth/login', '', { username, password: '123456' })
    assert.equal(data.role, username)
    return data.token
  }
  return { request, call, login, url: `ws://${host}/ws?token=` }
}

const template = {
  name: '巡检',
  steps: [
    { action: 'move', value: 1 },
    { action: 'wait', value: 5 },
  ],
}

test('A* connects exact endpoints without cutting shelf corners; patrol forces a new path', () => {
  const r = new Simulator(undefined, 0)
  assert.equal(plan(r.world, r.position, [7, 2]), null)
  assert.equal(plan(r.world, r.position, [0, 2]), null)
  const detour = plan(r.world, r.position, [5.1, 2.2])!
  assert(detour.length > 5)
  assert.deepEqual(detour.path.at(-1), [5.1, 2.2])
  detour.path.slice(1).forEach((q, i) => assert(clear(r.world, detour.path[i], q)))
  const initial = plan(r.world, r.position, [10, 18])!
  const task = r.start('追踪', [], initial.path)
  let progress = 0
  for (let ts = 100; ts <= 30000 && r.active; ts += 100) {
    r.tick(ts)
    assert(clear(r.world, r.position))
    assert(task.progress >= progress)
    progress = task.progress
  }
  assert.notDeepEqual(task.path, initial.path)
  assert.equal(task.status, 'success')
  assert.equal(progress, 100)
  assert(Math.hypot(r.pose.x - 10, r.pose.y - 18) < 1e-6)
})

test('kinematics, watchdog, ray range and signed sequence steps', () => {
  const r = new Simulator(undefined, 0)
  assert.equal(r.samples[0].ultrasonic, 18)
  r.move(2, 0, 20, 0)
  for (let i = 100; i <= 400; i += 100) r.tick(i)
  assert.equal(r.pose.v, 0)
  assert.equal(r.pose.pitch, 7)
  assert(Math.abs(r.pose.y - 2.7) < 1e-6)
  const task = r.start('序列', [
    { action: 'turn', value: -90 },
    { action: 'wait', value: 0.2 },
    { action: 'move', value: -1 },
    { action: 'avoid_check', value: 0 },
    { action: 'stop', value: 0 },
  ])
  for (let ts = 500; ts <= 4000; ts += 100) r.tick(ts)
  assert.equal(task.status, 'success')
  assert.equal(r.pose.yaw, 0)
  assert(Math.abs(r.pose.x - 9) < 1e-6)
  assert.equal(r.samples.at(-1)?.odom, 1.7)
})

test('avoid_check detours around a crate; unguarded sequence stops short of collision', () => {
  for (const avoid of [true, false]) {
    const r = new Simulator(undefined, 0)
    Object.assign(r.pose, { x: 6.2, y: 9, yaw: 270 })
    const task = r.start('货架避障', [
      avoid ? { action: 'avoid_check', value: 0 } : { action: 'move', value: 3 },
    ])
    for (let ts = 100; ts <= 15000 && r.active; ts += 100) {
      r.tick(ts)
      assert(clear(r.world, r.position))
    }
    assert.equal(task.status, avoid ? 'success' : 'failed')
    if (avoid) assert(r.pose.y < 8 && r.pose.x < 5.7)
    else assert(r.pose.y > 8.3)
  }
})

test('authentication, roles, validation, template CRUD and production isolation', async (t) => {
  const { call, login } = await fixture(t, false)
  await call('/map', '', undefined, 401)
  await call('/auth/login', '', { username: 'admin', password: 'wrong' }, 401)
  const admin = await login('admin'),
    op = await login('operator'),
    viewer = await login('viewer')
  assert.equal((await call('/map', viewer)).size, 20)
  await call('/e-stop', viewer, {}, 403)
  await call('/templates', op, template, 403)
  await call('/dev/inject', admin, { kind: 'nan' }, 404)
  for (const steps of [
    [],
    Array(21).fill(template.steps[0]),
    [{ action: 'turn', value: -361 }],
    [{ action: 'move', value: 11 }],
    [{ action: 'wait', value: -1 }],
  ]) {
    await call('/tasks', op, { type: 'sequence', name: '无效', steps }, 400)
  }
  const { id } = await call('/templates', admin, template)
  await call(`/templates/${id}`, admin, { ...template, name: '新名称' }, 200, 'PUT')
  assert.equal((await call('/templates', viewer)).at(-1).name, '新名称')
  await call(`/templates/${id}`, admin, undefined, 200, 'DELETE')
  await call(`/templates/${id}`, admin, undefined, 404, 'DELETE')
  await call('/auth/logout', viewer, {})
  await call('/map', viewer, undefined, 401)
})

test('task transitions, emergency interlock, paginated history and audit CSV', async (t) => {
  const { call, login, request } = await fixture(t)
  const op = await login('operator')
  await call('/plan', op, { goal: [7, 3] }, 422)
  const { path } = await call('/plan', op, { goal: [10, 18] })
  const { id } = await call('/tasks', op, { type: 'follow_path', path })
  for (const [action, status] of [
    ['pause', 'paused'],
    ['resume', 'running'],
    ['stop', 'stopped'],
  ]) {
    assert.equal((await call(`/tasks/${id}/${action}`, op, {})).status, status)
  }
  const seq = { type: 'sequence', ...template }
  await call('/tasks', op, seq)
  await call('/e-stop', op, {})
  await call('/tasks', op, seq, 409)
  const motion = { v: 1, w: 120, pitch: -45 }
  await call('/move', op, motion, 409)
  await call('/reset', op, {})
  await call('/move', op, { ...motion, v: 3 }, 400)
  await call('/move', op, motion)
  const { items, total } = await call('/history/tasks?page=2&size=1', op)
  assert.equal(total, 2)
  assert.equal(items[0].id, id)
  const rows = (await call('/history/telemetry?size=3600', op)).items
  assert(rows.some((s: { mode: string }) => s.mode === '急停'))
  assert(rows[0].ts <= rows.at(-1).ts)
  await call('/history/logs?page=0', op, undefined, 400)
  assert.equal((await call('/history/logs?from=0&to=1', op)).total, 0)
  const csv = await request('/logs/export', op)
  assert.match(csv.headers.get('Content-Type')!, /text\/csv/)
  assert.match(await csv.text(), /急停锁定/)
})

test('WS snapshots, ping, injected faults, offline and logout', { timeout: 6000 }, async (t) => {
  const { call, login, url } = await fixture(t)
  const admin = await login('admin'),
    op = await login('operator')
  await call('/dev/inject', op, { kind: 'nan' }, 403)
  const inject = (kind: string) => call('/dev/inject', admin, { kind })
  const ws = new WebSocket(url + admin)
  const frames: Frame[] = []
  ws.on('message', (data) => frames.push(JSON.parse(data.toString())))
  await once(ws, 'open')
  ws.send('ping')
  while (!frames.some((f) => f.type === 'pong')) await once(ws, 'message')
  assert(frames.some((f) => f.type === 'pose' && f.payload.yaw === 90))
  for (const kind of ['nan', 'spike', 'low_battery']) await inject(kind)
  const closed = once(ws, 'close')
  await inject('disconnect')
  await closed
  const samples = frames.flatMap((f) => (f.type === 'telemetry' ? [f.payload] : []))
  assert(samples.some((s) => s.acc[0] === null))
  assert(samples.some((s) => s.acc[0] > 100))
  assert(samples.some((s) => s.battery === 10))
  assert(frames.some((f) => f.type === 'alarm'))
  await assert.rejects(once(new WebSocket(url + admin), 'open'), /503/)
  await inject('restore')
  const live = new WebSocket(url + admin)
  await once(live, 'open')
  const end = once(live, 'close')
  await call('/auth/logout', admin, {})
  await end
  await assert.rejects(once(new WebSocket(url + admin), 'open'), /401/)
})
