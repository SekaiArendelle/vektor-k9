<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Point, Pose, Rect, World } from '../types/protocol'

const props = defineProps<{
  world: World
  pose: Pose
  path: Point[]
  progress: number
  goal?: Point
  disabled: boolean
}>()
const emit = defineEmits<{ select: [point: Point] }>()
const base = ref<HTMLCanvasElement>()
const layer = ref<HTMLCanvasElement>()
let observer: ResizeObserver
let width = 0,
  pad = 0,
  unit = 0,
  frame = 0
let accent = '',
  cyan = ''
const X = (x: number) => pad + x * unit
const Y = (y: number) => width - pad - y * unit
const orange = '#ffad58'

type Pen = CanvasRenderingContext2D
function obstacle(ctx: Pen, rect: Rect, moving = false) {
  const x = X(rect.x),
    y = Y(rect.y + rect.h),
    w = rect.w * unit,
    h = rect.h * unit
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.fillStyle = moving ? '#844d25' : '#34404b'
  ctx.fill()
  ctx.strokeStyle = moving ? orange : '#788797'
  ctx.lineWidth = moving ? 2 : 1
  ctx.stroke()
  ctx.clip()
  ctx.globalAlpha = 0.36
  ctx.beginPath()
  for (let i = -h; i < w; i += 7) {
    ctx.moveTo(x + i, y + h)
    ctx.lineTo(x + i + h, y)
  }
  ctx.stroke()
  ctx.restore()
}

// Static canvas stays composited below the transparent motion layer.
function rebuild() {
  if (!base.value || !layer.value) return
  width = base.value.getBoundingClientRect().width
  const size = props.world.size
  pad = width < 400 ? 22 : 30
  unit = size > 0 ? (width - 2 * pad) / size : 0
  const styles = getComputedStyle(base.value)
  accent = styles.getPropertyValue('--accent').trim() || '#c0fa51'
  cyan = styles.getPropertyValue('--cyan').trim() || '#43d6ee'
  for (const el of [base.value, layer.value]) {
    el.width = el.height = Math.round(width * window.devicePixelRatio)
    if (width) el.getContext('2d')!.scale(el.width / width, el.width / width)
  }
  dirty = []
  if (unit <= 0) return
  const ctx = base.value.getContext('2d')!
  ctx.fillStyle = '#121a20'
  ctx.fillRect(pad, pad, size * unit, size * unit)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '11px monospace'
  ctx.fillStyle = '#96a6b3'
  for (let i = 0; i <= size; i += 0.5) {
    ctx.strokeStyle = i % 2 === 0 ? '#32414b' : '#202c35'
    ctx.beginPath()
    ctx.moveTo(X(i), Y(0))
    ctx.lineTo(X(i), Y(size))
    ctx.moveTo(X(0), Y(i))
    ctx.lineTo(X(size), Y(i))
    ctx.stroke()
    if (i % (unit < 14 ? 4 : 2) === 0) {
      ctx.fillText(String(i), X(i), Y(0) + 14)
      ctx.fillText(String(i), pad / 2, Y(i))
    }
  }
  ctx.fillStyle = cyan
  ctx.fillText('Y', pad, pad / 2)
  ctx.fillText('X', width - pad / 2, Y(0))
  props.world.obstacles.forEach((rect) => obstacle(ctx, rect))
  draw()
}

let dirty: Rect[] = []
function mark(x: number, y: number, w = 0, h = 0, margin = 16) {
  dirty.push({ x: x - margin, y: y - margin, w: w + margin * 2, h: h + margin * 2 })
}
function route(ctx: Pen) {
  const points = props.path
  if (points.length < 2) return
  const line = new Path2D()
  let length = 0
  points.forEach(([x, y], i) => {
    const prev = points[i - 1]
    if (!prev) return line.moveTo(X(x), Y(y))
    line.lineTo(X(x), Y(y))
    const dx = X(prev[0]) - X(x),
      dy = Y(prev[1]) - Y(y)
    length += Math.hypot(dx, dy)
    mark(X(x) + Math.min(dx, 0), Y(y) + Math.min(dy, 0), Math.abs(dx), Math.abs(dy), 6)
  })
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = cyan
  ctx.setLineDash([6, 6])
  ctx.stroke(line)
  if (length && props.progress > 0) {
    ctx.setLineDash([length * Math.min(props.progress / 100, 1), length + 1])
    ctx.strokeStyle = accent
    ctx.lineWidth = 4
    ctx.stroke(line)
  }
  ctx.restore()
}

