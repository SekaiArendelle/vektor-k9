// 在独立的随机端口验证 dist 与生产模式模拟器，不会影响运行中的演示。
import { createRobotServer } from '../mock-server/server.ts'
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const server = createRobotServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader'],
})
console.log('version', b.version())
const errors = []
try {
  for (const [role, width, height] of [
    ['查看员', 1920, 1080],
    ['操作员', 768, 1024],
    ['管理员', 375, 667],
  ]) {
    const p = await b.newPage({ viewport: { width, height } })
    p.setDefaultTimeout(6500)
    p.on('pageerror', (e) => errors.push(e.message))
    const get = (t) => p.getByText(t, { exact: true }).first()
    await p.goto(url)
    await get(role).click()
    await get('登录控制台').click()
    await get('在线').waitFor()
    await p.goto(url + '#/control')
    await p.waitForTimeout(600)
    if (role === '查看员') {
      assert.equal(await p.locator('.disc').count(), 0)
      assert.ok(!p.url().includes('control'))
    } else {
      await p.locator('.disc').waitFor()
      assert.equal(await p.locator('.add').count(), role === '管理员' ? 1 : 0)
      const move = []
      p.on('request', (r) => {
        if (r.url().endsWith('/move')) move.push(r.postDataJSON())
      })
      await p.locator('.disc').scrollIntoViewIfNeeded()
      const r = await p.locator('.disc').boundingBox()
      const x = r.x + r.width / 2,
        y = r.y + r.height / 2
      for (const [dx, dy] of [
        [0, -50],
        [0, 50],
        [50, 0],
        [-50, 0],
      ]) {
        await p.mouse.move(x, y)
        await p.mouse.down()
        await p.mouse.move(x + dx, y + dy)
        await p.waitForTimeout(230)
        await p.mouse.up()
        await p.waitForTimeout(120)
      }
      for (const key of ['q', 'e']) {
        await p.keyboard.down(key)
        await p.waitForTimeout(160)
        await p.keyboard.up(key)
        await p.waitForTimeout(180)
      }
      for (const axis of ['v', 'w', 'pitch'])
        assert.ok(
          move.some((m) => m[axis] > 0) && move.some((m) => m[axis] < 0),
          axis + ' commands: ' + JSON.stringify(move),
        )
      assert.deepEqual(move.at(-1), { v: 0, w: 0, pitch: 0 })
      await get('紧急停止').click()
      await p.locator('.unlock').waitFor()
      await p.locator('.unlock').click()
      await get('解除').click()
      await get('紧急停止').waitFor()
      await p.goto(url + '#/map')
      const canvas = p.getByLabel('机器狗实时栅格地图')
      await canvas.waitFor()
      const rect = await canvas.boundingBox(),
        pad = rect.width < 400 ? 22 : 30
      await canvas.click({
        position: {
          x: pad + 0.15 * (rect.width - 2 * pad),
          y: pad + 0.15 * (rect.width - 2 * pad),
        },
      })
      await p
        .getByText(/规划失败/)
        .first()
        .waitFor()
      await canvas.click({ position: { x: rect.width / 2, y: rect.height * 0.64 } })
      await get('下发路径').click()
      await get('暂停').click()
      await get('继续').click()
      await get('终止').click()
      await get('已终止').waitFor()
    }
    await p.locator('.account').click()
    await get('退出登录').click()
    await get('登录控制台').waitFor()
    console.log('PASS', role, width)
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
  server.close()
}
