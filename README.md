# VECTOR K9 · 机器狗实时监控与任务控制

Vue 3 + TypeScript 课程设计。单台虚拟机器狗在 20 m × 20 m 的仓库内运动。第一人称视角、Canvas 地图、姿态角、超声波与任务进度来自同一台模拟器。**无需实体机器狗、摄像头或外部服务**。

模块4已补齐服务端统一阈值、告警中心（记录 / 筛选 / 确认 / 导出）、历史持久化与统一 CSV 导出；仍保留三个演示账号，不包含用户管理系统。边界说明见 [模块4说明](docs/模块4-权限历史告警说明.md)。

![监控界面](docs/dashboard.jpg)

## 运行和部署

环境：Node.js 22.13+（建议 22 LTS 或 24 LTS；实测 26.14.0）、npm、现代 Chrome / Edge。首次安装需要访问 npm 仓库。Windows PowerShell 如限制执行 npm.ps1，可改用 npm.cmd。先进入含 package.json 的 repo 目录：

~~~sh
npm ci
npm run dev
~~~

打开终端显示的 Vite 地址，通常为 http://localhost:5173/ 。一个命令同时启动 Vite 和本地模拟器（127.0.0.1:3001）。不要同时运行 dev 和 start。Ctrl+C 停止。模拟器没有启用热重载，修改 mock-server 后需要重启。

|演示账号|密码|功能|
|---|---|---|
|admin 管理员|123456|监控、控制、模板管理、服务端阈值、告警确认、历史与开发故障注入|
|operator 操作员|123456|监控、控制、执行已有模板、规划与查询，不能修改模板和阈值|
|viewer 查看员|123456|监控、查看实时地图与历史、告警只读与导出；无控制页、无下发权限|

### 使用生产构建

~~~sh
npm ci
npm run build
npm start
~~~

打开 http://127.0.0.1:3001/ 。已附 dist/ 时可跳过构建，不能直接双击 dist/index.html。Express 同时提供静态文件、/api 和 /ws，生产模式关闭故障注入。部署到其他机器时复制项目（含 dist、mock-server、src/types 和 npm 清单），在目标机安装依赖并启动；服务默认只监听回环，远程访问需另设 HTTPS 反向代理，将所有路径指向 127.0.0.1:3001，并为 /ws 开启 HTTP/1.1 Upgrade。前端使用 hash 路由，不需要额外的 history fallback。自定义服务地址见 .env.example，复制为 .env.local 后重建，跨域服务需配置 CORS；HTTPS 页面使用 wss。固定演示密码、进程内会话及简化急停仅供本地教学，不应暴露到公网或直接用于真机。

## 演示路线

1. 选择管理员，登录。状态、传感器和仿真画面自动开始。切换加速度 / 陀螺仪 / 磁力计及时间范围，红色虚线为阈值。管理员在顶栏滑杆保存阈值后，服务端会广播给所有已登录终端；铃铛查看最近告警记录，历史页“告警记录”支持按级别 / 类型 / 来源 / 确认状态筛选、operator 或 admin 确认、CSV 导出。摄像面板可暂停、全屏或切换采样高度。外接视频需提供可访问、有跨域许可的 HLS m3u8；多码率选最近档，原生 HLS 由浏览器决定。RTMP 需先经媒体网关转 HLS。
2. 任务控制：按方向键或拖摇杆，Q/E 抬头、低头。松手归零。点击紧急停止，确认锁定后再次点击并确认解除。查看 CSV 指令日志。展开“往返巡检”或新建序列，执行并暂停、继续。手机端从左上角抽屉导航。
3. 路径规划：从初始位置点右上角通道（约 18.5,18.5），检查预览后下发。滚动或切换页面不终止运行中的服务端任务。点击货架会返回不可达。橙色移动障碍可能触发重规划。路径完成后可在历史页面按时间段查看、倍速回放并导出。
4. 开发模式顶栏烧瓶：依次尝试无效值、突变、低电量、恢复、断开 10 秒。网络恢复后要等下一轮退避到期才重新上线。所有浏览器共用机器人，建议分角色演示时一次仅一个终端控制。
5. 模板保存在 mock-server/templates.json，删除该运行时文件并重启可恢复内置模板。通过 `npm run dev` / `npm start` 启动时，遥测、任务、操作日志、告警与阈值会保存到项目根目录 `.data/`，重启后恢复；删除 `.data/` 并重启可清空历史。令牌、当前位姿以及进行中的任务不持久化（进行中任务重启后标记为已终止）。服务最多保留 172800 条遥测、1000 条任务、20000 条指令、5000 条告警。断开浏览器不会清除仿真状态。

## 工程结构与验收

- src/views、components、layouts：按路由懒加载；Element Plus、Vant 与 SCSS；Three.js 仓库视角（无 WebGL 自动回退 Canvas），ECharts 5 图表。
- src/types、api、ws、pinia、utils：共享协议、告警与阈值类型、Axios、心跳和退避、业务仓库、数据校验。地图和模拟器采用同一坐标定义。
- mock-server/world：碰撞检测、A*、运动和传感器；server.ts：Express、角色校验与 ws 分发；alarm-center.ts / persistence.ts / exports.ts：模块4的告警中心、历史持久化与 CSV 导出。开发与生产模式共用实现。
- npm test：11 项 Node 自动化测试（含新增的告警中心、阈值广播、确认权限、筛选导出和重启恢复）；npm run lint 检查前后端；npm run build 执行严格类型检查与生产构建。
- 生产构建后运行 node --import tsx tests/interaction.mjs：启动独立随机端口，执行三角色、摇杆、急停与地图测试。默认使用 Chrome，也可把 `CHROME_PATH` 指向本机 Edge（例如 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）。node --import tsx tests/realtime.mjs 观察默认 60 秒帧间隔和 JS 堆；设置 SECONDS_TO_RUN=1800 可观察半小时；设置 TEST_HLS=1 且 PATH 中有 FFmpeg 可额外测试本地测试图 HLS 播放与暂停。
- 运行开发服务后用 node tests/browser.mjs 生成多尺寸截图到上层 shots；node tests/demo.mjs 操作当前模拟器并生成演示帧到上层 frames，需初始位姿、默认模板和管理员。上述脚本使用 playwright-core，默认 Windows Chrome，可用 CHROME_PATH 指定浏览器路径。

## 提交材料

[报告](docs/课程设计报告.docx) · [交互原型](docs/交互原型.xmind) · [API](docs/接口文档.md) · [答辩](docs/答辩.pptx) · [带字幕实录](docs/demo.mp4) · [测试记录](docs/测试记录.md) · [模块4说明](docs/模块4-权限历史告警说明.md)

报告封面和答辩署名需由提交人填写。演示视频录制于优化前的 1 Hz 遥测版本；最终版已提高至 2 Hz，操作流程不变。
