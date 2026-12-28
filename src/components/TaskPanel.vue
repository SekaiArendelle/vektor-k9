<script setup lang="ts">
import { computed, ref } from 'vue'
import { ListChecks, Pause, Play, Square } from 'lucide-vue-next'
import { useDevice, useMission, useUser } from '../pinia'

const mission = useMission()
const d = useDevice()
const user = useUser()
const task = computed(() => mission.task)
const labels = {
  running: '执行中',
  paused: '已暂停',
  stopped: '已终止',
  success: '已完成',
  failed: '失败',
}
const progress = computed(() => Math.min(100, Math.max(0, Number(task.value?.progress) || 0)))
const pending = ref(false)
const disabled = computed(
  () => pending.value || !mission.active || d.locked || !d.online || !user.canControl,
)
async function act(cmd: 'pause' | 'resume' | 'stop') {
  if (disabled.value) return
  pending.value = true
  try {
    await mission.action(cmd)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="panel task">
    <div class="head">
      <ListChecks class="accent" :size="19" />任务执行
      <span class="badge" :class="task?.status">{{ task ? labels[task.status] : '空闲' }}</span>
    </div>
    <div class="body">
      <div class="between">
        <strong>{{ task?.name || '暂无任务' }}</strong><span class="mono"
          >{{ Math.round(progress) }}%</span
        >
      </div>
      <div class="track" role="progressbar" aria-label="任务进度" :aria-valuenow="progress">
        <div :style="{ width: progress + '%' }" />
      </div>
      <div class="muted note" aria-live="polite">
        {{
          !d.online
            ? '设备离线，等待重新连接'
            : d.locked
              ? '急停锁定中'
              : task?.message || (task ? labels[task.status] : '等待下发路径或模板任务')
        }}
      </div>
      <div v-if="user.canControl" class="row actions">
        <button
          class="btn"
          :disabled="disabled"
          @click="act(task?.status === 'paused' ? 'resume' : 'pause')"
        >
          <Play v-if="task?.status === 'paused'" :size="15" /><Pause v-else :size="15" />{{
            task?.status === 'paused' ? '继续' : '暂停'
          }}
        </button>
        <button class="btn stop" :disabled="disabled" @click="act('stop')">
          <Square :size="14" />终止
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.task {
  min-width: 0;
}
.body {
  padding: 0 20px 18px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.badge {
  margin-left: auto;
  border-radius: 20px;
  background: var(--bg);
  padding: 4px 10px;
  font-size: 12px;
  color: var(--muted);
}
.running,
.success {
  color: var(--accent);
}
.paused {
  color: #ffc460;
}
.failed,
.actions .stop {
  color: var(--red);
}
.track {
  margin: 12px 0 9px;
  border-radius: 6px;
  height: 6px;
  background: var(--line);
  overflow: hidden;
}
.track div {
  height: 100%;
  background: var(--accent);
  transition: width 0.25s;
}
.note {
  font-size: 13px;
}
.actions {
  margin-top: 16px;
}
.actions button {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
