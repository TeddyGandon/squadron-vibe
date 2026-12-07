<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import AddRepoDialog from './components/AddRepoDialog.vue'
import BoardView from './components/BoardView.vue'
import DocsView from './components/DocsView.vue'
import IssueDrawer from './components/IssueDrawer.vue'
import IssueEditor from './components/IssueEditor.vue'
import OnboardingView from './components/OnboardingView.vue'
import PipelineStrip from './components/PipelineStrip.vue'
import OptionsDialog from './components/OptionsDialog.vue'
import TimelineView from './components/TimelineView.vue'
import AiUnitsView from './components/AiUnitsView.vue'
import TokenDialog from './components/TokenDialog.vue'
import TopBar from './components/TopBar.vue'
import Snowfall from './components/Snowfall.vue'
import { DEMO } from './demo'
import { openEditor, pending, project, refreshScreen, removeProject, selectedIssue, state } from './store'
import { BUILD, dismissRelease, formatDateTime, updates, watchReleases } from './updates'
import { timeAgo } from './utils'

const hasProject = computed(() => state.projects.length > 0)
const loading = computed(() => hasProject.value && project.value.sync.state === 'loading')
const loadError = computed(() => (hasProject.value && project.value.sync.state === 'error' ? project.value.sync.error : null))

const editedIssue = computed(() =>
  state.editor?.mode === 'edit' ? project.value.issues.find((i) => i.number === (state.editor as { number: number }).number) ?? null : null,
)
// An edit whose issue is gone (for example after a sync) closes instead of becoming a new issue.
const editorReady = computed(() => state.editor?.mode === 'new' || !!editedIssue.value)
watch(editedIssue, (issue) => {
  if (state.editor?.mode === 'edit' && !issue && !loading.value) state.editor = null
})

const docPath = ref<string | null>(null)

// A newer Squadron Vibe release than this build (checked every 6 hours; not in demo mode).
if (!DEMO) watchReleases()
const release = computed(() => (updates.release && updates.release.tag !== updates.dismissed ? updates.release : null))
const thisBuild = computed(() => (BUILD.tag ? `${BUILD.tag}, built ${formatDateTime(BUILD.time)}` : `built ${formatDateTime(BUILD.time)}`))

// The repository's Squadron files differ from the template: Squadron Update must run.
const outdated = computed(() => (hasProject.value ? project.value.templateStatus?.outdated ?? [] : []))
const outdatedNames = computed(() => {
  const names = outdated.value.map((path) => path.split('/').pop())
  return names.length > 4 ? `${names.slice(0, 4).join(', ')}, and ${names.length - 4} more` : names.join(', ')
})
const outdatedWorkflows = computed(() => outdated.value.some((path) => path.startsWith('.github/workflows/')))

function onKey(event: KeyboardEvent) {
  if (!hasProject.value || state.editor || state.addingRepo || state.editingToken || state.options) return
  const typing = (event.target as HTMLElement).closest('input, textarea, select')
  if (event.key === 'Escape') state.selected = null
  if (event.key === 'n' && !typing) {
    event.preventDefault()
    openEditor()
  }
}

// Deep links: ?project=owner/name&issue=42, &edit=42, &new, &add-repo, &view=docs&doc=docs/x.md&q=words, &view=timeline, &view=ai-units
const params = new URLSearchParams(location.search)
if (state.projects.some((p) => p.id === params.get('project'))) state.projectId = params.get('project')!
if (['docs', 'timeline', 'ai-units'].includes(params.get('view') ?? '')) state.view = params.get('view') as 'docs' | 'timeline' | 'ai-units'
const initialDoc = params.get('doc')
const initialQuery = params.get('q') ?? ''
if (params.get('issue')) state.selected = Number(params.get('issue'))
if (params.has('new') && hasProject.value) openEditor()
if (params.has('add-repo') && hasProject.value) state.addingRepo = true
// Issues load asynchronously: open the requested edit once the first sync is done.
let pendingEdit = Number(params.get('edit')) || null
watch(
  () => (hasProject.value ? project.value.sync.at : null),
  () => {
    if (!pendingEdit) return
    const issue = project.value.issues.find((i) => i.number === pendingEdit)
    pendingEdit = null
    if (issue) openEditor(issue)
  },
)

