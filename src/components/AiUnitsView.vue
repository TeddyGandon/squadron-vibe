<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AI_STEPS, DEFAULT_MULTIPLIER, STEP_META, STEP_UNITS, TIER_MULTIPLIER, fixRoundsText, stepTotal } from '../aiUnits'
import { monthBudget, project, state } from '../store'
import type { AiStep, AiUnits, Issue } from '../types'
import { STATUS_META, modelText } from '../utils'

// AI Units of the repository: per day (each agent step counts on the day it started) and per issue.

type Range = 7 | 30 | 90
const RANGE_KEY = 'squadron-ide:ai-units-range'
function loadRange(): Range {
  try {
    const saved = Number(localStorage.getItem(RANGE_KEY))
    if (saved === 7 || saved === 30 || saved === 90) return saved
  } catch {
    // Storage unavailable: use the default.
  }
  return 30
}
const range = ref<Range>(loadRange())
watch(range, (value) => {
  try {
    localStorage.setItem(RANGE_KEY, String(value))
  } catch {
    // Not remembered this time.
  }
})
const show = ref<'chart' | 'table'>('chart')
const sort = ref<'recent' | 'highest'>('recent')

const DAY = 86_400_000
const dayKey = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const startOfToday = () => {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
/** First moment counted: midnight, `range - 1` days before today. */
const since = computed(() => startOfToday() - (range.value - 1) * DAY)

type Scored = Issue & { aiUnits: AiUnits }
const scored = computed(() => project.value.issues.filter((i): i is Scored => !!i.aiUnits && i.aiUnits.steps.length > 0))
const lastStep = (issue: Scored) => issue.aiUnits.steps.at(-1)!.at

interface Day {
  key: string
  at: number
  total: number
  byStep: Record<AiStep, number>
}
const days = computed<Day[]>(() => {
  const list: Day[] = Array.from({ length: range.value }, (_, i) => {
    const at = since.value + i * DAY + DAY / 2 // midday: safe across daylight saving changes
    return { key: dayKey(at), at, total: 0, byStep: { refinement: 0, coding: 0, review: 0, testing: 0 } }
  })
  const byKey = new Map(list.map((d) => [d.key, d]))
  for (const issue of scored.value) {
    for (const step of issue.aiUnits.steps) {
      const day = byKey.get(dayKey(step.at))
      if (!day) continue
      const units = stepTotal(issue.aiUnits, step)
      day.byStep[step.step] += units
      day.total += units
    }
  }
  return list
})

// ---------- stats ----------
const inRange = (at: number) => at >= since.value
const totalInRange = computed(() => days.value.reduce((sum, d) => sum + d.total, 0))
const today = computed(() => days.value.at(-1)?.total ?? 0)
const doneInRange = computed(() => scored.value.filter((i) => i.aiUnits.final && inRange(lastStep(i))))
const perDone = computed(() =>
  doneInRange.value.length ? Math.round((doneInRange.value.reduce((sum, i) => sum + i.aiUnits.total, 0) / doneInRange.value.length) * 10) / 10 : null,
)
const fixShare = computed(() => {
  let fixes = 0
  for (const issue of scored.value) for (const s of issue.aiUnits.steps) if (s.fix && inRange(s.at)) fixes += stepTotal(issue.aiUnits, s)
  return totalInRange.value ? Math.round((fixes / totalInRange.value) * 100) : 0
})

// ---------- chart ----------
const chart = ref<HTMLElement>()
const width = ref(800)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (width.value = Math.max(320, entry.contentRect.width)))
  if (chart.value) observer.observe(chart.value)
})
onBeforeUnmount(() => observer?.disconnect())

const HEIGHT = 240
const PAD = { top: 12, right: 8, bottom: 26, left: 36 }
const plotW = computed(() => width.value - PAD.left - PAD.right)
const plotH = HEIGHT - PAD.top - PAD.bottom

