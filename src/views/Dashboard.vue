<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  Activity,
  Box,
  Scan,
  ChevronDown,
  BatteryCharging,
  MoveHorizontal,
  Route,
  RadioTower,
} from 'lucide-vue-next'
import Camera from '../components/Camera.vue'
import Trend from '../components/Trend.vue'
import Gauges from '../components/Gauges.vue'
import { metrics } from '../utils/validate'
import { useDevice, useTelemetry } from '../pinia'
const d = useDevice(),
  telemetry = useTelemetry(),
  metric = ref<'acc' | 'gyro' | 'mag'>('acc'),
  seconds = ref(30)
const data = computed(() =>
    telemetry.samples.filter((s) => s.ts >= d.sample.ts - seconds.value * 1000),
  ),
  angles = { pitch: '俯仰角', roll: '横滚角', yaw: '偏航角' }
</script>
<template>
  <div class="grid">
    <div class="feed"><Camera /></div>
    <section class="panel state">
      <div class="head">
        <Box />设备状态<span class="mode">{{ d.sample.mode }}</span>
      </div>
      <div class="model grid-bg">
        <img
          src="../assets/k9.svg"
          alt="K9-01"
          :style="{ transform: 'rotate(' + -d.pose.pitch + 'deg)' }"
        /><span class="mono muted">FIG. 01 &nbsp; / &nbsp; K9</span>
      </div>
      <div class="stats">
        <div class="between">
          <div class="row"><BatteryCharging :size="19" />剩余电量</div>
          <b class="mono" :class="d.sample.battery <= 20 ? 'error' : 'accent'"
            >{{ d.sample.battery.toFixed(1) }}%</b
          >
        </div>
        <div class="battery">
          <div
            :style="{
              width: d.sample.battery + '%',
              background: d.sample.battery <= 20 ? 'var(--red)' : 'var(--accent)',
            }"
          ></div>
        </div>
        <div class="between speed">
          <span class="row"
            ><MoveHorizontal :size="16" />速度
            <b class="mono">{{ d.pose.v.toFixed(2) }} m/s</b></span
          ><span class="row"
            ><Route :size="15" />里程 <b class="mono">{{ d.sample.odom.toFixed(1) }} m</b></span
          >
        </div>
        <div class="angles">
          <div v-for="(label, k) in angles" :key="k">
            <div>
              {{ label }} <small>{{ k.toUpperCase() }}</small>
            </div>
            <strong class="mono">{{ d.pose[k].toFixed(1) }}°</strong>
          </div>
        </div>
      </div>
    </section>
    <section class="panel graph">
      <div class="head">
        <Activity />惯性测量
        <div class="tabs">
          <button
            v-for="k in ['acc', 'gyro', 'mag'] as const"
            :key="k"
            :class="{ selected: k === metric }"
            @click="metric = k"
          >
            {{ metrics[k][0] }}
          </button>
        </div>
        <label
          ><select v-model.number="seconds" aria-label="实时窗口">
            <option v-for="s in [15, 30, 60, 300]" :key="s" :value="s">
              近 {{ s }} 秒
            </option></select
          ><ChevronDown :size="14"
        /></label>
      </div>
      <div class="plot">
        <Trend :metric="metric" :samples="data" />
        <div v-if="!d.online" class="offline">等待设备重新连接…</div>
      </div>
    </section>
    <section class="panel env">
      <div class="head">
        <Scan />环境感知<RadioTower class="muted" style="margin-left: auto" :size="16" /><small
          class="muted mono"
          >1 Hz</small
        >
      </div>
      <Gauges />
    </section>
  </div>
</template>
<style scoped lang="scss">
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.53fr) minmax(0, 1fr);
  gap: 18px;
  grid-template-rows: clamp(415px, 49vh, 560px) minmax(285px, 1fr);
}
.feed {
  min-width: 0;
}
.state {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.mode {
  margin-left: auto;
  font-size: 13px;
  color: var(--accent);
  background: #bafa5213;
  border: 1px solid #bafa5226;
  padding: 3px 12px;
  border-radius: 6px;
}
.model {
  position: relative;
  flex: 1;
  min-height: 0;
  border-block: 1px solid #ffffff0a;
  img {
    position: absolute;
    width: 100%;
    height: 100%;
    object-fit: contain;
    transition: transform 0.12s;
  }
  span {
    position: absolute;
    left: 16px;
    bottom: 9px;
    font-size: 10px;
    letter-spacing: 1px;
  }
}
.stats {
  padding: 15px 22px 18px;
  color: #b1b8c0;
  font-size: 13px;
  .row {
    gap: 7px;
  }
  .mono {
    font-size: 16px;
  }
  .speed b {
    font-size: 14px;
    color: var(--text);
    font-weight: 500;
  }
}
.battery {
  height: 7px;
  margin: 7px 0 13px;
  background: #363b41;
  border-radius: 2px;
  overflow: hidden;
  mask: repeating-linear-gradient(to right, black 0 calc(5% - 3px), transparent calc(5% - 3px) 5%);
  div {
    height: 100%;
  }
}
.angles {
  border-top: 1px solid var(--line);
  margin-top: 14px;
  padding-top: 12px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  text-align: center;
  > div + div {
    border-left: 1px solid var(--line);
  }
  small {
    font-size: 10px;
    color: #88919c;
  }
  .mono {
    font-size: 21px;
    display: block;
    margin-top: 4px;
    color: var(--text);
    line-height: 1.25;
  }
}
.graph {
  display: flex;
  flex-direction: column;
  padding-bottom: 12px;
}
.plot {
  position: relative;
  flex: 1;
  min-height: 180px;
  margin: 6px 10px 0;
}
.offline {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: #151719aa;
}
.tabs {
  margin-left: 12px;
}
.head label {
  margin-left: auto;
  position: relative;
  svg {
    position: absolute;
    top: 10px;
    right: 7px;
    pointer-events: none;
  }
}
select {
  appearance: none;
  border: 1px solid #383c43;
  background: #23262b;
  color: #c6cdd6;
  font-size: 13px;
  border-radius: 6px;
  padding: 7px 25px 7px 10px;
}
.head small {
  font-weight: 400;
}
@media (max-width: 1100px) {
  .grid {
    grid-template-columns: 100%;
    grid-template-rows: clamp(310px, 54vw, 520px) 420px 290px auto;
    gap: 14px;
  }
}
@media (max-width: 650px) {
  .grid {
    grid-template-rows: 310px 380px 303px auto;
  }
  .graph .head {
    flex-wrap: wrap;
    height: auto;
    padding-block: 12px;
  }
  .tabs {
    order: 3;
    width: 100%;
    margin: 0;
    button {
      flex: 1;
    }
  }
  .stats {
    padding: 12px;
  }
  .model span {
    display: none;
  }
  .angles small {
    display: none;
  }
  .plot {
    margin: 0;
  }
  .angles .mono {
    font-size: 18px;
  }
}
</style>
