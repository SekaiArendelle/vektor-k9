// 可复现演示流程：运行 npm run dev 后，node tests/demo.mjs。用本机 Chrome 录制，帧保存在项目外。
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const dir = '../frames/'
fs.mkdirSync(dir, { recursive: true })
const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--enable-unsafe-swiftshader'],
})
const p = await b.newPage({ viewport: { width: 1440, height: 960 } })
p.setDefaultTimeout(6000)
p.on('pageerror', (e) => console.log('ERROR', e.message))
const root = 'http://localhost:5173/'
const wait = (ms) => p.waitForTimeout(ms),
  click = async (selector) => {
    const el =
      typeof selector === 'string' ? p.getByText(selector, { exact: true }).first() : selector
    await el.hover()
    await wait(320)
    await el.click()
  },
  title = (t) => p.locator('[title="' + t + '"]').first(),
  nav = (s) => click(p.locator('nav').getByText(s)),
  key = async (s, ms) => {
    await p.keyboard.down(s)
    await wait(ms)
    await p.keyboard.up(s)
  }
let running = true,
  epoch = 0,
  count = 0,
  prev = 0,
  manifest = ''
async function capture() {
  while (running) {
    const ts = Date.now() - epoch
    const buf = await p.screenshot({ type: 'jpeg', quality: 88 })
    if (count) manifest += 'duration ' + (ts - prev) / 1000 + '\n'
    prev = ts
    let file = count++ + '.jpg'
    fs.writeFileSync(dir + file, buf)
    manifest += "file '" + file + "'\n"
    await wait(Math.max(10, ts + 125 - (Date.now() - epoch)))
  }
}
async function note(text) {
  console.log(Math.round((Date.now() - epoch) / 1000), text)
  await p.evaluate((text) => {
    let caption = document.querySelector('#caption')
    if (!caption) {
      caption = document.createElement('div')
      caption.id = 'caption'
      caption.style.cssText =
        'position:fixed;bottom:0;left:0;right:0;height:54px;color:#f7f8fb;font:bold 20px/54px Microsoft YaHei;text-align:center;background:#090b0ef5;z-index:99999;border-top:1px solid #535858;pointer-events:none'
      document.body.append(caption)
    }
    caption.innerHTML =
      '<span style="color:#c0fa51;font:700 italic 19px Arial">VECTOR K9</span> &nbsp; / &nbsp; ' +
      text
  }, text)
}
async function section(message, work) {
  await note(message)
  try {
    await work()
  } catch (e) {
    console.log('FAIL', e.message.slice(0, 350))
    await p.keyboard.press('Escape')
  }
}
async function inject(label) {
  await click(title('仿真实验'))
  await wait(700)
  await click(label)
  await wait(1000)
}
await p.goto(root)
await p.getByText('登录控制台').waitFor()
epoch = Date.now()
const recorded = capture()
try {
  await section('机器狗实时监控与任务控制系统　｜　管理员、操作员、查看员三种身份', async () => {
    await wait(2500)
    await click('操作员')
    await wait(1200)
    await click('管理员')
    await wait(1200)
    await click('登录控制台')
    await wait(3200)
  })
  await section('实时监控　｜　10 Hz 位姿驱动仓库视角，环境与惯性数据每秒更新', async () => {
    await wait(4300)
    await click('陀螺仪')
    await wait(2800)
    await click('磁力计')
    await wait(3000)
    await click('加速度')
  })
  await section('视觉回传　｜　暂停画面、调整分辨率，或连接外部 HLS 视频流', async () => {
    await click(title('暂停'))
    await wait(1700)
    await click(title('继续播放'))
    await p.getByLabel('分辨率').selectOption('540')
    await wait(1600)
    await click(title('视频源 / HLS'))
    await wait(2900)
    await click('仓库仿真')
    await wait(800)
  })
  await section('手动控制　｜　拖动摇杆前进，松手即停；Q、E 调整俯仰', async () => {
    await nav('任务控制')
    await wait(2400)
    const r = await p.locator('.disc').boundingBox()
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x, y - 66, { steps: 14 })
    await wait(1400)
    await p.mouse.up()
    await wait(1200)
    await key('q', 700)
    await wait(800)
    await key('e', 700)
    await wait(1500)
  })
  await section('安全控制　｜　运动中急停，立即清空动作并锁定控制面板', async () => {
    await p.keyboard.down('ArrowUp')
    await wait(600)
    await click('紧急停止')
    await p.keyboard.up('ArrowUp')
    await wait(3500)
    await click('已急停 · 解除锁定')
    await wait(1100)
    await click('解除')
    await wait(1600)
  })
  await section('任务模板　｜　展开动作序列，执行前进、转向、避障检测和返程', async () => {
    await click(p.locator('summary').first())
    await wait(2600)
    await click('执行')
    await wait(2600)
    await click('暂停')
    await wait(2200)
    await click('继续')
    await wait(1800)
  })
  await section('跨页面同步　｜　任务继续运行，位姿、速度和航向同步回传', async () => {
    await nav('实时监控')
    await click('陀螺仪')
    await wait(10500)
  })
  await section('路径规划　｜　在栅格地图选取目标，A* 搜索绕开膨胀后的障碍区域', async () => {
    await nav('路径规划')
    await wait(2300)
    const el = p.getByLabel('机器狗实时栅格地图'),
      r = await el.boundingBox()
    await el.click({ position: { x: 30 + (r.width - 60) * 0.93, y: 30 + (r.height - 60) * 0.08 } })
    await wait(4800)
    await click('下发路径')
    await wait(3800)
  })
  await section('任务执行　｜　已行驶路径高亮，支持暂停、继续和终止', async () => {
    await click('暂停')
    await wait(3500)
    await click('继续')
    await wait(5000)
  })
  await section('同一仿真世界　｜　地图上的运动同时改变第一人称视角和传感器读数', async () => {
    await nav('实时监控')
    await wait(7500)
    await nav('路径规划')
    await wait(6400)
  })
  await section('历史数据　｜　按时间查询，选择信号，倍速回放遥测曲线', async () => {
    await nav('历史数据')
    await wait(2200)
    await click('角速度')
    await wait(2000)
    await p.locator('main select').first().selectOption('16')
    await click(p.getByLabel('播放', { exact: true }))
    await wait(6600)
  })
  await section('操作审计　｜　查看任务完成情况，切换指令日志并导出 CSV', async () => {
    await p.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }))
    await wait(2200)
    await click('指令日志')
    await wait(3000)
    const exported = p.waitForEvent('download')
    await click(p.locator('button').filter({ hasText: '导出 CSV' }).last())
    await exported
    await wait(1800)
    await p.evaluate(() => scrollTo(0, 0))
    await nav('实时监控')
    await wait(1600)
  })
  await section('异常测试　｜　注入 IMU 突变，用上一帧有效值兜底并标记异常点', async () => {
    await inject('IMU 突变')
    await wait(5000)
  })
  await section('告警中心　｜　模拟电量骤降，查看告警日志与传感器阈值', async () => {
    await inject('低电量')
    await wait(2400)
    await click(title('告警日志'))
    await wait(2800)
    await p.keyboard.press('Escape')
    await wait(500)
    await inject('恢复正常')
    await click(title('告警阈值'))
    await wait(2400)
    await p.keyboard.press('Escape')
    await wait(800)
  })
  await section('连接恢复　｜　断开推流 10 秒，客户端指数退避重连并同步状态', async () => {
    await inject('断开 10 秒')
    await wait(17200)
    await p.getByText('在线', { exact: true }).first().waitFor()
  })
  await section('响应式布局　｜　手机端保留监控、任务控制、急停与地图操作', async () => {
    await p.evaluate(() => {
      const fr = document.createElement('iframe')
      fr.style.cssText =
        'width:375px;height:667px;border:6px solid #41454c;border-radius:18px;box-shadow:0 0 0 1400px #0c0e10ed;position:fixed;left:50%;top:47%;transform:translate(-50%,-50%) scale(1.22);z-index:9999'
      fr.src = '/#/control'
      document.body.append(fr)
    })
    await wait(4400)
    await p
      .frames()
      .at(-1)
      .goto(root + '#/map')
    await wait(4400)
    await p.evaluate(() => document.querySelector('iframe').remove())
  })
  await note('演示结束　｜　Vue 3 · TypeScript · WebSocket · ECharts · Three.js')
  await wait(Math.max(4200, 185000 - (Date.now() - epoch)))
} finally {
  running = false
  await recorded
  fs.writeFileSync(dir + 'record.txt', manifest)
  console.log('done', prev, count)
  await b.close()
}