/** A clean axis top and its ticks (steps of 1, 2, or 5 × 10ⁿ, at most 5 intervals). */
const axis = computed(() => {
  const max = Math.max(...days.value.map((d) => d.total), 1)
  const raw = max / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!
  const top = Math.ceil(max / step) * step
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) }
})
const y = (value: number) => PAD.top + plotH - (value / axis.value.top) * plotH
const slot = computed(() => plotW.value / range.value)
const barW = computed(() => Math.max(3, Math.min(24, slot.value * 0.62)))

/** Each day's stacked segments, bottom first, with a 2px gap between them and a rounded top. */
const columns = computed(() =>
  days.value.map((day, index) => {
    const x = PAD.left + index * slot.value + (slot.value - barW.value) / 2
    const parts = AI_STEPS.filter((s) => day.byStep[s] > 0)
    let base = 0
    const segments = parts.map((step, i) => {
      const bottom = y(base)
      base += day.byStep[step]
      const top = y(base)
      const isTop = i === parts.length - 1
      const height = Math.max(1, bottom - top - (isTop ? 0 : 2))
      return { step, x, y: isTop ? top : top + 2, height, isTop }
    })
    return { day, index, x, segments }
  }),
)
/** A rectangle with 4px rounded top corners (data end), square at the bottom. */
function topRounded(x: number, top: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h)
  return `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}Z`
}
const labelEvery = computed(() => (range.value === 7 ? 1 : range.value === 30 ? 5 : 15))
const shortDate = (at: number) =>
  range.value === 7
    ? new Date(at).toLocaleDateString(undefined, { weekday: 'short' })
    : new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const longDate = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

const hover = ref<number | null>(null)
const hovered = computed(() => (hover.value === null ? null : columns.value[hover.value]))
const tipLeft = computed(() => {
  if (!hovered.value) return 0
  const center = hovered.value.x + barW.value / 2
  return Math.min(Math.max(center, 90), width.value - 90)
})

// ---------- issues ----------
const issues = computed(() =>
  scored.value
    .filter((i) => i.aiUnits.steps.some((s) => inRange(s.at)))
    .sort((a, b) => (sort.value === 'highest' ? b.aiUnits.total - a.aiUnits.total : lastStep(b) - lastStep(a))),
)
const maxTotal = computed(() => Math.max(...issues.value.map((i) => i.aiUnits.total), 1))
const shortTitle = (issue: Issue) => issue.title.replace(/^\[[^\]]+\]:\s*/, '')
const KIND = { feature: 'Feature', technical: 'Technical', bug: 'Bug', other: 'Issue' } as const
function statusOf(issue: Issue) {
  if (issue.status) return { title: STATUS_META[issue.status].title, tone: STATUS_META[issue.status].tone }
  return issue.state === 'closed' ? { title: 'Closed', tone: 'neutral' } : { title: 'Backlog', tone: 'neutral' }
}
const modelOf = (units: AiUnits) => (units.model && units.tier ? modelText({ id: units.model, cost: units.tier }) : 'Default model')
/** Units per step for an issue's bar, merged by step (fix rounds count as coding). */
function segmentsOf(units: AiUnits) {
  return AI_STEPS.map((step) => ({ step, value: units.steps.filter((s) => s.step === step).reduce((sum, s) => sum + stepTotal(units, s), 0) })).filter(
    (s) => s.value > 0,
  )
}
function openIssue(issue: Issue) {
  state.view = 'issues'
  state.selected = issue.number
}
</script>

