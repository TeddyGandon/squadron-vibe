<script setup lang="ts">
import { computed } from 'vue'
import { isActive, issueRef, project, queue, state } from '../store'
import type { Issue } from '../types'
import { labelText, modelName, needsAnswers, retryLabel, timeAgo } from '../utils'

const props = defineProps<{ issue: Issue }>()

const KIND = { feature: 'Feature', technical: 'Technical', bug: 'Bug', other: 'Issue' } as const
const title = computed(() => props.issue.title.replace(/^\[[^\]]+\]:\s*/, ''))
const model = computed(() => project.value.models.find((m) => m.id === props.issue.model))
const position = computed(() => queue.value.findIndex((i) => i.number === props.issue.number))
const retry = computed(() => retryLabel(props.issue))
const returned = computed(() => needsAnswers(props.issue))
const ordinal = (n: number) => (n === 1 ? 'next' : `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`)
</script>

<template>
  <button
    type="button"
    class="card"
    :class="{
      'card--active': isActive(issue),
      'card--selected': state.selected === issue.number,
      'card--attention': retry || returned,
    }"
    @click="state.selected = issue.number"
  >
    <span class="card__top">
      <span class="kicker" :class="`kind-${issue.template ?? 'other'}`">{{ issueRef(issue) }} · {{ issue.template ? KIND[issue.template] : 'Issue' }}</span>
      <span v-if="position >= 0" class="card__pos">{{ ordinal(position + 1) }} in queue</span>
    </span>
    <span class="card__title">{{ title }}</span>

    <span v-if="issue.skipCheck || issue.fastTrack || model || issue.pr || retry || returned" class="card__chips">
      <span v-if="returned" class="label tone-coral">needs answers</span>
      <span v-else-if="retry" class="label tone-rose" :title="`Re-apply ${retry}`">Retry: {{ labelText(retry) }}</span>
      <span v-if="issue.pr" class="label tone-agent" :title="`Pull request #${issue.pr.number} (${issue.pr.state})`">
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M1.5 3.25a2.25 2.25 0 1 1 3 2.12v5.26a2.25 2.25 0 1 1-1.5 0V5.37a2.25 2.25 0 0 1-1.5-2.12Zm5.72-.53 2.5-2.5a.75.75 0 0 1 1.06 1.06L9.56 2.5h1.19A2.25 2.25 0 0 1 13 4.75v5.88a2.25 2.25 0 1 1-1.5 0V4.75a.75.75 0 0 0-.75-.75H9.56l1.22 1.22a.75.75 0 1 1-1.06 1.06l-2.5-2.5a.75.75 0 0 1 0-1.06Z" /></svg>
        #{{ issue.pr.number }}<template v-if="issue.pr.agent"> · {{ labelText(`agent:${issue.pr.agent}`) }}</template>
      </span>
      <span v-if="issue.fastTrack" class="label tone-directive" title="directive:fast-track">Fast track</span>
      <span v-if="issue.skipCheck" class="label tone-directive" title="directive:skip-requirements-check">Skip requirements check</span>
      <span v-if="model" class="label tone-directive" :title="`directive:use-model-${model.id}-cost-${model.cost}`">
        {{ modelName(model.id) }} · <span class="cost" :class="`cost--${model.cost}`">{{ model.cost }} cost</span>
      </span>
    </span>

    <span class="card__foot">
      <span>{{ timeAgo(issue.updatedAt) }}</span>
      <span v-if="issue.pending" class="label tone-amber" title="Changed offline: sent at the next sync">Pending sync</span>
    </span>
  </button>
</template>

<style scoped>
.card {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.45rem;
  width: 100%;
  padding: 0.85rem 0.95rem;
  text-align: left;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 72%, transparent);
  color: var(--text);
  cursor: pointer;
  transition: transform 220ms var(--easing), border-color 220ms var(--easing), box-shadow 220ms var(--easing);
}
.card:hover { transform: translateY(-2px); border-color: var(--line-strong); }
.card--selected { border-color: color-mix(in srgb, var(--sky) 70%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--sky) 35%, transparent), 0 14px 34px -18px color-mix(in srgb, var(--sky) 80%, transparent); }
.card--attention { border-color: color-mix(in srgb, var(--rose) 45%, transparent); }

/* The issue holding the pipeline gets the landing page's animated gradient border. */
.card--active::before {
  content: '';
  position: absolute;
  inset: -1px;
  padding: 1px;
  border-radius: inherit;
  background: var(--grad);
  background-size: 300% 100%;
  animation: flow 8s linear infinite;
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  pointer-events: none;
}

.card__top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.1rem 0.5rem; }
.kind-feature { --accent: var(--sky); }
.kind-technical { --accent: var(--violet); }
.kind-bug { --accent: var(--rose); }
.kind-other { --accent: var(--muted); }
.card__pos { font-size: 0.72rem; color: var(--amber); font-weight: 600; white-space: nowrap; flex: none; }
.card__title { color: var(--strong); font-weight: 700; font-size: 0.9rem; line-height: 1.35; }
.card__chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
.cost { font-weight: 700; }
.cost--low { color: var(--mint); }
.cost--medium { color: var(--amber); }
.cost--high { color: var(--rose); }
.card__foot { display: flex; align-items: center; gap: 0.45rem; font-size: 0.74rem; color: var(--muted); }
</style>
