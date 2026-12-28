<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Video, Maximize, Minimize, Radio, Pause, Play, X } from 'lucide-vue-next'
import type Hls from 'hls.js'
import { useDevice } from '../pinia'
import { createCamera } from '../utils/camera'

const d = useDevice()
const root = ref<HTMLElement>()
const stage = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const video = ref<HTMLVideoElement>()
const paused = ref(false),
  external = ref(false),
  settings = ref(false)
const fullscreen = ref(false),
  expanded = ref(false)
const url = ref(''),
  error = ref(''),
  ready = ref(false)
const fps = ref(0),
  resolution = ref(''),
  pose = ref(d.pose)
const status = computed(() => {
  if (error.value) return 'ERROR'
  if (paused.value) return 'PAUSED'
  if (external.value) return ready.value ? 'LIVE' : 'LOADING'
  return d.online ? 'LIVE' : 'OFFLINE'
})
let camera: ReturnType<typeof createCamera> | undefined
let hls: Hls | undefined
const quality = ref(0)
// 仿真固定短边采样；HLS 多码率清单按最接近的高度选档。
function qualityChanged() {
  if (!hls?.levels.length) return
  const levels = hls.levels
  hls.currentLevel = !quality.value
    ? -1
    : levels.reduce(
        (best, item, i) =>
          Math.abs(item.height - quality.value) < Math.abs(levels[best].height - quality.value)
            ? i
            : best,
        0,
      )
}
watch(quality, qualityChanged)
let generation = 0,
  raf = 0,
  last = 0,
  start = 0,
  count = 0,
  baseline = 0
let dirty = true
const observer = new ResizeObserver(() => {
  dirty = true
})
watch(
  () => d.world,
  () => {
    dirty = true
    camera?.dispose()
    camera = undefined
  },
  { deep: true },
)

function resetCounter() {
  fps.value = start = count = last = 0
  baseline = video.value?.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
}
function frame(now: number) {
  raf = requestAnimationFrame(frame)
  if (paused.value || error.value) return
  const el = video.value!,
    surface = canvas.value!
  const dt = now - last
  if (dt < 1000 / 30 - 1 && !dirty) return
  if (external.value) {
    if (!ready.value) return
    const q = el.getVideoPlaybackQuality?.()
    count = q ? q.totalVideoFrames - baseline : 0
    resolution.value = `${el.videoWidth}×${el.videoHeight}`
  } else {
    if (!d.online && !dirty) return
    const { clientWidth: w, clientHeight: h } = stage.value!
    if (!w || !h || !d.world.size || !d.world.dynamic.w) return
    camera ??= createCamera(surface, d.world)
    const scale = quality.value ? quality.value / h : 1
    camera.draw(d.pose, dt, Math.round(w * scale), Math.round(h * scale))
    resolution.value = `${surface.width}×${surface.height}`
    count++
  }
  dirty = false
  last = now
  if (d.online) pose.value = d.pose
  if (!start) {
    start = now
    count = 0
  }
  if (now - start >= 1000) {
    fps.value = Math.max(0, Math.round((count * 1000) / (now - start)))
    start = now
    count = 0
    baseline = el.getVideoPlaybackQuality?.().totalVideoFrames ?? 0
  }
}
watch(
  () => d.online,
  () => {
    if (!external.value) resetCounter()
  },
)
function release() {
  generation++
  hls?.destroy()
  hls = undefined
  const el = video.value!
  el.onerror = null
  el.pause()
  el.removeAttribute('src')
  el.load()
  ready.value = false
  resetCounter()
}
function fail(id: number) {
  if (id !== generation) return
  release()
  error.value = 'HLS 播放失败，请检查地址、网络及跨域设置'
  settings.value = true
}
function simulation() {
  release()
  external.value = paused.value = settings.value = false
  resolution.value = error.value = ''
  dirty = true
}
async function stream() {
  const source = url.value.trim()
  if (!/^https?:\/\//i.test(source)) return
  release()
  const id = generation,
    el = video.value!
  external.value = true
  paused.value = settings.value = false
  resolution.value = error.value = ''
  el.onerror = () => fail(id)
  try {
    if (el.canPlayType('application/vnd.apple.mpegurl')) el.src = source
    else {
      const { default: Player } = await import('hls.js')
      if (generation !== id) return
      if (!Player.isSupported()) return fail(id)
      hls = new Player({ backBufferLength: 30 })
      hls.on(Player.Events.ERROR, (_event, data) => {
        if (data.fatal) fail(id)
      })
      hls.on(Player.Events.MANIFEST_PARSED, qualityChanged)
      hls.loadSource(source)
      hls.attachMedia(el)
    }
    if (!paused.value) await el.play()
  } catch {
    if (!paused.value) fail(id)
  }
}
function toggle() {
  paused.value = !paused.value
  resetCounter()
  if (!external.value) return
  if (paused.value) video.value!.pause()
  else {
    const id = generation
    video.value!.play().catch(() => {
      if (!paused.value) fail(id)
    })
  }
}
function syncFull() {
  fullscreen.value = document.fullscreenElement === root.value
}
async function full() {
  if (expanded.value) expanded.value = false
  else if (fullscreen.value) await document.exitFullscreen()
  else {
    try {
      await root.value!.requestFullscreen()
    } catch {
      expanded.value = true
    }
  }
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    settings.value = false
    expanded.value = false
  }
}
onMounted(() => {
  observer.observe(stage.value!)
  document.addEventListener('fullscreenchange', syncFull)
  document.addEventListener('keydown', escape)
  raf = requestAnimationFrame(frame)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  observer.disconnect()
  document.removeEventListener('fullscreenchange', syncFull)
  document.removeEventListener('keydown', escape)
  release()
  camera?.dispose()
})
</script>

