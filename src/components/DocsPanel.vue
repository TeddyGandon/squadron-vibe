<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { docTitle } from '../data/docs'
import { docs, isLoading, project } from '../store'
import { highlightHtml, renderMarkdown, resolveDocPath, searchDocs, searchTerms } from '../utils'

const props = withDefaults(
  defineProps<{
    /** split: list and reader side by side (docs page). stacked: one at a time (beside a form). */
    layout?: 'split' | 'stacked'
    initialPath?: string | null
    initialQuery?: string
    /** Shows a "Reference" button that emits the open doc, to link it from an issue. */
    canReference?: boolean
  }>(),
  { layout: 'split', initialPath: null, initialQuery: '', canReference: false },
)
const emit = defineEmits<{
  reference: [doc: { path: string; title: string }]
  open: [path: string | null]
}>()

const query = ref(props.initialQuery)
const openPath = ref<string | null>(props.initialPath ?? (props.layout === 'split' ? docs.value[0]?.path ?? null : null))
const copied = ref(false)
const reader = ref<HTMLElement>()

// A different repository has different docs.
watch(
  () => project.value.id,
  () => {
    query.value = ''
    openPath.value = props.layout === 'split' ? docs.value[0]?.path ?? null : null
  },
)
watch(openPath, (path) => emit('open', path))
// Docs load from GitHub after the panel opens: show the first page once they arrive.
watch(
  () => docs.value.length,
  () => {
    if (props.layout === 'split' && (!openPath.value || !docs.value.some((d) => d.path === openPath.value))) {
      openPath.value = docs.value[0]?.path ?? null
    }
  },
)

const terms = computed(() => searchTerms(query.value))
const hits = computed(() => searchDocs(docs.value, query.value, docTitle))
const openDoc = computed(() => docs.value.find((d) => d.path === openPath.value) ?? null)
const html = computed(() =>
  openDoc.value ? highlightHtml(renderMarkdown(openDoc.value.content, { doc: true }), terms.value) : '',
)
const matchCount = computed(() => (html.value.match(/<mark>/g) ?? []).length)

/** Docs grouped by folder, README first. */
const tree = computed(() => {
  const groups = new Map<string, typeof docs.value>()
  for (const doc of [...docs.value].sort((a, b) => a.path.localeCompare(b.path))) {
    const folder = doc.path.split('/').slice(0, -1).join('/')
    groups.set(folder, [...(groups.get(folder) ?? []), doc])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, items]) => ({
      folder,
      items: items.sort((a, b) => (a.path.endsWith('README.md') ? -1 : b.path.endsWith('README.md') ? 1 : 0)),
    }))
})

function open(path: string) {
  openPath.value = path
  copied.value = false
  nextTick(() => {
    const first = reader.value?.querySelector('mark')
    if (first) first.scrollIntoView({ block: 'center' })
    else reader.value?.scrollTo({ top: 0 })
  })
}

// Relative links between docs open in the reader.
function onReaderClick(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest<HTMLElement>('[data-doc-link]')
  if (!link || !openDoc.value) return
  event.preventDefault()
  const target = resolveDocPath(openDoc.value.path, link.dataset.docLink!)
  if (docs.value.some((d) => d.path === target)) open(target)
}

async function copyPath() {
  if (!openDoc.value) return
  try {
    await navigator.clipboard.writeText(openDoc.value.path)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // Clipboard can be unavailable (permissions, insecure context): nothing else to do.
  }
}

const showList = computed(() => props.layout === 'split' || !openDoc.value)
const showReader = computed(() => props.layout === 'split' || !!openDoc.value)
</script>

