<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronUp, Grip, MoveDown, MoveUp } from 'lucide-vue-next'

const props = defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ change: [x: number, y: number, pitch: number] }>()
const x = ref(0)
const y = ref(0)
const pitch = ref(0)
const keys = new Set<string>()
const controls = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE']
let stickId: number | undefined
let tiltId: number | undefined

function update(dx: number, dy: number, tilt: number) {
  const scale = Math.max(1, Math.hypot(dx, dy))
  x.value = dx / scale
  y.value = dy / scale
  pitch.value = tilt
  emit('change', x.value, y.value, tilt)
}

function drag(e: PointerEvent) {
  if (e.pointerId !== stickId || props.disabled) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const dx = (e.clientX - box.left - box.width / 2) / (box.width * 0.36)
  const dy = (box.top + box.height / 2 - e.clientY) / (box.height * 0.36)
  if (Math.hypot(dx, dy) < 0.06) update(0, 0, pitch.value)
  else update(dx, dy, pitch.value)
}

function press(e: PointerEvent, tilt = 0) {
  if (props.disabled || keys.size || e.button !== 0) return
  if ((tilt ? tiltId : stickId) !== undefined) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  if (tilt) {
    tiltId = e.pointerId
    update(x.value, y.value, tilt)
  } else {
    stickId = e.pointerId
    drag(e)
  }
}

function release(e: PointerEvent) {
  if (e.pointerId === stickId) {
    stickId = undefined
    update(0, 0, pitch.value)
  } else if (e.pointerId === tiltId) {
    tiltId = undefined
    update(x.value, y.value, 0)
  }
}

function keyboard(e: KeyboardEvent) {
  if (!controls.includes(e.code) || props.disabled || stickId !== undefined || tiltId !== undefined)
    return
  if (e.type === 'keydown') {
    if (
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      e.isComposing ||
      e.defaultPrevented ||
      (e.target instanceof Element &&
        e.target.closest('input,textarea,select,[contenteditable],[role="dialog"],[role="slider"]'))
    )
      return
    e.preventDefault()
    if (e.repeat) return
    keys.add(e.code)
  } else if (!keys.delete(e.code)) return
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b))
  update(axis('ArrowRight', 'ArrowLeft'), axis('ArrowUp', 'ArrowDown'), axis('KeyQ', 'KeyE'))
}

function reset() {
  keys.clear()
  stickId = tiltId = undefined
  update(0, 0, 0)
}
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) reset()
  },
)
onMounted(() => {
  window.addEventListener('keydown', keyboard)
  window.addEventListener('keyup', keyboard)
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', reset)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', keyboard)
  window.removeEventListener('keyup', keyboard)
  window.removeEventListener('blur', reset)
  document.removeEventListener('visibilitychange', reset)
})
</script>

<template>
  <div
    class="pad"
    :class="{ disabled }"
    @pointerup="release"
    @pointercancel="release"
    @lostpointercapture="release"
    @contextmenu.prevent
  >
    <div
      class="disc"
      role="group"
      aria-label="方向摇杆，拖动或使用方向键"
      :aria-disabled="disabled"
      @pointerdown.prevent="press($event)"
      @pointermove="drag"
    >
      <div
        v-for="i in 4"
        :key="i"
        class="axis"
        :style="{ transform: `rotate(${90 * (i - 1)}deg)` }"
      >
        <ChevronUp :size="21" />
      </div>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <line
          x1="50"
          y1="50"
          :x2="50 + x * 36"
          :y2="50 - y * 36"
          stroke="var(--accent)"
          stroke-width="1.5"
        />
      </svg>
      <div class="knob" :style="{ left: `${50 + x * 36}%`, top: `${50 - y * 36}%` }"><Grip /></div>
    </div>
    <div class="row tilt">
      <button
        v-for="t in [1, -1]"
        :key="t"
        class="btn"
        :class="{ primary: pitch === t }"
        :disabled="disabled"
        @pointerdown.prevent="press($event, t)"
      >
        <component :is="t > 0 ? MoveUp : MoveDown" :size="15" />{{ t > 0 ? '抬头 Q' : '低头 E' }}
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
.pad {
  display: grid;
  justify-items: center;
  gap: 18px;
  user-select: none;
  -webkit-touch-callout: none;
}
.disabled {
  opacity: 0.42;
  pointer-events: none;
}
.disc,
button {
  touch-action: none;
}
.disc {
  position: relative;
  width: min(100%, 236px);
  aspect-ratio: 1;
  cursor: grab;
  border-radius: 50%;
  color: var(--muted);
  border: 1px solid var(--line);
  background:
    radial-gradient(
      circle,
      transparent 43%,
      var(--line) 44%,
      transparent 45%,
      transparent 65%,
      var(--line) 66%,
      var(--bg) 67%
    ),
    linear-gradient(90deg, transparent 49.7%, var(--line) 50%, transparent 50.3%),
    linear-gradient(transparent 49.7%, var(--line) 50%, transparent 50.3%), var(--bg);
  box-shadow: inset 0 4px 20px #0005;
  &:active {
    cursor: grabbing;
    color: var(--accent);
  }
  > * {
    pointer-events: none;
  }
  > svg,
  .axis {
    position: absolute;
    inset: 0;
    text-align: center;
  }
  .axis {
    padding-top: 6%;
  }
}
.knob {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 26%;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--accent);
  color: #233318;
  box-shadow:
    0 4px 18px #0008,
    inset 0 -4px #0002;
}
.tilt button {
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
@media (max-width: 620px) {
  .disc {
    width: 178px;
  }
  .pad {
    gap: 10px;
  }
}
</style>
