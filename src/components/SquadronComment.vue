<script setup lang="ts">
import type { TimelineEntry } from '../types'
import { renderMarkdown, timeAgo } from '../utils'

defineProps<{ entry: TimelineEntry; compact?: boolean }>()

/** The label already names the comment: drop Squadron's own `## Squadron …` title line. */
const body = (text: string) => text.replace(/^\s*##\s+Squadron[^\n]*\n?/, '')

const META: Record<string, { title: string; tone: string }> = {
  requirements: { title: 'Requirements check', tone: 'coral' },
  review: { title: 'Automated review', tone: 'violet' },
  'tester-pass': { title: 'Tester passed', tone: 'mint' },
  'tester-fail': { title: 'Tester failed', tone: 'rose' },
  queued: { title: 'Queued', tone: 'amber' },
  failure: { title: 'Run failed', tone: 'rose' },
  squadron: { title: 'Squadron', tone: 'sky' },
  human: { title: 'Comment', tone: 'neutral' },
  event: { title: 'Event', tone: 'neutral' },
}
</script>

<template>
  <article class="comment" :class="[`edge-${META[entry.kind].tone}`, { 'comment--compact': compact }]">
    <header>
      <span class="label" :class="`tone-${META[entry.kind].tone}`">{{ META[entry.kind].title }}</span>
      <span v-if="entry.onPullRequest" class="muted">on #{{ entry.onPullRequest }}</span>
      <span v-if="entry.pending" class="label tone-amber">Pending sync</span>
      <a v-if="entry.url" class="muted when" :href="entry.url" target="_blank" rel="noreferrer">{{ timeAgo(entry.at) }}</a>
      <span v-else class="muted">{{ timeAgo(entry.at) }}</span>
    </header>
    <div class="markdown" v-html="renderMarkdown(body(entry.body))" />
  </article>
</template>

<style scoped>
.comment { padding: 0.75rem 0.9rem; border-radius: 12px; border: 1px solid var(--line); border-left-width: 3px; background: color-mix(in srgb, var(--slate) 70%, transparent); min-width: 0; overflow-wrap: anywhere; }
.comment header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; font-size: 0.78rem; margin-bottom: 0.45rem; }
.comment header b { color: var(--strong); }
.when:hover { color: var(--ice); }
.comment--compact .markdown { font-size: 0.84rem; }
.edge-coral { border-left-color: var(--coral); }
.edge-violet { border-left-color: var(--violet); }
.edge-mint { border-left-color: var(--mint); }
.edge-rose { border-left-color: var(--rose); }
.edge-amber { border-left-color: var(--amber); }
.edge-sky { border-left-color: var(--sky); }
</style>
