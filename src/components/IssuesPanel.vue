<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { project } from '../store'
import { highlightHtml, renderMarkdown, searchDocs, searchTerms } from '../utils'

/** The repository's issues, to read beside the issue form: titles, and the body of the one clicked. */
const props = defineProps<{ exclude?: number | null }>()

const query = ref('')
const openNumber = ref<number | null>(null)

// A different repository has different issues.
watch(
  () => project.value.id,
  () => {
    query.value = ''
    openNumber.value = null
  },
)

const issues = computed(() =>
  [...(project.value?.issues ?? [])].filter((i) => i.number !== props.exclude).sort((a, b) => b.updatedAt - a.updatedAt),
)
const byKey = computed(() => new Map(issues.value.map((i) => [String(i.number), i])))

const terms = computed(() => searchTerms(query.value))
/** Same search as the docs, over the issue titles and bodies. */
const hits = computed(() =>
  searchDocs(
    issues.value.map((i) => ({ path: String(i.number), content: i.body ?? '' })),
    query.value,
    (d) => byKey.value.get(d.path)?.title ?? '',
  ),
)
const list = computed(() =>
  terms.value.length
    ? hits.value.map((h) => ({ issue: byKey.value.get(h.path)!, snippets: h.snippets }))
    : issues.value.map((issue) => ({ issue, snippets: [] as string[] })),
)

const toggle = (n: number) => (openNumber.value = openNumber.value === n ? null : n)
const bodyHtml = (body: string) =>
  body.trim() ? highlightHtml(renderMarkdown(body), terms.value) : '<p class="muted">No description.</p>'
const titleHtml = (title: string) => highlightHtml(title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), terms.value)
</script>

<template>
  <div class="issues">
    <label class="issues__search">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10.68 11.74a6 6 0 1 1 1.06-1.06l3.04 3.04a.75.75 0 1 1-1.06 1.06ZM11.5 7a4.5 4.5 0 1 0-9 0 4.5 4.5 0 0 0 9 0Z" /></svg>
      <span class="visually-hidden">Search the issues</span>
      <input v-model="query" type="search" placeholder="Search the issues" :disabled="!issues.length" />
    </label>

    <p v-if="!issues.length" class="empty">No issues in <b>{{ project.owner }}/{{ project.name }}</b> yet.</p>
    <p v-else-if="terms.length" class="issues__count">{{ hits.length }} {{ hits.length === 1 ? 'issue' : 'issues' }} match</p>

    <ul v-if="issues.length" class="issues__list">
      <li v-for="{ issue, snippets } in list" :key="issue.number" class="item" :class="{ 'item--on': openNumber === issue.number }">
        <button type="button" class="item__head" :aria-expanded="openNumber === issue.number" @click="toggle(issue.number)">
          <svg class="item__chevron" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z" /></svg>
          <span class="item__title" v-html="titleHtml(issue.title)" />
        </button>
        <template v-if="openNumber !== issue.number">
          <span v-for="(snippet, i) in snippets" :key="i" class="item__snippet" v-html="snippet" />
        </template>
        <div v-else class="item__body markdown" v-html="bodyHtml(issue.body ?? '')" />
      </li>
      <li v-if="terms.length && !hits.length" class="empty">Nothing matches every word of “{{ query }}”.</li>
    </ul>
  </div>
</template>

<style scoped>
.issues {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  min-height: 0;
  height: 100%;
  padding: 0.8rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 50%, transparent);
  backdrop-filter: blur(10px);
  overflow: hidden;
}
.issues__search {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  height: 38px;
  padding: 0 0.85rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--well) 55%, transparent);
  color: var(--muted);
  flex: none;
}
.issues__search:focus-within { border-color: color-mix(in srgb, var(--sky) 55%, transparent); }
.issues__search input { flex: 1; min-width: 0; border: none; background: transparent; font-size: 0.86rem; }
.issues__search input:focus { outline: none; }
.issues__count { margin: 0; font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }

.issues__list { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: grid; align-content: start; gap: 0.4rem; }
.item {
  display: grid;
  gap: 0.3rem;
  padding: 0.25rem 0.4rem 0.4rem;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 70%, transparent);
}
.item:hover { border-color: var(--line-strong); }
.item--on { border-color: color-mix(in srgb, var(--sky) 60%, transparent); }
.item__head {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  padding: 0.4rem 0.35rem 0.1rem;
  border: none;
  background: none;
  color: var(--strong);
  text-align: left;
  cursor: pointer;
}
.item__chevron { flex: none; color: var(--muted); transition: transform 160ms var(--easing); }
.item--on .item__chevron { transform: rotate(90deg); color: var(--sky); }
.item__title { font-weight: 700; font-size: 0.86rem; }
.item__snippet { padding: 0 0.35rem 0 1.6rem; font-size: 0.78rem; color: var(--muted); line-height: 1.45; }
.item__body { padding: 0.5rem 0.6rem 0.4rem 1.6rem; border-top: 1px solid var(--line); font-size: 0.86rem; }
.item :deep(mark) { background: color-mix(in srgb, var(--amber) 25%, transparent); color: var(--amber-soft); border-radius: 3px; padding: 0 1px; }

.empty { margin: 0; padding: 1rem; font-size: 0.84rem; color: var(--muted); }
.empty b { color: var(--text); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
