<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { holder, project, state } from '../store'
import type { Issue, Status } from '../types'
import { STATUS_META } from '../utils'
import IssueCard from './IssueCard.vue'

type ColumnId = 'backlog' | Status
interface Column {
  id: ColumnId
  title: string
  hint: string
  tone: string
  issues: Issue[]
}

const ORDER: Status[] = ['todo', 'refinement', 'in-progress', 'review', 'testing', 'done']

// Columns past the queue start folded; each viewer's choice is remembered in this browser.
const FOLD_KEY = 'squadron-ide:folded-columns'
const DEFAULT_FOLDED: ColumnId[] = ['refinement', 'in-progress', 'review', 'testing', 'done']
function loadFolded(): ColumnId[] {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLD_KEY) ?? 'null')
    if (Array.isArray(saved)) return saved
  } catch {
    // Storage can be unavailable or hold bad data: fall back to the defaults.
  }
  return DEFAULT_FOLDED
}
const folded = reactive(new Set<ColumnId>(loadFolded()))
watch(folded, () => {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify([...folded]))
  } catch {
    // Not remembered this time: folding still works.
  }
})
function toggle(id: ColumnId) {
  if (folded.has(id)) folded.delete(id)
  else folded.add(id)
}

// ---------- custom order of the Backlog column ----------
// Local to this browser and repository: it never changes GitHub. Issues missing from the saved
// order (new in the backlog) go last, most recently updated first.
const orderKey = (id: string) => `squadron-ide:backlog-order:${id}`
const orders = reactive<Record<string, number[]>>({})
function savedOrder(id: string): number[] {
  if (!(id in orders)) {
    let saved: unknown = null
    try {
      saved = JSON.parse(localStorage.getItem(orderKey(id)) ?? 'null')
    } catch {
      // Unavailable or bad data: default order.
    }
    orders[id] = Array.isArray(saved) ? saved.filter((n): n is number => typeof n === 'number') : []
  }
  return orders[id]
}
function saveOrder(id: string, numbers: number[]) {
  orders[id] = numbers
  try {
    if (numbers.length) localStorage.setItem(orderKey(id), JSON.stringify(numbers))
    else localStorage.removeItem(orderKey(id))
  } catch {
    // Not remembered after a reload, but the order still applies now.
  }
}
function byCustomOrder(a: Issue, b: Issue) {
  const order = savedOrder(project.value.id)
  const ia = order.indexOf(a.number)
  const ib = order.indexOf(b.number)
  if (ia === -1 && ib === -1) return b.updatedAt - a.updatedAt
  if (ia === -1) return 1
  if (ib === -1) return -1
  return ia - ib
}
const isBacklog = (issue: Issue) => issue.state === 'open' && !issue.status
/** Every backlog issue (ignoring the search) in the custom order. */
const orderedBacklog = computed(() => project.value.issues.filter(isBacklog).sort(byCustomOrder).map((i) => i.number))
const customized = computed(() => savedOrder(project.value.id).length > 0)

/** Moves `moved` before or after `target` and saves the whole backlog order. */
function move(moved: number, target: number, after: boolean) {
  if (moved === target) return
  const list = orderedBacklog.value.filter((n) => n !== moved)
  const index = list.indexOf(target)
  if (index === -1) return
  list.splice(after ? index + 1 : index, 0, moved)
  saveOrder(project.value.id, list)
}
function step(issues: Issue[], number: number, delta: -1 | 1) {
  const index = issues.findIndex((i) => i.number === number)
  const neighbour = issues[index + delta]
  if (neighbour) move(number, neighbour.number, delta === 1)
}

// Drag and drop: a line shows where the dragged card will land.
const dragging = ref<number | null>(null)
const dropTarget = ref<{ number: number; after: boolean } | null>(null)
function onDragStart(event: DragEvent, number: number) {
  dragging.value = number
  event.dataTransfer?.setData('text/plain', String(number))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}
function onDragOver(event: DragEvent, number: number) {
  if (dragging.value === null) return
  event.preventDefault()
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropTarget.value = { number, after: event.clientY > box.top + box.height / 2 }
}
function onDrop() {
  if (dragging.value !== null && dropTarget.value) move(dragging.value, dropTarget.value.number, dropTarget.value.after)
  onDragEnd()
}
function onDragEnd() {
  dragging.value = null
  dropTarget.value = null
}

const matches = (issue: Issue) => {
  const q = state.query.trim().toLowerCase()
  if (!q) return true
  return issue.title.toLowerCase().includes(q) || `#${issue.number}`.includes(q) || String(issue.number) === q
}