<template>
  <section class="ai-view" aria-label="AI Units">
    <header class="ai-view__head">
      <div>
        <p class="kicker" style="--accent: var(--coral)">AI Units · {{ project.owner }}/{{ project.name }}</p>
        <h1>AI Units</h1>
      </div>
      <dl class="stats">
        <div><dt>AI Units · {{ range }} d</dt><dd>{{ totalInRange }}</dd></div>
        <div><dt>Today</dt><dd>{{ today }}</dd></div>
        <div><dt>Per done issue</dt><dd>{{ perDone ?? '–' }}</dd></div>
        <div><dt>Spent on fix rounds</dt><dd>{{ fixShare }}%</dd></div>
        <div
          v-if="monthBudget"
          :title="`${monthBudget.units.toLocaleString()} of ${monthBudget.limit.toLocaleString()} AI Units this month (limit set in the options)`"
        >
          <dt>Monthly limit</dt>
          <dd :class="{ near: monthBudget.percent >= 75 && monthBudget.percent < 100, over: monthBudget.percent >= 100 }">{{ monthBudget.percent }}%</dd>
        </div>
      </dl>
      <nav class="filters" aria-label="Period">
        <button v-for="r in [7, 30, 90] as const" :key="r" type="button" :aria-pressed="range === r" @click="range = r">{{ r }} days</button>
      </nav>
    </header>

    <div class="ai-view__body">
      <p class="formula">
        <b>AI Units</b> = steps × model cost.
        Steps: Refinement {{ STEP_UNITS.refinement }} · Coding {{ STEP_UNITS.coding }} (each fix round too) · Review {{ STEP_UNITS.review }} · Testing {{ STEP_UNITS.testing }}.
        Model cost: low ×{{ TIER_MULTIPLIER.low }} · medium ×{{ TIER_MULTIPLIER.medium }} · high ×{{ TIER_MULTIPLIER.high }} · no model directive ×{{ DEFAULT_MULTIPLIER }}.
        A relative score from the status labels, not a bill.
      </p>

      <section class="panel">
        <div class="panel__head">
          <p class="kicker" style="--accent: var(--sky)">Per day</p>
          <nav class="filters filters--small" aria-label="Show per day as">
            <button type="button" :aria-pressed="show === 'chart'" @click="show = 'chart'">Chart</button>
            <button type="button" :aria-pressed="show === 'table'" @click="show = 'table'">Table</button>
          </nav>
        </div>
        <ul class="legend" aria-label="Steps">
          <li v-for="s in AI_STEPS" :key="s"><span class="swatch" :style="{ background: `var(--ai-${s})` }" />{{ STEP_META[s].title }}</li>
        </ul>

        <div v-show="show === 'chart'" ref="chart" class="chart" @mouseleave="hover = null">
          <svg :width="width" :height="HEIGHT" :viewBox="`0 0 ${width} ${HEIGHT}`" role="img" :aria-label="`AI Units per day over the last ${range} days`">
            <g class="grid">
              <g v-for="t in axis.ticks" :key="t">
                <line :x1="PAD.left" :x2="width - PAD.right" :y1="y(t)" :y2="y(t)" />
                <text :x="PAD.left - 8" :y="y(t)" text-anchor="end" dominant-baseline="middle">{{ t }}</text>
              </g>
            </g>
            <g v-for="c in columns" :key="c.day.key">
              <template v-for="seg in c.segments" :key="seg.step">
                <path v-if="seg.isTop" :d="topRounded(seg.x, seg.y, barW, seg.height)" :fill="`var(--ai-${seg.step})`" :opacity="hover === null || hover === c.index ? 1 : 0.45" />
                <rect v-else :x="seg.x" :y="seg.y" :width="barW" :height="seg.height" :fill="`var(--ai-${seg.step})`" :opacity="hover === null || hover === c.index ? 1 : 0.45" />
              </template>
              <text
                v-if="(range - 1 - c.index) % labelEvery === 0"
                class="axis-label"
                :x="c.x + barW / 2"
                :y="HEIGHT - 8"
                text-anchor="middle"
              >{{ c.index === range - 1 ? 'Today' : shortDate(c.day.at) }}</text>
              <!-- Hit target: the whole day slot, taller and wider than the bar. -->
              <rect
                class="hit"
                :x="PAD.left + c.index * slot"
                :y="PAD.top"
                :width="slot"
                :height="plotH"
                @mouseenter="hover = c.index"
              />
            </g>
          </svg>
          <div v-if="hovered" class="tip" :style="{ left: `${tipLeft}px` }" role="status">
            <p class="tip__date">{{ longDate(hovered.day.at) }}</p>
            <p class="tip__total"><b>{{ hovered.day.total }}</b> AI Units</p>
            <ul v-if="hovered.day.total">
              <li v-for="s in AI_STEPS.filter((s) => hovered!.day.byStep[s])" :key="s">
                <span class="swatch" :style="{ background: `var(--ai-${s})` }" />{{ STEP_META[s].title }}<b>{{ hovered.day.byStep[s] }}</b>
              </li>
            </ul>
          </div>
        </div>

        <div v-if="show === 'table'" class="table-wrap">
          <table>
            <thead>
              <tr><th>Day</th><th v-for="s in AI_STEPS" :key="s" class="num">{{ STEP_META[s].title }}</th><th class="num">AI Units</th></tr>
            </thead>
            <tbody>
              <tr v-for="d in [...days].reverse()" :key="d.key">
                <td>{{ longDate(d.at) }}</td>
                <td v-for="s in AI_STEPS" :key="s" class="num">{{ d.byStep[s] || '' }}</td>
                <td class="num"><b>{{ d.total }}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <p class="kicker" style="--accent: var(--violet)">Per issue · {{ issues.length }}</p>
          <nav class="filters filters--small" aria-label="Sort issues">
            <button type="button" :aria-pressed="sort === 'recent'" @click="sort = 'recent'">Recent</button>
            <button type="button" :aria-pressed="sort === 'highest'" @click="sort = 'highest'">Highest</button>
          </nav>
        </div>
        <p v-if="!issues.length" class="empty">No agent step in the last {{ range }} days.</p>
        <div v-else class="table-wrap">
          <table class="issues">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Status</th>
                <th>Model</th>
                <th class="bar-col">Steps</th>
                <th class="num">Fix rounds</th>
                <th class="num">Base × cost</th>
                <th class="num">AI Units</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="issue in issues" :key="issue.number" tabindex="0" :title="`Open issue #${issue.number}`" @click="openIssue(issue)" @keydown.enter="openIssue(issue)">
                <td class="issue-cell">
                  <span class="kicker" :class="`kind-${issue.template ?? 'other'}`">#{{ issue.number }} · {{ KIND[issue.template ?? 'other'] }}</span>
                  <span class="issue-title">{{ shortTitle(issue) }}</span>
                </td>
                <td><span class="label" :class="`tone-${statusOf(issue).tone}`">{{ statusOf(issue).title }}</span></td>
                <td class="muted small">{{ modelOf(issue.aiUnits) }}</td>
                <td class="bar-col">
                  <div class="mini" :style="{ width: `${(issue.aiUnits.total / maxTotal) * 100}%` }" role="img" :aria-label="segmentsOf(issue.aiUnits).map((s) => `${STEP_META[s.step].title} ${s.value}`).join(', ')">
                    <span
                      v-for="s in segmentsOf(issue.aiUnits)"
                      :key="s.step"
                      :style="{ flexGrow: s.value, background: `var(--ai-${s.step})` }"
                      :title="`${STEP_META[s.step].title}: ${s.value}`"
                    />
                  </div>
                </td>
                <td class="num" :title="issue.aiUnits.fixRounds ? fixRoundsText(issue.aiUnits.fixRounds) : 'No fix round'">{{ issue.aiUnits.fixRounds || '–' }}</td>
                <td class="num muted">{{ issue.aiUnits.base }} × {{ issue.aiUnits.multiplier }}</td>
                <td class="num">
                  <b>{{ issue.aiUnits.total }}</b>
                  <span v-if="!issue.aiUnits.final" class="so-far" title="The issue is not done: its units grow with each agent step">so far</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.ai-view { display: flex; flex-direction: column; gap: 0.9rem; height: 100%; padding: 12px var(--gutter) var(--gutter); }