<template>
  <section ref="root" class="panel camera" :class="{ expanded }">
    <div class="head">
      <Video class="accent" :size="19" />视觉回传
      <span class="state mono" :class="{ live: status === 'LIVE' }">{{ status }}</span>
    </div>
    <div ref="stage" class="stage" @dblclick.self="full" @click.self="settings = false">
      <canvas v-show="!external" ref="canvas" />
      <video
        v-show="external"
        ref="video"
        muted
        playsinline
        @playing="ready = true"
        @waiting="
          () => {
            ready = false
            resetCounter()
          }
        "
        @ended="ready = false"
      />
      <div class="shade" />
      <div class="readout mono">
        <span><b>CAM 01</b> &nbsp; {{ external ? 'HLS' : 'FPV' }}</span>
        <span>{{ resolution }} &nbsp; {{ status === 'LIVE' ? fps : 0 }} FPS</span>
      </div>
      <div class="brackets"><i /><i /><i /><i /></div>
      <svg class="sight" viewBox="0 0 80 80" aria-hidden="true">
        <circle
          cx="40"
          cy="40"
          r="21"
          fill="none"
          stroke="white"
          stroke-opacity=".7"
          stroke-dasharray="20 13"
          stroke-dashoffset="-6.5"
        />
        <path d="M3 40H29 M51 40H77 M40 3V29 M40 51V77" stroke="white" stroke-width="1.5" />
        <circle cx="40" cy="40" r="3" fill="var(--accent)" />
      </svg>
      <div v-if="status !== 'LIVE'" class="notice">
        {{ error || (paused ? '已暂停' : external ? '等待视频流…' : '设备离线') }}
      </div>
      <div class="bar">
        <div v-if="d.online || !external" class="coords mono">
          <span><b>X</b> {{ pose.x.toFixed(2) }}</span>
          <span><b>Y</b> {{ pose.y.toFixed(2) }}</span>
          <span><b>YAW</b> {{ Math.round(pose.yaw) }}°</span>
        </div>
        <div class="controls">
          <button :title="paused ? '继续播放' : '暂停'" :disabled="!!error" @click="toggle">
            <component :is="paused ? Play : Pause" :size="17" fill="currentColor" />
          </button>
          <select
            v-if="!external || !ready || hls"
            v-model.number="quality"
            aria-label="分辨率"
            style="
              background: #191c20aa;
              color: white;
              font-size: 12px;
              border: none;
              border-radius: 5px;
              padding: 4px;
            "
          >
            <option :value="0">自动</option>
            <option v-for="q in [360, 540, 720, 1080]" :key="q" :value="q">{{ q }}p</option>
          </select>
          <button
            title="视频源 / HLS"
            :class="{ selected: settings }"
            @click="settings = !settings"
          >
            <Radio :size="19" />
          </button>
          <button :title="fullscreen || expanded ? '退出全屏' : '全屏'" @click="full">
            <component :is="fullscreen || expanded ? Minimize : Maximize" :size="17" />
          </button>
        </div>
      </div>
      <form v-if="settings" class="source" @submit.prevent="stream">
        <div class="between">
          视频源<button type="button" title="关闭" @click="settings = false">
            <X :size="16" />
          </button>
        </div>
        <input
          v-model.trim="url"
          type="url"
          pattern="https?://.*"
          required
          aria-label="HLS 地址"
          placeholder="https://…/live.m3u8"
        />
        <div class="row">
          <button type="button" class="btn" @click="simulation">仓库仿真</button
          ><button class="btn primary">连接 HLS</button>
        </div>
      </form>
    </div>
  </section>