const columns = computed<Column[]>(() => {
  const issues = project.value.issues.filter(matches)
  const backlog = issues.filter(isBacklog)
  return [
    { id: 'backlog' as const, title: 'Backlog', hint: 'Open issues with no status', tone: 'neutral', issues: backlog },
    ...ORDER.map((status) => ({
      id: status,
      ...STATUS_META[status],
      issues: issues.filter((i) => i.status === status && (status === 'done' || i.state === 'open')),
    })),
  ].map((column) => ({
    ...column,
    issues: [...column.issues].sort((a, b) =>
      column.id === 'backlog' ? byCustomOrder(a, b) : column.id === 'todo' ? a.number - b.number : b.updatedAt - a.updatedAt,
    ),
  }))
})
</script>

<template>
  <div class="board" aria-label="Issues by status">
    <template v-for="column in columns" :key="column.id">
      <!-- Folded: a narrow strip; click to unfold. -->
      <button
        v-if="folded.has(column.id)"
        type="button"
        class="strip"
        :class="`strip--${column.tone}`"
        :aria-label="`${column.title}: ${column.issues.length} issues. Unfold`"
        :aria-expanded="false"
        :title="`Unfold ${column.title}`"
        @click="toggle(column.id)"
      >
        <span class="strip__count">{{ column.issues.length }}</span>
        <span v-if="holder && column.issues.includes(holder)" class="dot dot--live strip__live" />
        <span class="strip__title">{{ column.title }}</span>
        <svg class="strip__chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z" /></svg>
      </button>

      <section v-else class="column" :class="`column--${column.id}`">
        <button
          type="button"
          class="column__toggle"
          :aria-expanded="true"
          :title="`Fold ${column.title}`"
          @click="toggle(column.id)"
        >
          <span class="column__head">
            <span class="label column__pill" :class="`tone-${column.tone}`" :title="column.id === 'backlog' ? 'No Squadron status' : `GitHub label status:${column.id}`">{{ column.title }}</span>
            <span class="column__count">
              {{ column.issues.length }}
              <svg class="column__chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M9.78 12.78a.75.75 0 0 1-1.06 0L4.47 8.53a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 1.06L6.06 8l3.72 3.72a.75.75 0 0 1 0 1.06Z" /></svg>
            </span>
          </span>
          <span class="column__hint">{{ column.hint }}</span>
        </button>
        <p v-if="column.id === 'backlog' && column.issues.length > 1" class="column__order">
          Drag to reorder (this browser only).
          <button v-if="customized" type="button" @click="saveOrder(project.id, [])">Reset order</button>
        </p>
        <div v-if="column.id === 'backlog'" class="column__cards">
          <div
            v-for="(issue, index) in column.issues"
            :key="issue.number"
            class="sortable"
            :class="{
              'sortable--dragging': dragging === issue.number,
              'sortable--before': dropTarget?.number === issue.number && !dropTarget.after && dragging !== issue.number,
              'sortable--after': dropTarget?.number === issue.number && dropTarget.after && dragging !== issue.number,
            }"
            :draggable="column.issues.length > 1"
            @dragstart="onDragStart($event, issue.number)"
            @dragover="onDragOver($event, issue.number)"
            @drop.prevent="onDrop"
            @dragend="onDragEnd"
          >
            <IssueCard :issue="issue" />
            <div v-if="column.issues.length > 1" class="sortable__moves">
              <button type="button" :disabled="index === 0" :aria-label="`Move #${issue.number} up`" title="Move up" @click="step(column.issues, issue.number, -1)">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M3.22 10.53a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1-1.06 1.06L8 6.81 4.28 10.53a.75.75 0 0 1-1.06 0Z" /></svg>
              </button>
              <button type="button" :disabled="index === column.issues.length - 1" :aria-label="`Move #${issue.number} down`" title="Move down" @click="step(column.issues, issue.number, 1)">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12.78 5.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.22 6.28a.75.75 0 0 1 1.06-1.06L8 8.94l3.72-3.72a.75.75 0 0 1 1.06 0Z" /></svg>
              </button>
            </div>
          </div>
          <p v-if="!column.issues.length" class="column__empty">Nothing here</p>
        </div>
        <div v-else class="column__cards">
          <IssueCard v-for="issue in column.issues" :key="issue.number" :issue="issue" />
          <p v-if="!column.issues.length" class="column__empty">Nothing here</p>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  gap: 0.6rem;
  height: 100%;
  padding: 12px var(--gutter) var(--gutter);
  overflow-x: auto;
  overflow-y: hidden;
}
.column {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 232px;
  max-width: 420px;
  min-height: 0;
  padding: 0.55rem 0.7rem 0.7rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 38%, transparent);
  backdrop-filter: blur(10px);
  animation: unfold 260ms var(--easing);
}
@keyframes unfold { from { opacity: 0; transform: scaleX(0.96); } to { opacity: 1; transform: none; } }

