<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { isLoading, project, state } from '../store'
import type { Commit } from '../types'
import { MARK_URL } from '../utils'

// Commits on the default branch, newest first. Commits that integrate an issue through Squadron
// are shown as that integration, without a person; other commits show who made them.

type Filter = 'all' | 'squadron' | 'other'
const FILTER_KEY = 'squadron-ide:timeline-filter'
function loadFilter(): Filter {
  try {
    const saved = localStorage.getItem(FILTER_KEY)
    if (saved === 'all' || saved === 'squadron' || saved === 'other') return saved
  } catch {
    // Storage unavailable: use the default.
  }
  return 'all'
}
const filter = ref<Filter>(loadFilter())
watch(filter, (value) => {
  try {
    localStorage.setItem(FILTER_KEY, value)
  } catch {
    // Not remembered this time.
  }
})

const KIND = { feature: 'Feature', technical: 'Technical task', bug: 'Bug', other: 'Issue' } as const

const commits = computed(() => project.value.commits)
const integrations = computed(() => commits.value.filter((c) => c.squadron))
const last30 = computed(() => integrations.value.filter((c) => Date.now() - c.at < 30 * 86_400_000).length)
const visible = computed(() =>
  commits.value.filter((c) => (filter.value === 'all' ? true : filter.value === 'squadron' ? !!c.squadron : !c.squadron)),
)

const dayKey = (at: number) => new Date(at).toDateString()
function dayLabel(at: number) {
  const date = new Date(at)
  const today = new Date()
  const yesterday = new Date(Date.now() - 86_400_000)
  if (date.toDateString() === today.toDateString()) return 'Today'
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  })
}
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

const days = computed(() => {
  const groups: { key: string; label: string; commits: Commit[] }[] = []
  for (const commit of visible.value) {
    const key = dayKey(commit.at)
    const last = groups.at(-1)
    if (last?.key === key) last.commits.push(commit)
    else groups.push({ key, label: dayLabel(commit.at), commits: [commit] })
  }
  return groups
})

const issueOf = (commit: Commit) => project.value.issues.find((i) => i.number === commit.squadron?.issue) ?? null
const issueTitle = (commit: Commit) => (issueOf(commit)?.title ?? commit.title.replace(/\s*\(#\d+\)\s*$/, '')).replace(/^\[[^\]]+\]:\s*/, '')
const issueKind = (commit: Commit) => {
  const template = issueOf(commit)?.template
  return template ? KIND[template] : 'Issue'
}
const initials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')

function openIssue(commit: Commit) {
  if (!commit.squadron) return
  state.view = 'issues'
  state.selected = commit.squadron.issue
}
</script>

<template>
  <section class="timeline-view" aria-label="Timeline">
    <header class="timeline-view__head">
      <div>
        <p class="kicker" style="--accent: var(--violet)">Timeline · {{ project.owner }}/{{ project.name }} · {{ project.defaultBranch }}</p>
        <h1>Timeline</h1>
      </div>
      <dl class="stats">
        <div><dt>Integrated · 30 d</dt><dd>{{ last30 }}</dd></div>
        <div><dt>Squadron commits</dt><dd>{{ integrations.length }}</dd></div>
        <div><dt>Commits shown</dt><dd>{{ commits.length }}</dd></div>
      </dl>
      <nav class="filters" aria-label="Show">
        <button type="button" :aria-pressed="filter === 'all'" @click="filter = 'all'">All</button>
        <button type="button" :aria-pressed="filter === 'squadron'" @click="filter = 'squadron'">Squadron</button>
        <button type="button" :aria-pressed="filter === 'other'" @click="filter = 'other'">Other commits</button>
      </nav>
    </header>

    <div class="timeline-view__body">
      <p v-if="!commits.length && isLoading('timeline')" class="empty">Loading the commits…</p>
      <p v-else-if="!commits.length" class="empty">No commit on <code>{{ project.defaultBranch }}</code> yet.</p>
      <p v-else-if="!visible.length" class="empty">
        {{ filter === 'squadron' ? 'No issue integrated by Squadron in the latest commits.' : 'Every recent commit was made by Squadron.' }}
      </p>

      <ol v-else class="days">
        <li v-for="day in days" :key="day.key" class="day">
          <h2 class="day__label">{{ day.label }}</h2>
          <ol class="commits">
            <li v-for="commit in day.commits" :key="commit.sha" class="commit" :class="{ 'commit--squadron': commit.squadron }">
              <!-- Squadron integration: the issue, no person. -->
              <template v-if="commit.squadron">
                <span class="node node--squadron" aria-hidden="true"><img :src="MARK_URL" alt="" width="16" height="14" /></span>
                <article class="integration" role="button" tabindex="0" :title="`Open issue #${commit.squadron.issue}`" @click="openIssue(commit)" @keydown.enter="openIssue(commit)">
                  <p class="kicker">#{{ commit.squadron.issue }} · {{ issueKind(commit) }} integrated by Squadron</p>
                  <h3>{{ issueTitle(commit) }}</h3>
                  <p class="meta">
                    <span class="label tone-violet">PR #{{ commit.squadron.pullRequest }}</span>
                    <a class="mono" :href="commit.url" target="_blank" rel="noreferrer" @click.stop>{{ commit.sha.slice(0, 7) }}</a>
                    <span>{{ clock(commit.at) }}</span>
                  </p>
                </article>
              </template>

              <!-- Other commit: who made it. -->
              <template v-else>
                <span class="node" aria-hidden="true" />
                <div class="row">
                  <img v-if="commit.author?.avatar" class="avatar" :src="commit.author.avatar" alt="" width="24" height="24" loading="lazy" />
                  <span v-else class="avatar avatar--initials" aria-hidden="true">{{ initials(commit.author?.name ?? '?') }}</span>
                  <div class="row__text">
                    <p class="row__title">{{ commit.title }}</p>
                    <p class="meta">
                      <b>{{ commit.author?.login ?? commit.author?.name }}</b>
                      <a class="mono" :href="commit.url" target="_blank" rel="noreferrer">{{ commit.sha.slice(0, 7) }}</a>
                      <span>{{ clock(commit.at) }}</span>
                    </p>
                  </div>
                </div>
              </template>
            </li>
          </ol>
        </li>
      </ol>
      <p v-if="commits.length >= 300" class="more muted">Showing the latest 300 commits.</p>
    </div>
  </section>
</template>

<style scoped>
.timeline-view { display: flex; flex-direction: column; gap: 0.9rem; height: 100%; padding: 12px var(--gutter) var(--gutter); }
.timeline-view__head { display: flex; align-items: flex-end; gap: 1rem 2rem; flex-wrap: wrap; }
.timeline-view__head h1 { font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 900; letter-spacing: -0.03em; margin-top: 0.3rem; }
.stats { display: flex; gap: 1.6rem; margin: 0 0 0.2rem; flex: 1; }
.stats dt { font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.stats dd { margin: 0; font-size: 1.3rem; font-weight: 900; color: var(--strong); line-height: 1.2; }
.filters { display: inline-flex; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--well) 45%, transparent); }
.filters button { padding: 0.35rem 0.95rem; border: none; border-radius: 999px; background: none; color: var(--muted); font-weight: 700; font-size: 0.84rem; cursor: pointer; }
.filters button:hover { color: var(--strong); }
.filters button[aria-pressed='true'] { background: color-mix(in srgb, var(--violet) 18%, transparent); color: var(--strong); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--violet) 45%, transparent); }

