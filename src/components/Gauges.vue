<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { init, use, type ECharts } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { GaugeChart } from 'echarts/charts'
import { useDevice, useAlarm } from '../pinia'
import { metrics } from '../utils/validate'
import { Thermometer, Droplets, Gauge, Waves } from 'lucide-vue-next'
use([CanvasRenderer, GaugeChart])
const device = useDevice(),
  alarm = useAlarm(),
  box = ref<HTMLElement>()
let chart: ECharts, observer: ResizeObserver
const sensors = [
  ['temp', 0, 50, '#ffae61', Thermometer],
  ['humidity', 0, 100, '#67b7ff', Droplets],
  ['pressure', 900, 1100, '#b59aff', Gauge],
  ['ultrasonic', 0, 20, '#4bdeca', Waves],
] as const
/** 单实例按容器宽度绘制四个弧形表，窄屏双列。 */
function draw() {
  const width = chart.getWidth(),
    cols = getComputedStyle(box.value!.parentElement!).gridTemplateColumns.split(' ').length,
    cell = width / cols,
    h = (chart.getHeight() * cols) / 4,
    r = Math.min(cell * 0.39, h * 0.35)
  chart.setOption({
    animation: false,
    series: sensors.map(([k, min, max, c], i) => {
      const n = device.sample[k],
        [lo, hi] = alarm.rules[k]
      const color = n < lo || n > hi ? '#ff606c' : c
      return {
        type: 'gauge',
        center: [cell * ((i % cols) + 0.5), h * (Math.floor(i / cols) + 0.52)],
        radius: r,
        startAngle: 210,
        endAngle: -30,
        min,
        max,
        splitNumber: 8,
        pointer: { show: false },
        axisLine: { roundCap: true, lineStyle: { width: 7, color: [[1, '#34393f']] } },
        progress: { show: true, roundCap: true, width: 7, itemStyle: { color } },
        axisTick: { show: false },
        splitLine: { distance: 3, length: 4, lineStyle: { width: 1, color: '#778089' } },
        axisLabel: { show: false },
        title: { offsetCenter: [0, '35%'], fontSize: 12, color: '#9ea7b1' },
        detail: {
          offsetCenter: [0, '-7%'],
          color: '#f0f2f4',
          fontFamily: 'Consolas,monospace',
          fontSize: Math.round(r * 0.38),
          formatter: () => (device.sample.ts ? n.toFixed(k === 'ultrasonic' ? 2 : 1) : '--'),
        },
        data: [{ name: metrics[k][1], value: n }],
      }
    }),
  })
}
onMounted(() => {
  chart = init(box.value!)
  observer = new ResizeObserver(() => {
    chart.resize()
    draw()
  })
  observer.observe(box.value!)
  draw()
})
watch(() => device.sample, draw)
onBeforeUnmount(() => {
  observer.disconnect()
  chart.dispose()
})
</script>
<template>
  <div class="gauges">
    <div ref="box" class="canvas"></div>
    <div v-for="[key, , , color, icon] in sensors" :key="key" class="row">
      <component :is="icon" :color="color" :size="16" />{{ metrics[key][0] }}
    </div>
  </div>
</template>
<style scoped>
.gauges {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  position: relative;
  container-type: inline-size;
  height: calc(100% - 56px);
  min-height: 170px;
}
.canvas {
  position: absolute;
  inset: 0;
}
.row {
  justify-content: center;
  align-self: end;
  margin-bottom: 8%;
  font-size: 13px;
  color: #cbd1d7;
  gap: 6px;
}
@media (min-width: 1101px) and (max-width: 1510px), (max-width: 650px) {
  .gauges {
    grid-template-columns: 1fr 1fr;
    min-height: 310px;
  }
  .row {
    margin-bottom: 10px;
  }
}
</style>