.column__toggle {
  display: grid;
  gap: 0.1rem;
  width: 100%;
  margin-bottom: 0.7rem;
  padding: 0.35rem 0.25rem 0.1rem;
  border: none;
  border-radius: 12px;
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.column__toggle:hover { background: color-mix(in srgb, var(--muted) 6%, transparent); }
.column__toggle:hover .column__chevron { color: var(--strong); }
.column__head { display: flex; align-items: center; justify-content: space-between; }
.column__pill { font-family: var(--sans); font-size: 0.86rem; font-weight: 800; padding: 0.15rem 0.75rem; }
.column__count { display: inline-flex; align-items: center; gap: 0.3rem; font-family: var(--mono); font-size: 0.75rem; color: var(--muted); }
.column__chevron { color: var(--muted); transition: color 200ms var(--easing); }
.column__hint { font-size: 0.75rem; color: var(--muted); margin-top: 0.45rem; }
.column__cards { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 0.6rem; overflow-y: auto; padding: 0.1rem 0.1rem 0.3rem; margin: 0 -0.1rem; flex: 1; }
.column__order { margin: -0.3rem 0.25rem 0.7rem; font-size: 0.72rem; color: var(--muted); line-height: 1.4; }
.column__order button { padding: 0; border: none; background: none; color: var(--amber); font-weight: 700; font-size: inherit; cursor: pointer; text-decoration: underline; }

/* Reorderable cards of the Backlog column */
.sortable { position: relative; cursor: grab; }
.sortable:active { cursor: grabbing; }
.sortable--dragging { opacity: 0.4; }
.sortable--before::before,
.sortable--after::after {
  content: '';
  position: absolute;
  left: 0.4rem;
  right: 0.4rem;
  height: 3px;
  border-radius: 3px;
  background: var(--amber);
  box-shadow: 0 0 10px color-mix(in srgb, var(--amber) 70%, transparent);
  z-index: 2;
}
.sortable--before::before { top: -0.4rem; }
.sortable--after::after { bottom: -0.4rem; }
.sortable__moves {
  position: absolute;
  right: 0.45rem;
  bottom: 0.45rem;
  display: flex;
  gap: 0.2rem;
  opacity: 0;
  transition: opacity 160ms var(--easing);
}
.sortable:hover .sortable__moves,
.sortable:focus-within .sortable__moves { opacity: 1; }
.sortable__moves button {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg) 90%, transparent);
  color: var(--muted);
  cursor: pointer;
}
.sortable__moves button:hover:not(:disabled) { color: var(--amber); border-color: color-mix(in srgb, var(--amber) 50%, transparent); }
.sortable__moves button:disabled { opacity: 0.35; cursor: default; }
@media (hover: none) { .sortable__moves { opacity: 1; } }
.column__empty { margin: 0; padding: 1.4rem 0; text-align: center; font-size: 0.8rem; color: var(--muted); border: 1px dashed var(--line); border-radius: var(--radius); }

/* Folded column */
.strip {
  --tone: var(--muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.7rem;
  flex: none;
  width: 52px;
  padding: 0.9rem 0 0.8rem;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 38%, transparent);
  backdrop-filter: blur(10px);
  color: var(--text);
  cursor: pointer;
  transition: border-color 220ms var(--easing), background 220ms var(--easing);
}
.strip:hover { border-color: var(--tone); background: color-mix(in srgb, var(--slate) 60%, transparent); }
.strip--amber { --tone: var(--amber); }
.strip--coral { --tone: var(--coral); }
.strip--sky { --tone: var(--sky); }
.strip--violet { --tone: var(--violet); }
.strip--pink { --tone: var(--pink); }
.strip--mint { --tone: var(--mint); }
.strip__count {
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 22px;
  padding: 0 0.35rem;
  border-radius: 999px;
  border: 1px solid var(--tone);
  color: var(--tone);
  font-family: var(--mono);
  font-size: 0.72rem;
  font-weight: 700;
}
.strip__live { color: var(--tone); }
.strip__title {
  writing-mode: vertical-rl;
  font-weight: 900;
  font-size: 0.95rem;
  letter-spacing: 0.02em;
  color: var(--strong);
  white-space: nowrap;
}
.strip__chevron { margin-top: auto; color: var(--muted); transition: color 200ms var(--easing); }
.strip:hover .strip__chevron { color: var(--tone); }
</style>