.timeline-view__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1.2rem clamp(1rem, 3vw, 2rem) 2rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 38%, transparent);
  backdrop-filter: blur(10px);
}
.days, .commits { list-style: none; margin: 0; padding: 0; }
.day { display: grid; gap: 0.7rem; }
.day + .day { margin-top: 1.4rem; }
.day__label {
  position: sticky;
  top: -1.2rem;
  z-index: 1;
  margin: 0 0 0 -0.2rem;
  padding: 0.35rem 0.2rem;
  font-family: var(--mono);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted);
  background: linear-gradient(color-mix(in srgb, var(--bg) 95%, transparent), color-mix(in srgb, var(--bg) 80%, transparent));
}
.commits { display: grid; gap: 0.55rem; padding-left: 1.6rem; border-left: 2px solid var(--line); margin-left: 0.7rem; }
.commit { position: relative; }

/* Markers on the line */
.node {
  position: absolute;
  left: calc(-1.6rem - 6px);
  top: 0.65rem;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--slate-2);
  border: 2px solid var(--line-strong);
}
.node--squadron {
  left: calc(-1.6rem - 15px);
  top: 0.9rem;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid color-mix(in srgb, var(--violet) 60%, transparent);
  background: color-mix(in srgb, var(--bg) 95%, transparent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--violet) 45%, transparent);
}

/* Squadron integration card, with the landing page's gradient border on hover */
.integration {
  position: relative;
  display: grid;
  gap: 0.35rem;
  padding: 0.85rem 1rem;
  border-radius: var(--radius);
  border: 1px solid color-mix(in srgb, var(--violet) 35%, transparent);
  background: linear-gradient(120deg, color-mix(in srgb, var(--violet) 10%, transparent), color-mix(in srgb, var(--slate) 75%, transparent) 45%);
  cursor: pointer;
  transition: transform 220ms var(--easing), border-color 220ms var(--easing);
}
.integration:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--violet) 70%, transparent); }
.integration .kicker { --accent: var(--violet); }
.integration h3 { font-size: 1rem; font-weight: 800; }

.row { display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.2rem 0; }
.avatar { width: 24px; height: 24px; border-radius: 50%; flex: none; margin-top: 0.1rem; }
.avatar--initials { display: inline-grid; place-items: center; font-size: 0.6rem; font-weight: 800; color: var(--slate); background: linear-gradient(135deg, var(--ice), var(--sky)); }
.row__text { min-width: 0; }
.row__title { margin: 0; font-size: 0.88rem; color: var(--text); overflow-wrap: anywhere; }

.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.7rem; margin: 0.1rem 0 0; font-size: 0.76rem; color: var(--muted); }
.meta b { color: var(--text); font-weight: 600; }
.meta a { color: var(--muted); }
.meta a:hover { color: var(--ice); }

.empty { margin: 0; padding: 2rem 1rem; text-align: center; color: var(--muted); }
.more { margin: 1.4rem 0 0; text-align: center; font-size: 0.8rem; }

@media (max-width: 860px) {
  .stats { flex-basis: 100%; order: 3; }
}
</style>
