<script setup lang="ts">
import { computed } from 'vue'
import { holder, project, queue, state } from '../store'
import { STATUS_META, needsYou } from '../utils'

const open = computed(() => project.value.issues.filter((i) => i.state === 'open').length)
const doneThisWeek = computed(
  () => project.value.issues.filter((i) => i.status === 'done' && Date.now() - i.updatedAt < 7 * 86_400_000).length,
)
const waiting = computed(() => project.value.issues.filter(needsYou).length)
</script>

<template>
  <section class="strip" aria-label="Pipeline">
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
      <p class="kicker" style="--accent: var(--amber)">Queue</p>
      <ol v-if="queue.length" class="queue">
        <li v-for="(issue, index) in queue" :key="issue.number">
          <span v-if="index" class="queue__arrow" aria-hidden="true">→</span>
          <button type="button" class="label tone-amber" @click="state.selected = issue.number">#{{ issue.number }}</button>
        </li>
      </ol>
      <span v-else class="muted small">Empty</span>
    </div>

    <dl class="stats">
      <div><dt>Open</dt><dd>{{ open }}</dd></div>
      <div><dt>Done this week</dt><dd>{{ doneThisWeek }}</dd></div>
      <div :class="{ alert: waiting }" title="Issues waiting for answers or a retry"><dt>Needs you</dt><dd>{{ waiting }}</dd></div>
    </dl>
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
.small { font-size: 0.82rem; }
.stats { display: flex; gap: 1.4rem; margin: 0; }
.stats div { display: grid; text-align: right; }
.stats dt { font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.stats dd { margin: 0; font-size: 1.15rem; font-weight: 900; color: var(--strong); line-height: 1.2; }
.stats .alert dd { color: var(--rose); }
@media (max-width: 860px) {
  .strip__pipeline { flex-basis: 100%; }
  .stats { width: 100%; justify-content: space-between; }
  .stats div { text-align: left; }
}
</style>
