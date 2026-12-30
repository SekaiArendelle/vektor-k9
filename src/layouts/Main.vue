<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import {
  Bell,
  Maximize,
  Minimize,
  TriangleAlert,
  X,
  SlidersHorizontal,
  FlaskConical,
  LogOut,
  ChevronDown,
  Radio,
  Clock3,
  Menu,
  Check,
} from 'lucide-vue-next'
import { ElDrawer, ElMessage, ElPopover } from 'element-plus'
import { Popup as VanPopup } from 'vant'
import { connect, useAlarm, useDevice, useUser } from '../pinia'
import { metrics } from '../utils/validate'
import { menu } from '../router'
import { api } from '../api'
const route = useRoute(),
  u = useUser(),
  d = useDevice(),
  a = useAlarm(),
  drawer = ref(''),
  nav = ref(false),
  now = ref(new Date()),
  full = ref(false)
const dev = import.meta.env.DEV,
  roles = { admin: '管理员', operator: '操作员', viewer: '查看员' },
  levelNames = { info: '提示', warning: '警告', critical: '严重' },
  scenarios = {
    nan: '无效数据',
    spike: 'IMU 突变',
    low_battery: '低电量',
    disconnect: '断开 10 秒',
    restore: '恢复正常',
  }
const tabs = computed(() => menu.filter((t) => t.path !== '/control' || u.canControl))
const draft = ref(JSON.parse(JSON.stringify(a.rules)) as typeof a.rules)
let socket: ReturnType<typeof connect>, timer: number
function screen() {
  full.value = !!document.fullscreenElement
}
onMounted(() => {
  socket = connect()
  timer = window.setInterval(() => (now.value = new Date()), 1000)
  document.addEventListener('fullscreenchange', screen)
})
onBeforeUnmount(() => {
  socket?.close()
  clearInterval(timer)
  document.removeEventListener('fullscreenchange', screen)
})
async function logout() {
  try {
    await api.post('/auth/logout')
  } finally {
    window.dispatchEvent(new Event('expired'))
  }
}
async function inject(kind: string) {
  await api.post('/dev/inject', { kind })
  drawer.value = ''
  ElMessage.success('已发送仿真事件')
}
async function save() {
  if (
    Object.values(draft.value).some(
      ([lo, hi]) => !Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi,
    )
  )
    return ElMessage.warning('请输入有效数值，下限必须小于上限')
  try {
    const saved = await a.saveRules(draft.value)
    draft.value = JSON.parse(JSON.stringify(saved)) as typeof draft.value
    drawer.value = ''
    ElMessage.success('告警阈值已保存，对所有终端生效')
  } catch {
    // Axios 拦截器已经提示错误；保留抽屉便于修正后重试。
  }
}
async function toggle() {
  try {
    if (full.value) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    ElMessage.warning('浏览器不支持全屏')
  }
}
</script>
<template>
  <header>
    <div class="bar wrap">
      <button class="icon hamburger" aria-label="菜单" @click="nav = true"><Menu /></button>
      <div class="brand"><img src="/mark.svg" />VECTOR <b>K9</b></div>
      <nav>
        <RouterLink v-for="t in tabs" :key="t.path" class="row" :to="t.path"
          ><component :is="t.icon" :size="18" />{{ t.name }}</RouterLink
        >
      </nav>
      <div class="row tools">
        <button v-if="dev && u.admin" class="icon" title="仿真实验" @click="drawer = '仿真实验'">
          <FlaskConical /></button
        ><button
          v-if="u.admin"
          class="icon"
          title="告警阈值"
          @click="
            () => {
              draft = JSON.parse(JSON.stringify(a.rules))
              drawer = '告警阈值'
            }
          "
        >
          <SlidersHorizontal /></button
        ><button class="icon desktop" title="全屏" @click="toggle">
          <Minimize v-if="full" /><Maximize v-else /></button
        ><button
          class="icon"
          title="告警日志"
          @click="
            () => {
              drawer = '告警日志'
              a.unread = 0
              void a.loadRecent().catch(() => {})
            }
          "
        >
          <Bell /><i v-if="a.unread">{{ Math.min(99, a.unread) }}</i></button
        ><ElPopover trigger="click" width="155"
          ><template #reference
            ><button class="row account">
              <strong>{{ u.role[0].toUpperCase() }}</strong><span>{{ roles[u.role] }}</span
              ><ChevronDown :size="15" /></button></template
          ><button class="btn" @click="logout"><LogOut :size="16" />退出登录</button></ElPopover
        >
      </div>
    </div>
  </header>
  <VanPopup
    v-model:show="nav"
    position="left"
    style="height: 100%; width: 240px; background: var(--panel); padding: 30px 15px"
    ><div class="brand"><img src="/mark.svg" />VECTOR <b>K9</b></div>
    <RouterLink
      v-for="t in tabs"
      :key="t.path"
      class="row mobile-link"
      :to="t.path"
      @click="nav = false"
      ><component :is="t.icon" :size="18" />{{ t.name }}</RouterLink
    ></VanPopup
  >
  <main class="wrap">
    <div class="between title">
      <div class="row">
        <h1>{{ route.name }}</h1>
        <span class="device mono">K9-01</span
        ><span :class="['row', d.online ? 'accent' : 'error']"
          ><Radio :size="16" />{{
            d.online ? '在线' : d.retry ? '重连中 · ' + d.retry + 's' : '连接中'
          }}</span
        >
      </div>
      <time class="row muted mono"
        ><Clock3 :size="15" />{{ now.toLocaleDateString('sv-SE') }} &nbsp;
        {{ now.toTimeString().slice(0, 8) }}</time
      >
    </div>
    <div v-if="a.banner || !d.online || d.locked" class="row warning">
      <TriangleAlert :size="18" /><span>{{
        !d.online
          ? '设备未连接 · 等待实时数据'
          : d.locked
            ? '急停锁定 · 请在任务控制页解除'
            : a.banner
      }}</span
      ><button v-if="a.banner" class="icon" aria-label="关闭提示" @click="a.banner = ''">
        <X />
      </button>
    </div>
    <RouterView />
  </main>
  <ElDrawer :model-value="!!drawer" :title="drawer" size="min(420px,100%)" @close="drawer = ''">
    <template v-if="drawer === '告警日志'"
      ><p v-if="!a.entries.length" class="muted">暂无告警记录</p>
      <div v-for="(e, i) in a.entries" :key="e.id ?? i" class="entry">
        <small class="mono muted">{{ new Date(e.ts).toLocaleString() }}</small>
        <span v-if="e.level" class="level" :class="e.level">{{ levelNames[e.level] }}</span>
        <p>{{ e.message }}</p>
      </div></template
    >
    <template v-if="drawer === '仿真实验'"
      ><p class="muted">仅开发环境 · 影响所有已连接的仿真终端</p>
      <button v-for="(label, k) in scenarios" :key="k" class="btn scenario" @click="inject(k)">
        {{ label }}
      </button></template
    >
    <template v-if="drawer === '告警阈值'"
      ><p class="muted">阈值由服务端统一保存，保存后对所有已登录终端生效。</p>
      <div class="rule muted"><span>传感器</span><span>下限</span><span>上限</span></div>
      <div v-for="(v, k) in draft" :key="k" class="rule">
        <label>{{ k === 'battery' ? '电量 %' : metrics[k].join(' ') }}</label><input
          v-model.number="v[0]"
          type="number"
        /><input v-model.number="v[1]" type="number" />
      </div>
      <button class="btn primary" @click="save"><Check :size="16" />保存阈值</button></template
    ></ElDrawer
  >
