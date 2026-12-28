import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import express, { type ErrorRequestHandler } from 'express'
import { WebSocket, WebSocketServer } from 'ws'
import type { Command, Frame, Role } from '../src/types/protocol.js'
import { bounded, csv, history, inRange, point, sequence, Templates } from './data.js'
import { plan } from './world/planner.js'
import { ApiError, append, Simulator } from './world/simulator.js'

export function createRobotServer({
  dev = false,
  templateFile,
}: { dev?: boolean; templateFile?: URL } = {}) {
  const app = express(),
    api = express.Router(),
    server = createServer(app)
  const sessions = new Map<string, Role>()
  const sockets = new Map<WebSocket, string>()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
  const logs: Command[] = [],
    templates = new Templates(templateFile)
  let offlineUntil = 0
  const robot = new Simulator((frame) => {
    if (!sockets.size) return
    const data = JSON.stringify(frame)
    for (const ws of sockets.keys()) {
      if (ws.bufferedAmount > 1024 * 1024) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) ws.send(data)
    }
  })
  server.on('upgrade', (req, socket, head) => {
    const url = new URL('http://localhost' + req.url)
    const token = url.searchParams.get('token') ?? ''
    const error =
      url.pathname !== '/ws'
        ? '404 Not Found'
        : !sessions.has(token)
          ? '401 Unauthorized'
          : Date.now() < offlineUntil
            ? '503 Service Unavailable'
            : ''
    if (error) {
      socket.end(`HTTP/1.1 ${error}\r\nConnection: close\r\n\r\n`)
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, token)
      ws.on('close', () => sockets.delete(ws))
      ws.on('error', () => ws.terminate())
      const send = (frame: Frame) => ws.send(JSON.stringify(frame))
      ws.on('message', (msg, binary) => {
        if (!binary && msg.toString() === 'ping') send({ type: 'pong', ts: Date.now() })
      })
      const ts = Date.now(),
        sample = robot.samples.at(-1)!
      send({ type: 'pose', ts, payload: robot.pose })
      send({ type: 'telemetry', ts: sample.ts, payload: sample })
      send({ type: 'task_progress', ts, payload: robot.task })
    })
  })
  let timer: ReturnType<typeof setInterval>
  server.on('listening', () => {
    timer = setInterval(() => robot.tick(), 100)
  })
  server.on('close', () => {
    clearInterval(timer)
    wss.close()
  })
  const close = server.close.bind(server)
  server.close = (cb) => {
    for (const ws of sockets.keys()) ws.terminate()
    return close(cb)
  }

  app.disable('x-powered-by')
  app.use('/api', api)
  api.use(express.json({ limit: '64kb' }))
  api.use((req, res, next) => {
    req.body ??= {}
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.post('/auth/login', (req, res) => {
    const { username: role, password } = req.body
    if (!['admin', 'operator', 'viewer'].includes(role) || password !== '123456')
      throw new ApiError('用户名或密码错误', 401)
    const token = randomUUID()
    sessions.set(token, role)
    res.json({ token, role })
  })
  api.use((req, res, next) => {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1] ?? ''
    const role = sessions.get(token)
    if (!role) throw new ApiError('请先登录', 401)
    res.locals.token = token
    if (req.method === 'GET' || req.method === 'HEAD') return next()
    const ts = Date.now(),
      type = req.method + ' ' + req.path
    const params = JSON.stringify(req.body, (k, v) =>
      /password|token/i.test(k) ? '***' : v,
    ).slice(0, 2048)
    res.on('finish', () =>
      append(logs, { ts, user: role, type, params, result: res.locals.message ?? '成功' }, 20000),
    )
    next()
  })
  api.post('/auth/logout', (_req, res) => {
    const token = res.locals.token
    sessions.delete(token)
    for (const [ws, key] of sockets) if (key === token) ws.close(1008, 'logout')
    res.json({ ok: true })
  })
  api.get('/map', (_req, res) => res.json(robot.world))
  api.get('/templates', (_req, res) => res.json(templates.items))
  api.get('/history/telemetry', (req, res) => res.json(history(req, robot.samples, true)))
  api.get('/history/tasks', (req, res) => res.json(history(req, robot.tasks)))
  api.get('/history/logs', (req, res) => res.json(history(req, logs)))
  api.get('/logs/export', (req, res) =>
    res
      .attachment('commands.csv')
      .type('text/csv')
      .send(csv(inRange(req, logs))),
  )

  api.use((_req, res, next) => {
    if (sessions.get(res.locals.token) === 'viewer') throw new ApiError('只读账号无控制权限', 403)
    next()
  })
  api.post('/plan', (req, res) => {
    const { goal } = req.body
    if (!point(goal)) throw new ApiError('目标坐标无效')
    const result = plan(robot.world, robot.position, goal)
    if (!result) throw new ApiError('目标不可达：越界、障碍物或安全间距不足', 422)
    res.json(result)
  })
  api.post('/tasks', (req, res) => {
    const { type, path } = req.body
    if (type === 'sequence') {
      const { name, steps } = sequence(req.body)
      res.json(robot.start(name, steps))
    } else if (
      type === 'follow_path' &&
      Array.isArray(path) &&
      path.length >= 2 &&
      path.length <= 2000 &&
      path.every(point)
    ) {
      res.json(robot.start('路径追踪', [], path))
    } else throw new ApiError('任务类型或路径无效')
  })
  api.post('/tasks/:id/:action', (req, res) => {
    const { id, action } = req.params
    if (!['pause', 'resume', 'stop'].includes(action)) throw new ApiError('未知任务操作', 404)
    res.json(robot.control(id, action))
  })
  api.post('/move', (req, res) => {
    const { v, w, pitch } = req.body
    if (!bounded(v, -2, 2) || !bounded(w, -120, 120) || !bounded(pitch, -45, 45))
      throw new ApiError('速度或俯仰角速度越界')
    robot.move(v, w, pitch)
    res.json({ ok: true })
  })
  api.post(['/e-stop', '/reset'], (req, res) => {
    robot.emergency(req.path.toLowerCase().startsWith('/e-stop'))
    res.json({ ok: true })
  })
  api.use((_req, res, next) => {
    if (sessions.get(res.locals.token) !== 'admin') throw new ApiError('仅管理员可操作', 403)
    next()
  })
  api.post('/templates', (req, res) => res.json(templates.update(undefined, req.body)))
  api.put('/templates/:id', (req, res) => res.json(templates.update(req.params.id, req.body)))
  api.delete('/templates/:id', (req, res) => res.json(templates.update(req.params.id)))
  if (dev)
    api.post('/dev/inject', (req, res) => {
      const { kind } = req.body
      if (!['disconnect', 'nan', 'spike', 'low_battery', 'restore'].includes(kind))
        throw new ApiError('未知异常类型')
      if (kind === 'disconnect') {
        offlineUntil = Date.now() + 10000
        for (const ws of sockets.keys()) ws.close(1012, 'offline')
      } else {
        if (kind === 'restore') offlineUntil = 0
        robot.inject(kind)
      }
      res.json({ ok: true })
    })
  api.use(() => {
    throw new ApiError('接口不存在', 404)
  })
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    const status =
      err instanceof ApiError
        ? err.status
        : err.status === 413
          ? 413
          : err.status === 400
            ? 400
            : 500
    const message =
      err instanceof ApiError
        ? err.message
        : status === 500
          ? '服务器内部错误'
          : '请求内容无效或过大'
    res.locals.message = message
    res.status(status).json({ message })
  }
  api.use(errors)
  if (!dev) app.use(express.static('dist'))
  return server
}
