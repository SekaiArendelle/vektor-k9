<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { init, use, type ECharts } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { LineChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  MarkPointComponent,
} from 'echarts/components'
import { metrics, type Metric } from '../utils/validate'
import { useAlarm } from '../pinia'
import type { Sample } from '../types/protocol'
use([
  CanvasRenderer,
  LineChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  MarkLineComponent,
  MarkPointComponent,
])
/** 静态回放和实时共用。越界线固定在实际阈值，异常采样点单独标红。 */
const props = defineProps<{ samples: Sample[]; metric: Metric }>(),
  alarm = useAlarm(),
  box = ref<HTMLDivElement>()
let chart: ECharts, resize: ResizeObserver, timer: number | undefined
function render() {
  timer = undefined
  const key = props.metric,
    data = props.samples,
    unit = metrics[key][1],
    bounds = alarm.rules[key]
  const multi = ['gyro', 'mag', 'acc'].includes(key)
  const names = multi ? ['X', 'Y', 'Z'] : [metrics[key][0]]
  chart.setOption(
    {
      animation: false,
      color: ['#baf758', '#5abaff', '#fcad57'],
      textStyle: { fontFamily: 'Consolas, Microsoft YaHei' },
      legend: {
        top: 0,
        right: 8,
        textStyle: { color: '#b6bec9' },
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 16,
      },
      grid: { left: 15, right: 24, top: 39, bottom: 9, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#21252a',
        textStyle: { color: '#eef1f5' },
        borderColor: '#434950',
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: data.map((s) => new Date(s.ts).toTimeString().slice(0, 8)),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#929ca8', hideOverlap: true, margin: 12 },
      },
      yAxis: {
        type: 'value',
        scale: true,
        min: (v: { min: number }) => Math.min(v.min, bounds[0]),
        max: (v: { max: number }) => Math.max(v.max, bounds[1]),
        name: unit,
        nameTextStyle: { align: 'left', color: '#959da7' },
        axisLabel: { color: '#929ca8' },
        splitNumber: 4,
        splitLine: { lineStyle: { color: '#30343a', type: 'dashed' } },
      },
      series: names.map((name, i) => ({
        name,
        type: 'line',
        symbolSize: 6,
        showSymbol: data.length < 2,
        lineStyle: { width: 2 },
        data: data.map((s) => {
          const n = s[key]
          return Array.isArray(n) ? n[i] : n
        }),
        markLine: i
          ? undefined
          : {
              silent: true,
              symbol: 'none',
              lineStyle: { type: 'dashed', color: '#ff6776', opacity: 0.65 },
              label: { show: true, position: 'insideEndBottom', fontSize: 10 },
              data: bounds.map((yAxis) => ({ yAxis })),
            },
        markPoint: {
          symbol: 'circle',
          symbolSize: 9,
          itemStyle: { color: '#ff5058' },
          label: { show: false },
          data: data.flatMap((s, j) =>
            s.bad?.some((b) => b === key || b === key + '.' + name)
              ? [{ coord: [j, Array.isArray(s[key]) ? s[key][i] : s[key]] }]
              : [],
          ),
        },
      })),
    },
    { replaceMerge: ['series'] },
  )
}
onMounted(() => {
  chart = init(box.value!)
  resize = new ResizeObserver(() => chart.resize())
  resize.observe(box.value!)
  render()
})
watch(
  () => [props.samples, props.metric, alarm.rules],
  () => {
    timer ??= window.setTimeout(render, 200)
  },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  resize.disconnect()
  chart.dispose()
})
</script>
<template><div ref="box" style="width: 100%; height: 100%; min-height: 0"></div></template>
