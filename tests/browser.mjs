// 浏览器验收：需先 npm run dev，设置 CHROME_PATH 可更换本机浏览器。
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader'],
})
const p = await b.newPage(),
  errs = []
p.on('pageerror', (e) => {
  console.log(e)
  errs.push(e.message)
})
p.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 200))
})
p.setDefaultTimeout(12000)
const wait = (ms) => p.waitForTimeout(ms),
  root = process.env.TEST_URL || 'http://localhost:5173/',
  screens = process.env.SHOTS || '../shots'
async function shot(name) {
  await wait(700)
  await p.screenshot({ path: screens + '/' + name + '.png', fullPage: true })
  const gap = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  console.log(name, gap, (await p.locator('body').innerText()).slice(0, 210).replaceAll('\n', ' '))
  if (gap > 1) errs.push(name + ' overflow')
}
try {
  await p.goto(root)
  await p.getByText('登录控制台').waitFor()
  await shot('login')
  await p.getByText('登录控制台').click()
  await p.getByText('在线', { exact: true }).first().waitFor()
  await wait(2000)
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [768, 1024],
    [375, 667],
  ]) {
    await p.setViewportSize({ width, height })
    for (const page of ['', 'control', 'map', 'history']) {
      await p.goto(root + '#/' + page)
      await p.locator('main .panel').first().waitFor()
      await shot((page || 'dashboard') + width)
    }
  }
  assert.deepEqual(errs, [])
} finally {
  await b.close()
}