<template>
  <div class="docs" :class="`docs--${layout}`">
    <div v-if="showList" class="docs__side">
      <label class="docs__search">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10.68 11.74a6 6 0 1 1 1.06-1.06l3.04 3.04a.75.75 0 1 1-1.06 1.06ZM11.5 7a4.5 4.5 0 1 0-9 0 4.5 4.5 0 0 0 9 0Z" /></svg>
        <span class="visually-hidden">Search the documentation</span>
        <input v-model="query" type="search" placeholder="Search the docs" :disabled="!docs.length" />
      </label>

      <p v-if="!docs.length && isLoading('docs')" class="empty">Loading the docs…</p>
      <p v-else-if="!docs.length" class="empty">
        No <code>/docs</code> folder in <b>{{ project.owner }}/{{ project.name }}</b>. Add Markdown files under
        <code>docs/</code> to see them here.
      </p>

      <template v-else-if="terms.length">
        <p class="docs__count">{{ hits.length }} {{ hits.length === 1 ? 'page' : 'pages' }} match</p>
        <ul class="results">
          <li v-for="hit in hits" :key="hit.path">
            <button type="button" class="result" :class="{ 'result--on': hit.path === openPath }" @click="open(hit.path)">
              <span class="result__title">{{ hit.title }}</span>
              <span class="result__path">{{ hit.path }}</span>
              <span v-for="(snippet, i) in hit.snippets" :key="i" class="result__snippet" v-html="snippet" />
            </button>
          </li>
          <li v-if="!hits.length" class="empty">Nothing matches every word of “{{ query }}”.</li>
        </ul>
      </template>

      <nav v-else class="tree" aria-label="Documentation pages">
        <div v-for="group in tree" :key="group.folder" class="tree__group">
          <p class="tree__folder">{{ group.folder }}/</p>
          <button
            v-for="doc in group.items"
            :key="doc.path"
            type="button"
            class="tree__item"
            :class="{ 'tree__item--on': doc.path === openPath }"
            @click="open(doc.path)"
          >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 1.75C2 .78 2.78 0 3.75 0h6.59c.47 0 .91.18 1.24.51l2.91 2.91c.33.33.51.77.51 1.24v9.59A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .14.11.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.06V4.25c0 .14.11.25.25.25h2.69Z" /></svg>
            <span>{{ docTitle(doc) }}</span>
          </button>
        </div>
      </nav>
    </div>

    <article v-if="showReader" class="docs__reader">
      <template v-if="openDoc">
        <header class="reader__head">
          <button v-if="layout === 'stacked'" class="icon-button" type="button" aria-label="Back to the list" @click="openPath = null">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M7.78 12.53a.75.75 0 0 1-1.06 0L2.47 8.28a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 1.06L4.81 7h7.44a.75.75 0 0 1 0 1.5H4.81l2.97 2.97a.75.75 0 0 1 0 1.06Z" /></svg>
          </button>
          <p class="reader__path">{{ openDoc.path }}</p>
          <span v-if="terms.length && matchCount" class="label tone-amber">{{ matchCount }} {{ matchCount === 1 ? 'match' : 'matches' }}</span>
          <button class="button button--small button--ghost" type="button" @click="copyPath">{{ copied ? 'Copied' : 'Copy path' }}</button>
          <button
            v-if="canReference"
            class="button button--small button--sky"
            type="button"
            title="Add a link to this page in the field you last edited"
            @click="emit('reference', { path: openDoc.path, title: docTitle(openDoc) })"
          >
            Reference
          </button>
        </header>
        <div ref="reader" class="reader__body markdown markdown--doc" @click="onReaderClick" v-html="html" />
      </template>
      <p v-else-if="docs.length" class="empty">Pick a page.</p>
    </article>
  </div>
</template>

<style scoped>
.docs { display: grid; min-height: 0; height: 100%; }
.docs--split { grid-template-columns: 300px minmax(0, 1fr); gap: 0.8rem; }
.docs--stacked { grid-template-rows: minmax(0, 1fr); }

.docs__side,
.docs__reader {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 50%, transparent);
  backdrop-filter: blur(10px);
  overflow: hidden;
}
.docs__side { padding: 0.8rem; gap: 0.7rem; }

.docs__search {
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
.docs__search:focus-within { border-color: color-mix(in srgb, var(--sky) 55%, transparent); }
.docs__search input { flex: 1; min-width: 0; border: none; background: transparent; font-size: 0.86rem; }
.docs__search input:focus { outline: none; }
.docs__count { margin: 0; font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }

.results, .tree { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: grid; align-content: start; gap: 0.4rem; }
.result {
  display: grid;
  gap: 0.2rem;
  width: 100%;
  padding: 0.65rem 0.75rem;
  text-align: left;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 70%, transparent);
  color: var(--text);
  cursor: pointer;
}
.result:hover { border-color: var(--line-strong); }
.result--on { border-color: color-mix(in srgb, var(--sky) 60%, transparent); }
.result__title { color: var(--strong); font-weight: 700; font-size: 0.88rem; }
.result__path { font-family: var(--mono); font-size: 0.7rem; color: var(--muted); }
.result__snippet { font-size: 0.78rem; color: var(--muted); line-height: 1.45; }
.result__snippet :deep(mark), .reader__body :deep(mark) { background: color-mix(in srgb, var(--amber) 25%, transparent); color: var(--amber-soft); border-radius: 3px; padding: 0 1px; }

.tree__group { display: grid; gap: 0.1rem; }
.tree__folder { margin: 0.4rem 0 0.2rem; font-family: var(--mono); font-size: 0.68rem; letter-spacing: 0.12em; color: var(--muted); }
.tree__item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.6rem;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font-size: 0.86rem;
  text-align: left;
  cursor: pointer;
}
.tree__item svg { color: var(--muted); flex: none; }
.tree__item:hover { background: color-mix(in srgb, var(--muted) 8%, transparent); }
.tree__item--on { background: color-mix(in srgb, var(--sky) 12%, transparent); color: var(--strong); }
.tree__item--on svg { color: var(--sky); }

.reader__head { display: flex; align-items: center; gap: 0.5rem; padding: 0.7rem 0.9rem; border-bottom: 1px solid var(--line); flex: none; }
.reader__path { flex: 1; min-width: 0; margin: 0; font-family: var(--mono); font-size: 0.75rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reader__body { overflow-y: auto; padding: 1.2rem 1.4rem 2rem; }

.empty { margin: 0; padding: 1rem; font-size: 0.84rem; color: var(--muted); }
.empty b { color: var(--text); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

@media (max-width: 860px) {
  .docs--split { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
  .docs--split .docs__side { max-height: 40vh; }
}
</style>
