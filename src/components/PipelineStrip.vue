<script setup lang="ts">
import { computed } from 'vue'
import { holder, monthBudget, project, queue, state } from '../store'
import { STATUS_META, needsYou } from '../utils'

const open = computed(() => project.value.issues.filter((i) => i.state === 'open').length)
const doneThisWeek = computed(
  () => project.value.issues.filter((i) => i.status === 'done' && Date.now() - i.updatedAt < 7 * 86_400_000).length,
)
const waiting = computed(() => project.value.issues.filter(needsYou).length)
const monthName = () => new Date().toLocaleDateString(undefined, { month: 'long' })
/** Mint under 75%, amber up to the limit, rose at or over it. */
const budgetTone = computed(() => {
  const percent = monthBudget.value?.percent ?? 0
  return percent >= 100 ? 'over' : percent >= 75 ? 'near' : 'ok'
})
</script>

<template>
  <section class="strip" aria-label="Search and pipeline">
    <label class="search">
      <span class="visually-hidden">Search issues</span>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10.68 11.74a6 6 0 1 1 1.06-1.06l3.04 3.04a.75.75 0 1 1-1.06 1.06ZM11.5 7a4.5 4.5 0 1 0-9 0 4.5 4.5 0 0 0 9 0Z" /></svg>
      <input v-model="state.query" type="search" :placeholder="`Search ${project.name} issues`" />
    </label>

    <div class="strip__block strip__pipeline">
      <p class="kicker">Pipeline</p>
      <button v-if="holder" class="now" type="button" @click="state.selected = holder.number">
        <span class="label" :class="`tone-${STATUS_META[holder.status!].tone}`">
          <span class="dot dot--live" />{{ STATUS_META[holder.status!].title }}
        </span>
        <span class="now__title"><b>#{{ holder.number }}</b> {{ holder.title.replace(/^\[[^\]]+\]:\s*/, '') }}</span>
      </button>
      <span v-else class="idle"><span class="dot" />Idle: the next queued issue starts right away</span>
    </div>

    <div class="strip__block">
      <p v-if="queue.length" class="kicker" style="--accent: var(--amber)">Queue</p>
      <ol v-if="queue.length" class="queue">
        <li v-for="(issue, index) in queue" :key="issue.number">
          <span v-if="index" class="queue__arrow" aria-hidden="true">→</span>
          <button type="button" class="label tone-amber" @click="state.selected = issue.number">#{{ issue.number }}</button>
        </li>
      </ol>
    </div>

    <button
      v-if="monthBudget"
      class="budget"
      :class="`budget--${budgetTone}`"
      type="button"
      :title="`${monthBudget.units.toLocaleString()} of ${monthBudget.limit.toLocaleString()} AI Units this month. Open AI Units`"
      @click="state.view = 'ai-units'"
    >
      <span class="budget__head">
        <span class="kicker">AI Units · {{ monthName() }}</span>
        <b>{{ monthBudget.percent }}%</b>
      </span>
      <span
        class="budget__track"
        role="progressbar"
        aria-label="AI Units used this month"
        aria-valuemin="0"
        :aria-valuemax="monthBudget.limit"
        :aria-valuenow="Math.min(monthBudget.units, monthBudget.limit)"
        :aria-valuetext="`${monthBudget.percent}% of the monthly limit`"
      >
        <span class="budget__fill" :style="{ width: `${Math.min(100, monthBudget.percent)}%` }" />
      </span>
      <span class="budget__text">{{ monthBudget.units.toLocaleString() }} / {{ monthBudget.limit.toLocaleString() }}</span>
    </button>
  </section>
</template>

<style scoped>
.strip {
  display: flex;
  align-items: center;
  gap: 1rem 2rem;
  flex-wrap: wrap;
  margin: 12px var(--gutter) 0;
  padding: 0.7rem 1.2rem;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 40%, transparent);
}
.strip__block { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
.strip__pipeline { flex: 1; }
.search {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  flex: 0 1 340px;
  min-width: 200px;
  height: 38px;
  padding: 0 0.85rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--well) 45%, transparent);
  color: var(--muted);
}
.search:focus-within { border-color: color-mix(in srgb, var(--sky) 55%, transparent); }
.search input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font-size: 0.86rem; }
.search input:focus { outline: none; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.now {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  color: var(--text);
}
.now:hover .now__title { color: var(--strong); }
.now__title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 0.88rem; }
.now__title b { color: var(--strong); }
.idle { display: inline-flex; align-items: center; gap: 0.5rem; color: var(--muted); font-size: 0.86rem; }
.idle .dot { color: var(--mint); }
.queue { display: flex; align-items: center; gap: 0.35rem; list-style: none; margin: 0; padding: 0; flex-wrap: wrap; }
.queue li { display: inline-flex; align-items: center; gap: 0.35rem; }
.queue button { cursor: pointer; }
.queue__arrow { color: var(--muted); font-size: 0.75rem; }
.budget {
  --tone: var(--mint);
  display: grid;
  gap: 0.3rem;
  width: 220px;
  margin-left: auto;
  padding: 0;
  border: none;
  background: none;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.budget--near { --tone: var(--amber); }
.budget--over { --tone: var(--rose); }
.budget__head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; }
.budget__head .kicker { --accent: var(--tone); }
.budget__head b { color: var(--strong); font-variant-numeric: tabular-nums; }
.budget__track { display: block; height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--well) 70%, transparent); overflow: hidden; }
.budget__fill { display: block; height: 100%; border-radius: inherit; background: var(--tone); transition: width 300ms var(--easing); }
.budget__text { font-size: 0.72rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.budget:hover .budget__head b { color: var(--tone); }
.small { font-size: 0.82rem; }
.stats { display: flex; gap: 1.4rem; margin: 0; }
.stats div { display: grid; text-align: right; }
.stats dt { font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.stats dd { margin: 0; font-size: 1.15rem; font-weight: 900; color: var(--strong); line-height: 1.2; }
.stats .alert dd { color: var(--rose); }
@media (max-width: 860px) {
  .search { flex-basis: 100%; }
  .strip__pipeline { flex-basis: 100%; }
  .budget { width: 100%; margin-left: 0; }
  .stats { width: 100%; justify-content: space-between; }
  .stats div { text-align: left; }
}
</style>