function dot(ctx: Pen, x: number, y: number, radius: number, color: string) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
}
let robot: Pose
function draw() {
  if (!layer.value || unit <= 0 || !robot) return
  const ctx = layer.value.getContext('2d')!
  for (const r of dirty) ctx.clearRect(r.x, r.y, r.w, r.h)
  dirty = []
  const rect = robot.dynamic || props.world.dynamic
  if (rect) {
    mark(X(rect.x), Y(rect.y + rect.h), rect.w * unit, rect.h * unit, 4)
    obstacle(ctx, rect, true)
  }
  route(ctx)
  if (props.goal) {
    const x = X(props.goal[0]),
      y = Y(props.goal[1])
    mark(x, y)
    dot(ctx, x, y, 10, cyan)
    dot(ctx, x, y, 8, '#101820')
    dot(ctx, x, y, 4, cyan)
  }
  const x = X(robot.x),
    y = Y(robot.y)
  mark(x, y, 0, 0, 40)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate((-robot.yaw * Math.PI) / 180)
  const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 37)
  cone.addColorStop(0, accent)
  cone.addColorStop(1, 'transparent')
  ctx.globalAlpha = 0.45
  ctx.fillStyle = cone
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.arc(0, 0, 37, -0.6, 0.6)
  ctx.fill()
  ctx.globalAlpha = 0.16
  dot(ctx, 0, 0, 17, accent)
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.moveTo(14, 0)
  ctx.lineTo(-9, -9)
  ctx.lineTo(-5, 0)
  ctx.lineTo(-9, 9)
  ctx.closePath()
  ctx.strokeStyle = '#101820'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fill()
  ctx.restore()
}

watch(
  () => props.pose,
  (target) => {
    cancelAnimationFrame(frame)
    const start = performance.now(),
      from = robot
    const angle = ((((target.yaw - from.yaw) % 360) + 540) % 360) - 180
    function tick(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / 95))
      robot = {
        ...target,
        x: from.x + (target.x - from.x) * t,
        y: from.y + (target.y - from.y) * t,
        yaw: from.yaw + angle * t,
      }
      draw()
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  },
  { deep: true },
)
watch(() => props.world, rebuild, { deep: true })
watch(() => [props.path, props.progress, props.goal], draw, { deep: true })
onMounted(() => {
  robot = { ...props.pose }
  observer = new ResizeObserver(rebuild)
  observer.observe(base.value!)
  rebuild()
})
onBeforeUnmount(() => {
  observer.disconnect()
  cancelAnimationFrame(frame)
})
function select(e: MouseEvent) {
  if (props.disabled || unit <= 0) return
  const box = layer.value!.getBoundingClientRect()
  const x = (e.clientX - box.left - pad) / unit,
    y = (box.bottom - e.clientY - pad) / unit
  if (Math.min(x, y) >= 0 && Math.max(x, y) <= props.world.size)
    emit('select', [Math.round(x * 2) / 2, Math.round(y * 2) / 2])
}
</script>

<template>
  <div class="surface">
    <canvas ref="base" aria-hidden="true" />
    <canvas
      ref="layer"
      :class="{ selectable: !disabled }"
      aria-label="机器狗实时栅格地图"
      @click="select"
    />
  </div>
</template>

<style scoped>
.surface {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
}
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.selectable {
  cursor: crosshair;
  touch-action: manipulation;
}
</style>
