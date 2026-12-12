<script setup lang="ts">
/**
 * A small SVG chart (#26): grouped bars and lines over categories (months),
 * drawn at the box's real width so its labels stay readable from 390 px up.
 * Colours are theme tokens (--color-chart-1..3); a hatched series differs by
 * pattern as well as colour, and the legend names each one. The numbers are
 * in a table next to it (HomeCharts), so the picture is decoration for a
 * screen reader: role="img", named by the figure's caption. A series with
 * `lossTone` draws a bar below zero in the danger colour (G3 S8).
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { niceTicks, type ChartSeries } from '../lib/charts';

const props = withDefaults(
  defineProps<{
    idBase: string;
    labelledby: string;
    categories: { short: string; long: string }[];
    series: ChartSeries[];
    /** A tick label. */
    tick: (n: number) => string;
    /** A value as shown in a mark's tooltip. */
    format: (v: string) => string;
    height?: number;
  }>(),
  { height: 200 }
);

const box = shallowRef<HTMLElement | null>(null);
const width = ref(600);
let observer: ResizeObserver | null = null;
onMounted(() => {
  const measure = () => {
    if (box.value) width.value = Math.max(240, box.value.clientWidth);
  };
  measure();
  if (typeof ResizeObserver !== 'undefined' && box.value) {
    observer = new ResizeObserver(measure);
    observer.observe(box.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());

const num = (v: string) => (v === '' ? NaN : Number(v));
const ticks = computed(() =>
  niceTicks(props.series.flatMap((s) => s.values.map(num)))
);
const tickLabels = computed(() => ticks.value.map((v) => props.tick(v)));
const FONT = 12;
const geo = computed(() => {
  const longest = Math.max(...tickLabels.value.map((l) => l.length), 1);
  const left = Math.ceil(longest * FONT * 0.62) + 10;
  const right = 8;
  const top = 8;
  const bottom = FONT + 14;
  const plotW = Math.max(40, width.value - left - right);
  const plotH = props.height - top - bottom;
  const lo = ticks.value[0];
  const hi = ticks.value[ticks.value.length - 1];
  const y = (v: number) => top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const n = Math.max(1, props.categories.length);
  const band = plotW / n;
  // Every category labelled when there is room, else every second or third.
  const longestCat = Math.max(...props.categories.map((c) => c.short.length), 1);
  const every = Math.max(1, Math.ceil((longestCat * FONT * 0.6 + 6) / band));
  return { left, top, plotW, plotH, y, band, every, bottom };
});
const bars = computed(() => props.series.filter((s) => s.kind === 'bar'));
const lines = computed(() => props.series.filter((s) => s.kind === 'line'));

function barRects(s: ChartSeries) {
  const g = geo.value;
  const k = bars.value.indexOf(s);
  const group = g.band * 0.72;
  const w = group / bars.value.length;
  const zero = g.y(0);
  return s.values.map((v, i) => {
    const n = num(v);
    const x = g.left + i * g.band + (g.band - group) / 2 + k * w;
    if (!Number.isFinite(n)) return null;
    const top = Math.min(g.y(n), zero);
    return {
      x: x + 0.5,
      y: top,
      w: Math.max(1, w - 1),
      h: Math.max(n === 0 ? 0 : 1, Math.abs(g.y(n) - zero)),
      loss: n < 0 && s.lossTone === 'danger',
      title: `${props.categories[i]?.long}: ${s.label} ${props.format(v)}`,
    };
  });
}
function linePoints(s: ChartSeries) {
  const g = geo.value;
  return s.values
    .map((v, i) => {
      const n = num(v);
      return Number.isFinite(n)
        ? {
            x: g.left + i * g.band + g.band / 2,
            y: g.y(n),
            title: `${props.categories[i]?.long}: ${s.label} ${props.format(v)}`,
          }
        : null;
    })
    .filter((p): p is { x: number; y: number; title: string } => p !== null);
}
const hatchId = (tone: number) => `${props.idBase}-hatch-${tone}`;
</script>

<template>
  <div ref="box" class="chart-box">
    <svg
      :width="width"
      :height="height"
      :viewBox="`0 0 ${width} ${height}`"
      role="img"
      :aria-labelledby="labelledby"
      class="chart-svg"
      data-test="chart-svg"
    >
      <defs>
        <pattern
          v-for="tone in [1, 2, 3]"
          :id="hatchId(tone)"
          :key="tone"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="6"
            :class="`chart-stroke-${tone}`"
            stroke-width="3"
          />
        </pattern>
      </defs>
      <!-- Grid and ticks; the zero line stronger. -->
      <g>
        <template v-for="(v, i) in ticks" :key="v">
          <line
            :x1="geo.left"
            :x2="geo.left + geo.plotW"
            :y1="geo.y(v)"
            :y2="geo.y(v)"
            :class="v === 0 ? 'chart-zero' : 'chart-grid'"
          />
          <text
            :x="geo.left - 6"
            :y="geo.y(v)"
            text-anchor="end"
            dominant-baseline="middle"
            class="chart-tick"
          >
            {{ tickLabels[i] }}
          </text>
        </template>
        <template v-for="(c, i) in categories" :key="i">
          <text
            v-if="i % geo.every === 0"
            :x="geo.left + i * geo.band + geo.band / 2"
            :y="geo.top + geo.plotH + 16"
            text-anchor="middle"
            class="chart-tick"
          >
            {{ c.short }}
          </text>
        </template>
      </g>
      <g v-for="s in bars" :key="s.key" :data-series="s.key">
        <template v-for="(r, i) in barRects(s)" :key="i">
          <rect
            v-if="r"
            :x="r.x"
            :y="r.y"
            :width="r.w"
            :height="r.h"
            :fill="s.hatch ? `url(#${hatchId(s.tone)})` : undefined"
            :class="
              r.loss
                ? ['chart-fill-loss', 'chart-stroke-loss']
                : [
                    s.hatch ? '' : `chart-fill-${s.tone}`,
                    `chart-stroke-${s.tone}`,
                  ]
            "
            :data-loss="r.loss || undefined"
            stroke-width="1.5"
            data-test="chart-bar"
          >
            <title>{{ r.title }}</title>
          </rect>
        </template>
      </g>
      <g v-for="s in lines" :key="s.key" :data-series="s.key">
        <polyline
          :points="
            linePoints(s)
              .map((p) => `${p.x},${p.y}`)
              .join(' ')
          "
          fill="none"
          :class="`chart-stroke-${s.tone}`"
          stroke-width="2.5"
        />
        <circle
          v-for="(p, i) in linePoints(s)"
          :key="i"
          :cx="p.x"
          :cy="p.y"
          r="4"
          :class="`chart-fill-${s.tone} chart-point`"
          data-test="chart-point"
        >
          <title>{{ p.title }}</title>
        </circle>
      </g>
    </svg>
  </div>
</template>

<style>
.chart-box {
  width: 100%;
  overflow: hidden;
}
.chart-svg {
  display: block;
  font-family: inherit;
  /* G3 S8: never wider than its box in the moment before it measures again
     (a window made narrower); it scales down until then. */
  max-width: 100%;
}
.chart-tick {
  fill: var(--color-text-muted);
  font-size: 12px;
}
.chart-grid {
  stroke: var(--color-border-subtle);
  stroke-width: 1;
}
.chart-zero {
  stroke: var(--color-text-muted);
  stroke-width: 1;
}
.chart-point {
  stroke: var(--color-surface);
  stroke-width: 1.5;
}
.chart-fill-1 {
  fill: var(--color-chart-1);
}
.chart-fill-2 {
  fill: var(--color-chart-2);
}
.chart-fill-3 {
  fill: var(--color-chart-3);
}
.chart-stroke-1 {
  stroke: var(--color-chart-1);
}
.chart-stroke-2 {
  stroke: var(--color-chart-2);
}
.chart-stroke-3 {
  stroke: var(--color-chart-3);
}
/* G3 S8 (lossTone): a loss, in the danger colour. */
.chart-fill-loss {
  fill: var(--color-status-danger-fg);
}
.chart-stroke-loss {
  stroke: var(--color-status-danger-fg);
}
</style>