</template>
<style scoped lang="scss">
header {
  background: #16181b;
  border-bottom: 1px solid var(--line);
}
.bar,
nav {
  display: flex;
  align-items: center;
  height: 68px;
}
.bar {
  justify-content: space-between;
  gap: 14px;
}
nav {
  gap: clamp(12px, 2vw, 42px);
  a {
    height: 100%;
    padding: 0 7px;
    color: #a2a9b4;
    position: relative;
    font-weight: 500;
  }
  a:hover {
    color: white;
  }
  .router-link-exact-active:after {
    content: '';
    position: absolute;
    bottom: -1px;
    left: 0;
    right: 0;
    height: 3px;
    background: var(--accent);
  }
}
.router-link-exact-active {
  color: var(--accent);
}
.account {
  border-left: 1px solid var(--line);
  padding-left: 18px;
  margin-left: 5px;
  strong {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: #37432a;
    color: var(--accent);
    font-size: 16px;
  }
}
.icon i {
  font: 11px monospace;
  color: white;
  background: #dd404c;
  position: absolute;
  right: -3px;
  top: -2px;
  border-radius: 12px;
  padding: 2px 5px;
}
.title {
  height: 78px;
  font-size: 13px;
}
.device {
  background: #272b30;
  font-size: 13px;
  padding: 4px 9px;
  border-radius: 5px;
  margin: 0 5px;
}
.title h1 {
  font-size: 23px;
  margin: 0 8px 0 0;
}
.title span.row {
  gap: 6px;
}
.warning {
  padding: 9px 14px;
  border-radius: 8px;
  background: #391d21;
  color: #ff8892;
  border: 1px solid #803438;
  margin-bottom: 15px;
  overflow-wrap: anywhere;
  span {
    flex: 1;
  }
  button {
    margin-left: auto;
  }
}
.hamburger {
  display: none;
}
.rule {
  display: grid;
  grid-template-columns: 1.45fr 1fr 1fr;
  gap: 9px;
  margin: 0 0 18px;
  align-items: center;
  input {
    background: var(--bg);
    width: 100%;
    color: white;
    border: 1px solid var(--line);
    padding: 8px;
    border-radius: 6px;
  }
}
.scenario {
  margin: 8px 0;
  width: 100%;
}
.entry {
  border-bottom: 1px solid var(--line);
  padding-top: 14px;
  overflow-wrap: anywhere;
}
.level {
  margin-left: 8px;
  font-size: 11px;
  font-weight: 600;
  &.critical {
    color: var(--red);
  }
  &.warning {
    color: #ffad58;
  }
  &.info {
    color: var(--cyan);
  }
}
.mobile-link {
  padding: 16px;
  margin-top: 16px;
}
@media (max-width: 1000px) {
  nav {
    display: none;
  }
  .hamburger {
    display: grid;
  }
  .tools {
    margin-left: auto;
  }
}
@media (max-width: 650px) {
  .bar {
    height: 56px;
    gap: 6px;
  }
  .desktop,
  .account span,
  .account svg,
  time {
    display: none;
  }
  .account {
    padding-left: 6px;
    margin: 0;
  }
  .tools {
    gap: 2px;
  }
  .title {
    height: 60px;
  }
  .title h1 {
    font-size: 19px;
  }
  .device {
    margin: 0;
  }
  .bar .brand {
    font-size: 15px;
    gap: 3px;
  }
  .brand img {
    width: 23px;
  }
}
</style>
