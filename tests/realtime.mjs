// 以真实浏览器观察业务帧到达间隔和 V8 堆采样，不将采样点当作泄漏证明。
import { createRobotServer } from '../mock-server/server.ts'
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const server = createRobotServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const root = 'http://127.0.0.1:' + server.address().port + '/'
const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader'],
})
const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
const tmp = mkdtempSync(join(tmpdir(), 'k9-'))
try {
  const secs = Number(process.env.SECONDS_TO_RUN || 60)
  const data = { pose: [], telemetry: [] }
  p.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const f = JSON.parse(payload)
      data[f.type]?.push([Date.now(), f.ts])
    }),
  )
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(root)
  await p.getByText('登录控制台').click()
  await p.getByText('在线', { exact: true }).first().waitFor()
  const cdp = await p.context().newCDPSession(p)
  // 使用页面观察器记录 IMU 更新触发的绘制时刻，排除首次装载。
  await p.evaluate(() => {
    window.trendPaints = []
    const original = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (
        this.canvas.closest('.plot') &&
        performance.now() - (window.trendPaints.at(-1) ?? 0) > 100
      )
        window.trendPaints.push(performance.now())
      return original.apply(this, args)
    }
  })
  const start = Date.now()
  const samples = []
  while (true) {
    const heap = await cdp.send('Runtime.getHeapUsage')
    const sec = (Date.now() - start) / 1000
    samples.push([Number(sec.toFixed(2)), Number((heap.usedSize / 1048576).toFixed(2))])
    if (sec >= secs) break
    await p.waitForTimeout(Math.min(5000, (secs - sec) * 1000))
  }
  console.log('Chrome', b.version(), '[s,JS heap MiB]', JSON.stringify(samples))
  for (const [key, frames] of Object.entries(data)) {
    const rows = frames.slice(2)
    assert.ok(rows.length > 1)
    for (const k of [0, 1]) {
      const gaps = rows.slice(1).map((v, i) => v[k] - rows[i][k])
      console.log(
        key,
        ['receive', 'server'][k],
        rows.length,
        'avg',
        (gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1),
        'max',
        Math.max(...gaps),
      )
    }
  }
  const paints = await p.evaluate(() => window.trendPaints)
  const intervals = paints.slice(1).map((v, i) => v - paints[i])
  console.log(
    'trend paints',
    paints.length,
    'avg',
    (intervals.reduce((a, b) => a + b, 0) / intervals.length).toFixed(1),
    'max',
    Math.max(...intervals),
  )
  if (process.env.SHOT)
    await p.screenshot({ path: process.env.SHOT, fullPage: true, quality: 92, type: 'jpeg' })
  if (process.env.TEST_HLS) {
    // 用本机 FFmpeg 测试图生成短 HLS 串流，无需外网或真实摄像头。
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=640x360:rate=15',
        '-t',
        '12',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-g',
        '30',
        '-hls_time',
        '2',
        '-hls_list_size',
        '0',
        '-f',
        'hls',
        'test.m3u8',
      ],
      { cwd: tmp },
    )
    await p.route(root + 'media/*', (r) => {
      const file = r.request().url().split('/').pop()
      return r.fulfill({
        path: join(tmp, file),
        contentType: file.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
      })
    })
    await p.locator('[title="视频源 / HLS"]').click()
    await p.getByLabel('HLS 地址').fill(root + 'media/test.m3u8')
    await p.getByText('连接 HLS').click()
    await p.waitForFunction(() => document.querySelector('video')?.currentTime > 1, undefined, {
      timeout: 10000,
    })
    await p.locator('[title="暂停"]').click()
    assert.ok(await p.locator('video').evaluate((v) => v.paused))
    console.log('PASS HLS playback and pause')
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}