watchEffect(() => {
  const url = new URL(location.href)
  url.search = ''
  if (DEMO) url.searchParams.set('demo', '')
  if (hasProject.value) {
    url.searchParams.set('project', project.value.id)
    if (state.view === 'timeline' || state.view === 'ai-units') {
      url.searchParams.set('view', state.view)
    } else if (state.view === 'docs') {
      url.searchParams.set('view', 'docs')
      if (docPath.value) url.searchParams.set('doc', docPath.value)
    } else if (state.selected) {
      url.searchParams.set('issue', String(state.selected))
    }
  }
  history.replaceState(null, '', url)
})

function removeBroken() {
  if (window.confirm(`Remove ${project.value.id}? Its token is forgotten from this browser.`)) removeProject(project.value.id)
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="aurora" aria-hidden="true"><span /><span /><span /></div>
  <div class="grid-bg" aria-hidden="true" />
  <Snowfall v-if="state.theme === 'christmas'" />

  <template v-if="!hasProject">
    <p v-if="release" class="banner banner--floating tone-sky" role="status">
      <b>Update available:</b> Squadron Vibe {{ release.tag }} was released {{ formatDateTime(release.publishedAt) }}. This app is
      {{ thisBuild }}.
      <a class="banner__action" :href="release.url" target="_blank" rel="noopener">Download {{ release.tag }}</a>
      <button class="banner__action" type="button" @click="dismissRelease">Dismiss</button>
    </p>
    <OnboardingView />
  </template>

  <template v-else>
    <div class="shell" :inert="!!state.editor">
      <TopBar />

      <p v-if="release" class="banner tone-sky" role="status">
        <b>Update available:</b> Squadron Vibe {{ release.tag }} was released {{ formatDateTime(release.publishedAt) }}. This app is
        {{ thisBuild }}.
        <a class="banner__action" :href="release.url" target="_blank" rel="noopener">Download {{ release.tag }}</a>
        <button class="banner__action" type="button" @click="dismissRelease">Dismiss</button>
      </p>
      <p v-if="outdated.length && !project.setupMissing" class="banner tone-amber" role="status">
        <b>Squadron is out of date in {{ project.id }}:</b>
        {{ outdated.length }} {{ outdated.length === 1 ? 'file differs' : 'files differ' }} from the latest Squadron template
        ({{ outdatedNames }}){{ outdatedWorkflows ? ', workflows included' : '' }}. Run <b>Actions → Squadron Update</b> in the
        repository to get the latest workflows.
        <a class="banner__action" :href="`${project.url}/actions/workflows/update.yml`" target="_blank" rel="noopener">Open Squadron Update</a>
      </p>

      <p v-if="(state.workOffline || state.connectionLost) && project.sync.at" class="banner tone-amber">
        <b>{{ state.workOffline ? 'Working offline.' : 'Connection lost.' }}</b>
        Showing the data synced {{ timeAgo(project.sync.at) }}. New issues, edits, comments, closing, and reopening are
        kept as pending changes{{ pending.length ? ` (${pending.length})` : '' }} and sent at the next sync. Queueing an
        issue needs a connection.
        <button v-if="state.workOffline" class="banner__action" type="button" @click="state.workOffline = false">Go back online</button>
      </p>
      <p v-if="project.setupMissing && !loading" class="banner tone-amber">
        <b>Squadron Setup has not run in {{ project.id }}:</b> Squadron's labels are missing, so issues
        cannot be queued. Run <b>Actions → Squadron Setup</b> in the repository, then refresh.
      </p>
      <p v-if="project.sync.error && project.sync.state === 'ready'" class="banner tone-rose">
        <b>Last refresh failed:</b> {{ project.sync.error }} The board shows the last data loaded.
        <button class="banner__action" type="button" @click="state.editingToken = true">Change token</button>
      </p>

      <main v-if="loading" class="state">
        <span class="spinner" aria-hidden="true" />
        <p>Loading <b>{{ project.id }}</b> from GitHub…</p>
      </main>

      <main v-else-if="loadError" class="state">
        <p class="kicker" style="--accent: var(--rose)">Could not load {{ project.id }}</p>
        <p class="state__error">{{ loadError }}</p>
        <div class="state__actions">
          <button class="button button--sky" type="button" @click="refreshScreen(project)">Retry</button>
          <button class="button" type="button" @click="state.editingToken = true">Change token</button>
          <button class="button button--ghost" type="button" @click="removeBroken">Remove repository</button>
        </div>
      </main>

      <template v-else-if="state.view === 'issues'">
        <PipelineStrip />
        <main class="workspace">
          <div class="workspace__board"><BoardView /></div>
          <IssueDrawer v-if="selectedIssue" :key="state.projectId" :issue="selectedIssue" />
        </main>
      </template>
      <main v-else-if="state.view === 'timeline'" class="workspace">
        <TimelineView class="workspace__board" />
      </main>
      <main v-else-if="state.view === 'ai-units'" class="workspace">
        <AiUnitsView class="workspace__board" />
      </main>
      <main v-else class="workspace">
        <DocsView class="workspace__board" :initial-path="initialDoc" :initial-query="initialQuery" @open="docPath = $event" />
      </main>
    </div>

    <IssueEditor
      v-if="state.editor && editorReady"
      :key="state.editor.mode === 'edit' ? `edit-${state.editor.number}` : 'new'"
      :mode="state.editor.mode"
      :issue="editedIssue"
    />
    <AddRepoDialog v-if="state.addingRepo" />
    <TokenDialog v-if="state.editingToken" :key="project.id" />
  </template>

  <OptionsDialog v-if="state.options" />

  <div v-if="state.notice" class="notice" :class="`tone-${state.notice.tone === 'error' ? 'rose' : 'sky'}`" role="alert">
    <span>{{ state.notice.text }}</span>
    <button class="icon-button" type="button" aria-label="Dismiss" @click="state.notice = null">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" /></svg>
    </button>
  </div>
</template>

<style scoped>
.shell { display: flex; flex-direction: column; height: 100%; }
.workspace { flex: 1; min-height: 0; display: flex; }
.workspace__board { flex: 1; min-width: 0; }
.banner { margin: 12px var(--gutter) 0; padding: 0.6rem 0.95rem; border-radius: var(--radius); border: 1px solid; font-size: 0.85rem; }
.banner b { color: var(--strong); }
.banner--floating { position: relative; z-index: 5; }
.banner__action { margin-left: 0.4rem; padding: 0; border: none; background: none; color: inherit; font-weight: 700; text-decoration: underline; cursor: pointer; }
.state { flex: 1; display: grid; place-content: center; justify-items: center; gap: 0.8rem; padding: 2rem var(--gutter); text-align: center; color: var(--muted); }
.state b { color: var(--strong); }
.state__error { max-width: 38em; margin: 0; color: var(--text); }
.state__actions { display: flex; gap: 0.6rem; }
.spinner { width: 34px; height: 34px; border-radius: 50%; border: 3px solid color-mix(in srgb, var(--sky) 20%, transparent); border-top-color: var(--sky); animation: spin 0.9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.notice {
  position: fixed;
  right: var(--gutter);
  bottom: var(--gutter);
  z-index: 60;
  display: flex;
  align-items: flex-start;
  gap: 0.7rem;
  max-width: min(460px, calc(100% - 2 * var(--gutter)));
  padding: 0.75rem 0.8rem 0.75rem 1rem;
  border-radius: var(--radius);
  border: 1px solid;
  background-color: color-mix(in srgb, var(--bg) 96%, transparent);
  box-shadow: 0 20px 50px -20px rgba(0, 0, 0, 0.8);
  font-size: 0.86rem;
  animation: pop-in 260ms var(--easing);
}
.notice .icon-button { width: 26px; height: 26px; flex: none; }
</style>