</template>

<style scoped lang="scss">
.camera {
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
  &.expanded {
    position: fixed;
    inset: 0;
    z-index: 5000;
    width: 100vw;
    height: 100dvh;
  }
  &:fullscreen,
  &.expanded {
    border: 0;
    border-radius: 0;
    background: var(--panel);
  }
}
.head {
  flex: none;
}
.state {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  letter-spacing: 1px;
  color: var(--muted);
  &::before {
    content: '';
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  &.live {
    color: var(--accent);
    &::before {
      box-shadow: 0 0 9px #c0fa5177;
    }
  }
}
.stage {
  position: relative;
  flex: 1;
  min-height: 0;
  background: #0c1219;
  color: white;
  container-type: inline-size;
  isolation: isolate;
  overflow: hidden;
  user-select: none;
  > :not(.bar, .source) {
    pointer-events: none;
  }
}
canvas,
video,
.shade {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.shade {
  background:
    linear-gradient(#030c18a6, transparent 23%, transparent 70%, #03090fda),
    radial-gradient(ellipse at center, transparent 45%, #020a1959);
}
.readout,
.bar {
  position: absolute;
  left: 21px;
  right: 21px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  text-shadow: 0 1px 4px #000;
  font-size: 12px;
  letter-spacing: 0.4px;
}
.readout {
  top: 17px;
  font-weight: 600;
}
.bar {
  bottom: 12px;
}
b {
  color: var(--accent);
}
.coords {
  display: flex;
  gap: 18px;
  font-size: 13px;
  white-space: nowrap;
}
.brackets {
  position: absolute;
  inset: 16% 7% 19%;
  opacity: 0.78;
  filter: drop-shadow(0 1px 2px #0006);
  i {
    position: absolute;
    width: 23px;
    height: 19px;
    border: solid white;
    border-width: 2px 0 0 2px;
  }
  i:nth-child(2) {
    right: 0;
    transform: scaleX(-1);
  }
  i:nth-child(3) {
    bottom: 0;
    transform: scaleY(-1);
  }
  i:nth-child(4) {
    bottom: 0;
    right: 0;
    transform: rotate(180deg);
  }
}
.sight,
.notice {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
}
.sight {
  width: clamp(52px, 10cqw, 80px);
  filter: drop-shadow(0 1px 2px #0009);
}
.notice {
  background: #070e17d9;
  padding: 8px 15px;
  border-radius: 6px;
  font-size: 13px;
  white-space: nowrap;
}
.controls {
  display: flex;
  gap: 2px;
  margin-left: auto;
  backdrop-filter: blur(8px);
  background: #0b121aaa;
  border: 1px solid #ffffff26;
  border-radius: 9px;
  padding: 2px;
}
button:not(.btn) {
  display: grid;
  place-items: center;
  width: 34px;
  height: 32px;
  border: none;
  color: inherit;
  background: none;
  cursor: pointer;
  border-radius: 6px;
  padding: 0;
  &:hover,
  &.selected {
    color: var(--accent);
    background: #ffffff17;
  }
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}
.source {
  position: absolute;
  bottom: 59px;
  right: 15px;
  width: min(305px, calc(100% - 30px));
  box-sizing: border-box;
  background: #10171af7;
  border: 1px solid #ffffff2e;
  border-radius: 12px;
  box-shadow: 0 8px 28px #0006;
  padding: 10px 14px 14px;
  font-size: 14px;
  input {
    width: 100%;
    box-sizing: border-box;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--text);
    padding: 9px;
    margin: 7px 0 12px;
    outline-color: var(--accent);
  }
  .btn {
    flex: 1;
    justify-content: center;
  }
}
@container (max-width:480px) {
  .bar,
  .readout {
    left: 10px;
    right: 10px;
    font-size: 10px;
    letter-spacing: 0;
  }
  .bar {
    bottom: 7px;
  }
  .readout {
    top: 11px;
  }
  .coords {
    gap: 7px;
    font-size: clamp(9px, 3.1cqw, 12px);
  }
  .controls button:not(.btn) {
    width: 28px;
    height: 28px;
  }
  .brackets i {
    width: 15px;
    height: 14px;
  }
  .notice {
    font-size: 11px;
  }
}
</style>