.ai-view__head { display: flex; align-items: flex-end; gap: 1rem 2rem; flex-wrap: wrap; }
.ai-view__head h1 { font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 900; letter-spacing: -0.03em; margin-top: 0.3rem; }
.stats { display: flex; gap: 1.6rem; margin: 0 0 0.2rem; flex: 1; flex-wrap: wrap; }
.stats dt { font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.stats dd { margin: 0; font-size: 1.3rem; font-weight: 900; color: var(--strong); line-height: 1.2; font-variant-numeric: tabular-nums; }
.stats dd.near { color: var(--amber); }
.stats dd.over { color: var(--rose); }
.filters { display: inline-flex; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--well) 45%, transparent); }
.filters button { padding: 0.35rem 0.95rem; border: none; border-radius: 999px; background: none; color: var(--muted); font-weight: 700; font-size: 0.84rem; cursor: pointer; }
.filters button:hover { color: var(--strong); }
.filters button[aria-pressed='true'] { background: color-mix(in srgb, var(--coral) 16%, transparent); color: var(--strong); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--coral) 45%, transparent); }
.filters--small button { padding: 0.25rem 0.75rem; font-size: 0.76rem; }

.ai-view__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  align-content: start;
  gap: 0.9rem;
  padding: 1rem clamp(0.8rem, 2vw, 1.4rem) 1.6rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 38%, transparent);
  backdrop-filter: blur(10px);
}
.formula { margin: 0; font-size: 0.8rem; color: var(--muted); line-height: 1.55; }
.formula b { color: var(--text); }
.panel { display: grid; gap: 0.7rem; padding: 1rem 1.05rem; border-radius: var(--radius); border: 1px solid var(--line); background: color-mix(in srgb, var(--slate) 60%, transparent); min-width: 0; }
.panel__head { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }

.legend { display: flex; flex-wrap: wrap; gap: 0.4rem 1.1rem; list-style: none; margin: 0; padding: 0; font-size: 0.8rem; color: var(--text); }
.legend li { display: inline-flex; align-items: center; gap: 0.4rem; }
.swatch { display: inline-block; width: 10px; height: 10px; border-radius: 3px; flex: none; }

.chart { position: relative; min-width: 0; }
.chart svg { display: block; }
.grid line { stroke: var(--line); stroke-width: 1; shape-rendering: crispEdges; }
.grid text, .axis-label { fill: var(--muted); font-size: 11px; font-family: var(--mono); }
.hit { fill: transparent; cursor: default; }
.tip {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  min-width: 170px;
  padding: 0.55rem 0.7rem;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  box-shadow: 0 16px 40px -18px rgba(0, 0, 0, 0.8);
  font-size: 0.78rem;
  pointer-events: none;
}
.tip p { margin: 0; }
.tip__date { color: var(--muted); }
.tip__total { margin: 0.1rem 0 0.3rem !important; color: var(--text); }
.tip__total b { font-size: 1rem; color: var(--strong); }
.tip ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; }
.tip li { display: flex; align-items: center; gap: 0.4rem; color: var(--text); }
.tip li b { margin-left: auto; padding-left: 1rem; color: var(--strong); font-variant-numeric: tabular-nums; }

.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
th { text-align: left; font-family: var(--mono); font-size: 0.62rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); padding: 0.4rem 0.6rem; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 0.55rem 0.6rem; border-bottom: 1px solid var(--line); color: var(--text); vertical-align: middle; }
tbody tr:last-child td { border-bottom: none; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
td b { color: var(--strong); }
.small { font-size: 0.78rem; }
.issues tbody tr { cursor: pointer; transition: background 160ms var(--easing); }
.issues tbody tr:hover, .issues tbody tr:focus-visible { background: color-mix(in srgb, var(--sky) 7%, transparent); outline: none; }
.issue-cell { display: grid; gap: 0.15rem; min-width: 16rem; }
.issue-title { font-weight: 700; color: var(--strong); }
.bar-col { width: 22%; min-width: 120px; }
.mini { display: flex; gap: 2px; height: 10px; min-width: 6px; border-radius: 0 4px 4px 0; overflow: hidden; }
.mini span { flex-basis: 0; min-width: 2px; }
.so-far { display: block; font-size: 0.68rem; color: var(--amber); }
.kind-feature { --accent: var(--sky); }
.kind-technical { --accent: var(--violet); }
.kind-bug { --accent: var(--rose); }
.kind-other { --accent: var(--muted); }
.empty { margin: 0; padding: 1.4rem 0.5rem; text-align: center; color: var(--muted); }

@media (max-width: 860px) {
  .stats { flex-basis: 100%; order: 3; }
}
</style>
