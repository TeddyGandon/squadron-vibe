import { computed, reactive, watch } from 'vue'
import { startOfMonth, unitsSince } from './aiUnits'
import { clearCache, deleteCache, loadCache, saveCache } from './cache'
import { DEMO, demoProject } from './demo'
import { buildBody, templateById, templateFromTitle } from './data/templates'
import { GitHubError, createClient, repoPath, type Client } from './github'
import { ARTIFACTS_API, fetchArtifacts, fetchHead, fetchRepo, syncDocs, syncProject, syncTimeline, toIssue, type GhIssue, type SyncOptions } from './sync'
import type { ActiveStatus, Issue, Project, Status, TemplateId } from './types'
import { checkTemplate } from './updates'
import { isSquadronLabel } from './utils'

// App state and every action, performed with the GitHub API using each repository's token.
// Squadron's workflows react to the labels these actions set (a `status:todo` label added with a
// person's token starts the claim), so the board shows what GitHub says after a sync.
//
// Offline mode: synced data is cached (cache.ts) and shown when offline. Changes to issues always
// go through the pending changes ("outbox"): applied on screen at once, sent right away when
// online, and kept (across restarts) while offline or when the connection drops. Queueing and
// other pipeline actions need a connection.

export const ACTIVE: ActiveStatus[] = ['refinement', 'in-progress', 'review', 'testing']

// ---------- persistence: tokens stay in this browser ----------

interface SavedRepo {
  owner: string
  name: string
  token: string
  remember: boolean
}
// Keys keep the app's former name (Squadron IDE) so saved repositories survive the rename.
const STORAGE_KEY = 'squadron-ide:repositories'

function read(storage: () => Storage): SavedRepo[] {
  try {
    const saved = JSON.parse(storage().getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((r) => r && r.owner && r.name && r.token) : []
  } catch {
    return []
  }
}
function write(storage: () => Storage, repos: SavedRepo[]) {
  try {
    if (repos.length) storage().setItem(STORAGE_KEY, JSON.stringify(repos))
    else storage().removeItem(STORAGE_KEY)
  } catch {
    // Storage unavailable (private window, blocked site data): the repository lasts until reload.
  }
}
function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}
function writeFlag(key: string, value: boolean) {
  try {
    if (value) localStorage.setItem(key, 'true')
    else localStorage.removeItem(key)
  } catch {
    // Not remembered after a reload.
  }
}

function newProject(saved: SavedRepo): Project {
  return {
    id: `${saved.owner}/${saved.name}`,
    owner: saved.owner,
    name: saved.name,
    token: saved.token,
    remember: saved.remember,
    defaultBranch: 'main',
    url: `https://github.com/${saved.owner}/${saved.name}`,
    models: [],
    issues: [],
    commits: [],
    docs: [],
    docsSync: { head: null, checkedAt: null },
    commitsSync: { head: null, checkedAt: null },
    setupMissing: false,
    templateStatus: null,
    sync: { state: 'loading', error: null, at: null },
  }
}

// Demo mode (`?demo`): one fake repository, never synced, cached, or stored (see demo.ts).
const restored = DEMO
  ? [demoProject()]
  : [...read(() => localStorage), ...read(() => sessionStorage)]
      .filter((r, i, all) => all.findIndex((o) => `${o.owner}/${o.name}`.toLowerCase() === `${r.owner}/${r.name}`.toLowerCase()) === i)
      .map(newProject)

// ---------- pending changes (outbox) ----------

/** A change to an issue, waiting to be sent to GitHub. `number` is negative for an issue created offline. */
export type PendingChange =
  | { id: number; kind: 'create'; number: number; title: string; body: string; labels: string[] }
  | { id: number; kind: 'update'; number: number; title: string; body: string; add: string[]; remove: string[] }
  | { id: number; kind: 'comment'; number: number; body: string }
  | { id: number; kind: 'state'; number: number; state: 'open' | 'closed' }

const OUTBOX_KEY = 'squadron-ide:pending-changes'
function readOutbox(): Record<string, PendingChange[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

// ---------- theme ----------

export type View = 'issues' | 'docs' | 'timeline' | 'ai-units'

export const THEMES = ['squadron', 'dracula', 'christmas'] as const
export type Theme = (typeof THEMES)[number]
const THEME_KEY = 'squadron-ide:theme'
function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return THEMES.includes(saved as Theme) ? (saved as Theme) : 'squadron'
  } catch {
    return 'squadron'
  }
}

// ---------- monthly AI Units limit ----------

const AI_UNITS_LIMIT_KEY = 'squadron-ide:ai-units-limit'
/** A positive number stored under `key`, or null. */
function readNumber(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}
function writeNumber(key: string, value: number | null) {
  try {
    if (value && value > 0) localStorage.setItem(key, String(value))
    else localStorage.removeItem(key)
  } catch {
    // Not remembered after a reload.
  }
}

// ---------- state ----------

const WORK_OFFLINE_KEY = 'squadron-ide:work-offline'

export const state = reactive({
  theme: loadTheme(),
  /** Chosen in the options: nothing is sent to or loaded from GitHub. */
  workOffline: readFlag(WORK_OFFLINE_KEY),
  /** GitHub could not be reached (no network, or the browser says it is offline). */
  connectionLost: typeof navigator !== 'undefined' && navigator.onLine === false,
  /** Pending changes per repository id, sent in order. */
  outbox: readOutbox(),
  /** The options screen (theme, offline, AI Units limit, reset). */
  options: false,
  /** AI Units allowed per calendar month, set in the options; null: no limit. */
  aiUnitsLimit: readNumber(AI_UNITS_LIMIT_KEY),
  projects: restored,
  projectId: restored[0]?.id ?? '',
  selected: null as number | null,
  query: '',
  view: 'issues' as View,
  /** The full-screen issue form: a new issue, or an edit of an existing one. */
  editor: null as null | { mode: 'new' } | { mode: 'edit'; number: number },
  addingRepo: false,
  /** The dialog that replaces the current repository's token. */
  editingToken: false,
  /** A message for the user, e.g. a failed GitHub call. */
  notice: null as null | { tone: 'error' | 'info'; text: string },
  /** Syncs of the current repository the user is waiting for (shown as "Syncing…"). */
  userSyncs: 0,
  /** Parts being loaded, as `<repository id>:<issues|docs|timeline>`. */
  loading: new Set<string>(),
})

/** Nothing can reach GitHub: by choice, or because the connection is lost. */
export const offline = computed(() => state.workOffline || state.connectionLost)

watch(
  () => state.projects.map((p) => ({ owner: p.owner, name: p.name, token: p.token, remember: p.remember })),
  (repos) => {
    if (DEMO) return
    write(() => localStorage, repos.filter((r) => r.remember))
    write(() => sessionStorage, repos.filter((r) => !r.remember))
  },
  { deep: true },
)
watch(
  () => state.outbox,
  (outbox) => {
    if (DEMO) return
    try {
      const kept = Object.fromEntries(Object.entries(outbox).filter(([, changes]) => changes.length))
      if (Object.keys(kept).length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(kept))
      else localStorage.removeItem(OUTBOX_KEY)
    } catch {
      // Not kept after a reload: the changes are still sent while this tab is open.
    }
  },
  { deep: true },
)
watch(
  () => state.workOffline,
  (value) => {
    writeFlag(WORK_OFFLINE_KEY, value)
    // Back online by choice: send the pending changes and sync (which restarts polling).
    if (!value && project.value) void refreshScreen(project.value)
    else schedulePoll()
  },
)

watch(
  () => state.aiUnitsLimit,
  (value) => writeNumber(AI_UNITS_LIMIT_KEY, value),
)

// The theme applies to the whole page through <html data-theme>, and is remembered per browser.
watch(
  () => state.theme,
  (theme) => {
    if (theme === 'squadron') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    try {
      if (theme === 'squadron') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Not remembered after a reload.
    }
  },
  { immediate: true },
)

/**
 * Resets the product in this browser: forgets every repository and token, the cache, the pending
 * changes, and every preference, then reloads on the onboarding screen. Nothing changes on GitHub.
 */
export async function resetEverything() {
  for (const storage of [() => localStorage, () => sessionStorage]) {
    try {
      const keys = Array.from({ length: storage().length }, (_, i) => storage().key(i)).filter(
        (key): key is string => !!key && key.startsWith('squadron-ide:'),
      )
      for (const key of keys) storage().removeItem(key)
    } catch {
      // Storage unavailable: nothing was stored there.
    }
  }
  await clearCache()
  clients.clear()
  location.replace(location.pathname)
}

/** The current repository. Components that use it are only shown when one exists. */
export const project = computed<Project>(
  () => (state.projects.find((p) => p.id === state.projectId) ?? state.projects[0]) as Project,
)
const issues = computed(() => project.value?.issues ?? [])
export const docs = computed(() => project.value?.docs ?? [])
export const selectedIssue = computed(() => issues.value.find((i) => i.number === state.selected) ?? null)
/** The current repository's pending changes. */
export const pending = computed(() => (project.value ? state.outbox[project.value.id] ?? [] : []))

export const isActive = (issue: Issue) => issue.state === 'open' && ACTIVE.includes(issue.status as ActiveStatus)
export const holder = computed(() => issues.value.find(isActive) ?? null)
export const queue = computed(() =>
  issues.value.filter((i) => i.state === 'open' && i.status === 'todo').sort((a, b) => a.number - b.number),
)

/**
 * The current repository's AI Units this calendar month (from the 1st, local time) against the
 * monthly limit of the options; null when no limit is set.
 */
export const monthBudget = computed(() => {
  const limit = state.aiUnitsLimit
  if (!limit) return null
  const units = unitsSince(issues.value, startOfMonth())
  return { units, limit, percent: Math.round((units / limit) * 100) }
})

/** "#42", or "New" for an issue created offline that GitHub has not numbered yet. */
export const issueRef = (issue: { number: number }) => (issue.number > 0 ? `#${issue.number}` : 'New')

/**
 * An issue can only be edited while it has no Squadron status (the backlog). Once queued, worked
 * on by an agent, or done, its body and directives are frozen: they are what the agents read.
 * Closing is a separate rule: only refused while an agent holds the issue (see isActive).
 */
export const isLocked = (issue: Issue) => issue.status !== null

/** Why an issue cannot be edited, for the overview and the editor; null when it can be. */
export function lockReason(issue: Issue): { title: string; detail: string } | null {
  if (issue.status === 'todo') return { title: 'Locked while queued.', detail: 'Remove it from the queue to edit it.' }
  if (issue.status === 'done') return { title: 'Locked: this issue is done.', detail: 'Done issues cannot be edited.' }
  if (isActive(issue)) {
    return {
      title: 'Locked while an agent works on it.',
      detail: 'It can be edited again only if it leaves the pipeline without being done.',
    }
  }
  if (issue.status) return { title: 'Locked while it has a Squadron status.', detail: 'Remove the status to edit it.' }
  return null
}

const modelLabel = (id: string | null) => {
  const model = project.value?.models.find((m) => m.id === id)
  return model ? `directive:use-model-${model.id}-cost-${model.cost}` : null
}

/** The Squadron labels the issue carries (other labels are not shown in the app). */
export function labelsOf(issue: Issue): string[] {
  const labels = issue.otherLabels.filter(isSquadronLabel)
  if (issue.status) labels.unshift(`status:${issue.status}`)
  if (issue.skipCheck) labels.push('directive:skip-requirements-check')
  if (issue.fastTrack) labels.push('directive:fast-track')
  const model = modelLabel(issue.model)
  if (model) labels.push(model)
  return labels
}

// ---------- GitHub ----------

const clients = new Map<string, Client>()
function client(p: Project): Client {
  let c = clients.get(p.id)
  if (!c) {
    c = createClient(p.token)
    clients.set(p.id, c)
  }
  return c
}

function fail(error: unknown) {
  state.notice = { tone: 'error', text: error instanceof Error ? error.message : String(error) }
}
/** GitHub could not be reached at all (as opposed to an answer refusing the call). */
const isNetworkError = (error: unknown) => error instanceof GitHubError && error.status === 0

function cacheProject(p: Project) {
  if (DEMO) return
  void saveCache({
    id: p.id,
    at: p.sync.at,
    defaultBranch: p.defaultBranch,
    url: p.url,
    setupMissing: p.setupMissing,
    models: p.models,
    issues: p.issues,
    commits: p.commits,
    docs: p.docs,
    docsSync: p.docsSync,
    commitsSync: p.commitsSync,
  })
}

/** Shows the cached data of a repository, if any (on start, before the first sync). */
async function restoreCache(p: Project) {
  if (DEMO) return
  const cached = await loadCache(p.id)
  if (!cached || p.sync.at !== null) return
  Object.assign(p, {
    defaultBranch: cached.defaultBranch,
    url: cached.url,
    setupMissing: cached.setupMissing,
    models: cached.models,
    issues: cached.issues,
    commits: cached.commits,
    docs: cached.docs,
    docsSync: cached.docsSync ?? { head: null, checkedAt: null },
    commitsSync: cached.commitsSync ?? { head: null, checkedAt: null },
  })
  p.sync = { state: 'ready', error: null, at: cached.at }
}

// ---------- sync strategy ----------
//
// 1. Cache first: every screen shows the cached data at once; a spinner only appears when there is
//    nothing to show yet. Syncs run in the background and replace the data when they answer.
// 2. Issues are the live part: polled while the tab is visible, faster while the pipeline works
//    (an agent holds an issue, issues are queued, or changes are waiting to be sent), slower when
//    idle, and backing off while GitHub cannot be reached. Hidden tabs do not poll.
// 3. Docs and commits only change when the default branch moves. They load on their screen (and
//    docs when the issue form opens), after a cheap head check: nothing is downloaded while the
//    head is the same, and unchanged doc pages are never downloaded again.
// 4. One sync per part and repository at a time. A change (save, comment, close, queue...) waits
//    for a sync that started after it, so the screen shows GitHub's answer to it; background
//    requests made during a sync just share it.
// 5. Intent prefetch: pointing at Docs, Timeline or New issue starts their load.
// 6. Only syncs the user asked for (or that send their changes) show "Syncing…"; background ones
//    only animate the dot.

type Part = 'issues' | 'docs' | 'timeline'
/** Background syncs share a running one; user syncs wait for one that starts after them. */
type Reason = 'user' | 'background'

const POLL_ACTIVE_MS = 10_000
const POLL_IDLE_MS = 45_000
const POLL_MAX_MS = 5 * 60_000
/** A part checked this recently is not checked again on entering its screen or on a prefetch. */
const PART_FRESH_MS = 15_000
/** While its screen is open, a part is checked again by the poll at most this often. */
const PART_POLL_MS = 60_000
/** Coming back to the tab syncs at once if the last sync is older than this. */
const STALE_ON_RETURN_MS = 10_000
/** How often the default branch head is checked for the template comparison (see updates.ts). */
const TEMPLATE_HEAD_MS = 5 * 60_000

const inflight = new Map<string, Promise<void>>()
const followUps = new Map<string, Promise<void>>()

/** Runs `run` as the only sync of `part` for `p`; see Reason for requests made meanwhile. */
function single(p: Project, part: Part, reason: Reason, run: () => Promise<void>): Promise<void> {
  const key = `${p.id}:${part}`
  const start = () => {
    state.loading.add(key)
    const running = run().finally(() => {
      inflight.delete(key)
      state.loading.delete(key)
    })
    inflight.set(key, running)
    return running
  }
  const running = inflight.get(key)
  if (!running) return start()
  if (reason === 'background') return running
  let next = followUps.get(key)
  if (!next) {
    next = running.then(() => {
      followUps.delete(key)
      return inflight.get(key) ?? start()
    })
    followUps.set(key, next)
  }
  return next
}

/** Whether a part of the current repository is loading (for "Loading…" on an empty screen). */
export const isLoading = (part: Part) => !!project.value && state.loading.has(`${project.value.id}:${part}`)

/** Consecutive failed issue syncs of the current repository (polling backs off). */
let failures = 0

/**
 * Sends the pending changes and reloads a repository's issues from GitHub, then caches it. Docs
 * and commits are not reloaded here (see `refreshDocs` and `refreshTimeline`). Does nothing when
 * working offline.
 */
export function refresh(p: Project | undefined = project.value, reason: Reason = 'user', options: SyncOptions = {}): Promise<void> {
  if (!p || DEMO) return Promise.resolve()
  if (state.workOffline) {
    if (p.sync.at === null) {
      p.sync = { state: 'error', error: 'Working offline, and nothing is cached for this repository yet. Turn off "Work offline" in the options to load it.', at: null }
    }
    return Promise.resolve()
  }
  const shown = reason === 'user' && p === project.value
  if (shown) state.userSyncs++
  return single(p, 'issues', reason, async () => {
    const first = p.sync.at === null
    try {
      await flush(p)
      await syncProject(client(p), p, options)
      p.sync = { state: 'ready', error: null, at: Date.now() }
      state.connectionLost = false
      if (p === project.value) failures = 0
      keepCreated(p)
      reapplyPending(p)
      cacheProject(p)
      void refreshTemplate(p, reason === 'user')
    } catch (error) {
      if (isNetworkError(error)) state.connectionLost = true
      if (p === project.value) failures++
      const message = isNetworkError(error) && !first ? null : error instanceof Error ? error.message : String(error)
      p.sync = { state: first ? 'error' : 'ready', error: message, at: p.sync.at }
    }
  }).finally(() => {
    if (shown) state.userSyncs--
    // Anything the user started pushes the next poll back.
    if (p === project.value && reason === 'user') schedulePoll()
  })
}

/** When each repository's default branch head was last checked for the template comparison. */
const templateHeadAt = new Map<string, number>()

/**
 * Checks, in the background, whether the repository's Squadron files differ from the template
 * (the "Squadron Update" banner). The head is checked every 5 minutes, or at once when the user
 * syncs; the files are compared again when the head moved, and at most once an hour otherwise.
 */
async function refreshTemplate(p: Project, now: boolean) {
  if (DEMO || offline.value) return
  if (!now && Date.now() - (templateHeadAt.get(p.id) ?? 0) < TEMPLATE_HEAD_MS) return
  templateHeadAt.set(p.id, Date.now())
  try {
    const c = client(p)
    await checkTemplate(c, p, await fetchHead(c, p))
  } catch {
    // Best effort: the board does not depend on it.
  }
}

/**
 * Checks one part (docs or commits) of a repository, downloads it if the default branch moved,
 * and caches it. Skipped when checked less than `maxAge` ago.
 */
function refreshPart(p: Project | undefined, part: 'docs' | 'timeline', reason: Reason, maxAge: number, options: SyncOptions = {}): Promise<void> {
  if (!p || state.workOffline || DEMO) return Promise.resolve()
  const sync = part === 'docs' ? p.docsSync : p.commitsSync
  if (!options.full && sync.head !== null && sync.checkedAt !== null && Date.now() - sync.checkedAt < maxAge) return Promise.resolve()
  return single(p, part, reason, async () => {
    try {
      // A full sync downloads again even when the default branch did not move.
      const changed = part === 'docs' ? await syncDocs(client(p), p, options.full) : await syncTimeline(client(p), p, options.full, options)
      state.connectionLost = false
      if (changed) cacheProject(p)
    } catch (error) {
      if (isNetworkError(error)) state.connectionLost = true
      else if (reason === 'user') fail(error)
    }
  })
}

/**
 * "Sync all" in the options: reloads every repository from GitHub with every page of issues,
 * comments, label events, pull requests, and commits (not only the most recent ones), and
 * computes the AI Units of every issue again, done ones included. Costs many more API calls
 * than a usual sync. Returns the repositories whose issues could not be synced.
 */
export async function syncAll(): Promise<string[]> {
  if (DEMO || offline.value) return []
  const full: SyncOptions = { full: true }
  await Promise.all(
    state.projects.map((p) =>
      Promise.all([refresh(p, 'user', full), refreshPart(p, 'timeline', 'user', 0, full), refreshPart(p, 'docs', 'user', 0, full)]),
    ),
  )
  return state.projects.filter((p) => p.sync.error).map((p) => `${p.owner}/${p.name}: ${p.sync.error}`)
}

/** Docs: on entering the docs screen, and on opening the issue form. */
export const refreshDocs = (p: Project | undefined = project.value, reason: Reason = 'user', maxAge = PART_FRESH_MS) =>
  refreshPart(p, 'docs', reason, maxAge)
/** Commits: on entering the timeline screen. */
export const refreshTimeline = (p: Project | undefined = project.value, reason: Reason = 'user', maxAge = PART_FRESH_MS) =>
  refreshPart(p, 'timeline', reason, maxAge)

/** Starts loading what a screen needs before it is opened (pointer over its button). */
export function prefetch(part: 'docs' | 'timeline') {
  if (offline.value) return
  void refreshPart(project.value, part, 'background', PART_FRESH_MS)
}

/**
 * Reloads what the current screen shows: the issues, plus the docs or the commits on their
 * screen. Asked by the user (sync button, retry), the parts' head is checked again at once.
 */
export async function refreshScreen(p: Project | undefined = project.value, reason: Reason = 'user') {
  const maxAge = reason === 'user' ? 0 : PART_POLL_MS
  await Promise.all([
    refresh(p, reason),
    state.view === 'docs' ? refreshDocs(p, reason, maxAge) : state.view === 'timeline' ? refreshTimeline(p, reason, maxAge) : undefined,
  ])
}

// Polling of the current repository, while the tab is visible. When the connection is lost, this
// is also how the app notices it is back.
let pollTimer: ReturnType<typeof setTimeout> | undefined

function pollDelay(): number {
  if (failures) return Math.min(POLL_MAX_MS, 15_000 * 2 ** (failures - 1))
  const working = !!holder.value || queue.value.length > 0 || pending.value.length > 0
  return working ? POLL_ACTIVE_MS : POLL_IDLE_MS
}

function schedulePoll(delay = pollDelay()) {
  clearTimeout(pollTimer)
  if (document.visibilityState !== 'visible' || state.workOffline || !project.value || DEMO) return
  pollTimer = setTimeout(async () => {
    await refreshScreen(project.value, 'background')
    schedulePoll()
  }, delay)
}

/** Syncs now, unless the last sync is recent: then just waits for the next poll. */
function syncIfStale() {
  const p = project.value
  if (!p || state.workOffline) return
  if (p.sync.at === null || Date.now() - p.sync.at > STALE_ON_RETURN_MS) schedulePoll(0)
  else schedulePoll()
}

/** Runs a pipeline action (labels that start Squadron), then syncs. Needs a connection. */
async function act(p: Project, action: (c: Client, base: string) => Promise<unknown>) {
  if (DEMO) return
  if (offline.value) {
    state.notice = { tone: 'info', text: 'This needs a connection to GitHub: it is not available offline.' }
    return
  }
  try {
    await action(client(p), repoPath(p.owner, p.name))
  } catch (error) {
    if (isNetworkError(error)) state.connectionLost = true
    fail(error)
  }
  await refresh(p)
}

const addLabels = (c: Client, base: string, number: number, labels: string[]) =>
  labels.length ? c.send('POST', `${base}/issues/${number}/labels`, { labels }) : Promise.resolve()
const removeLabel = (c: Client, base: string, number: number, label: string) =>
  c.send('DELETE', `${base}/issues/${number}/labels/${encodeURIComponent(label)}`)

// ---------- sending pending changes ----------

let nextChangeId = Date.now()
const flushing = new Set<string>()
/** GitHub number of each issue creation sent, by change id (read back by `createIssue`). */
const createdNumbers = new Map<number, number>()

function enqueue(p: Project, change: PendingChange) {
  state.outbox[p.id] = [...(state.outbox[p.id] ?? []), change]
}

/** The Squadron status labels an issue has on GitHub right now (to respect the edit lock). */
async function remoteStatus(c: Client, base: string, number: number): Promise<Status | null> {
  const labels = await c.get<{ name: string }[]>(`${base}/issues/${number}/labels?per_page=100`)
  const status = labels.map((l) => l.name).find((n) => n.startsWith('status:'))
  return (status?.slice(7) as Status | undefined) ?? null
}

/**
 * Sends the pending changes of a repository in order. A change GitHub refuses is reported and
 * dropped; a lost connection stops here and keeps the rest for later.
 */
async function flush(p: Project): Promise<void> {
  if (DEMO) return
  if (offline.value && !state.connectionLost) return
  if (flushing.has(p.id) || !(state.outbox[p.id]?.length)) return
  flushing.add(p.id)
  const c = client(p)
  const base = repoPath(p.owner, p.name)
  const numbers = new Map<number, number>() // offline number → GitHub number
  const failed: string[] = []
  try {
    while (state.outbox[p.id]?.length) {
      const change = state.outbox[p.id][0]
      const number = numbers.get(change.number) ?? change.number
      try {
        if (number < 0 && change.kind !== 'create') throw new Error('its new issue could not be created')
        if (change.kind === 'create') {
          const created = await c.send<GhIssue>('POST', `${base}/issues`, { title: change.title, body: change.body, labels: change.labels })
          numbers.set(change.number, created.number)
          createdNumbers.set(change.id, created.number)
          // Shown at once with its GitHub number, and kept until GitHub's issue list has it.
          rememberCreated(p, created, change.number)
          if (state.selected === change.number) state.selected = created.number
        } else if (change.kind === 'update') {
          const status = await remoteStatus(c, base, number)
          if (status) throw new Error(`#${number} is now ${status === 'todo' ? 'queued' : status}, so it can no longer be edited`)
          await c.send('PATCH', `${base}/issues/${number}`, { title: change.title, body: change.body })
          for (const label of change.remove) await removeLabel(c, base, number, label).catch(() => undefined)
          await addLabels(c, base, number, change.add)
        } else if (change.kind === 'comment') {
          await c.send('POST', `${base}/issues/${number}/comments`, { body: change.body })
        } else {
          if (change.state === 'closed') {
            const status = await remoteStatus(c, base, number)
            if (status && ACTIVE.includes(status as ActiveStatus)) throw new Error(`an agent now works on #${number}, so it cannot be closed`)
          }
          await c.send('PATCH', `${base}/issues/${number}`, { state: change.state })
        }
      } catch (error) {
        if (isNetworkError(error)) throw error // keep this change and the next ones for later
        failed.push(`${describeChange(change, number)}: ${error instanceof Error ? error.message : String(error)}`)
      }
      state.outbox[p.id] = state.outbox[p.id].slice(1)
    }
  } finally {
    flushing.delete(p.id)
    // Later changes on an issue created offline use its GitHub number from now on.
    if (numbers.size && state.outbox[p.id]) {
      state.outbox[p.id] = state.outbox[p.id].map((change) => ({ ...change, number: numbers.get(change.number) ?? change.number }))
    }
    if (failed.length) state.notice = { tone: 'error', text: `Some pending changes were not applied. ${failed.join(' · ')}` }
  }
}

function describeChange(change: PendingChange, number: number): string {
  const ref = number > 0 ? `#${number}` : 'a new issue'
  if (change.kind === 'create') return `Creating “${change.title}”`
  if (change.kind === 'update') return `Editing ${ref}`
  if (change.kind === 'comment') return `Commenting on ${ref}`
  return `${change.state === 'closed' ? 'Closing' : 'Reopening'} ${ref}`
}

/** After a sync, shows the changes still pending (for example created offline) on the fresh data. */
function reapplyPending(p: Project) {
  for (const change of state.outbox[p.id] ?? []) applyLocally(p, change)
}

/**
 * Issues created from this app, as GitHub answered their creation. GitHub's issue list can lag a
 * moment behind a creation, so a sync right after it may not include the new issue: it is kept
 * on the board from this answer until the list has it.
 */
const justCreated = new Map<string, Map<number, { issue: GhIssue; at: number }>>()
const CREATED_GRACE_MS = 5 * 60_000

/** Records a created issue and shows it in place of its offline placeholder (`temp`). */
function rememberCreated(p: Project, created: GhIssue, temp: number) {
  const recent = justCreated.get(p.id) ?? new Map()
  recent.set(created.number, { issue: created, at: Date.now() })
  justCreated.set(p.id, recent)
  const shown = toIssue(created, p.models)
  const index = p.issues.findIndex((i) => i.number === temp || i.number === created.number)
  if (index >= 0) p.issues.splice(index, 1, shown)
  else p.issues.unshift(shown)
}

/** After a sync, adds back the created issues GitHub's list does not include yet. */
function keepCreated(p: Project) {
  const recent = justCreated.get(p.id)
  if (!recent) return
  for (const [number, { issue, at }] of recent) {
    if (p.issues.some((i) => i.number === number) || Date.now() - at > CREATED_GRACE_MS) recent.delete(number)
    else p.issues.unshift(toIssue(issue, p.models))
  }
}

/** Shows a pending change on screen, as GitHub will have it once sent. */
function applyLocally(p: Project, change: PendingChange) {
  let issue = p.issues.find((i) => i.number === change.number)
  if (change.kind === 'create') {
    if (issue) return
    issue = {
      number: change.number,
      title: change.title,
      body: change.body,
      template: templateFromTitle(change.title),
      state: 'open',
      status: null,
      skipCheck: change.labels.includes('directive:skip-requirements-check'),
      fastTrack: change.labels.includes('directive:fast-track'),
      model: change.labels.map((l) => l.match(/^directive:use-model-(.+)-cost-/)?.[1]).find(Boolean) ?? null,
      otherLabels: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      url: p.url,
      pr: null,
      timeline: [],
      runs: [],
      pending: true,
    }
    p.issues.unshift(issue)
    return
  }
  if (!issue) return
  issue.pending = true
  issue.updatedAt = Date.now()
  if (change.kind === 'update') {
    issue.title = change.title
    issue.body = change.body
    if (change.add.includes('directive:skip-requirements-check')) issue.skipCheck = true
    if (change.remove.includes('directive:skip-requirements-check')) issue.skipCheck = false
    if (change.add.includes('directive:fast-track')) issue.fastTrack = true
    if (change.remove.includes('directive:fast-track')) issue.fastTrack = false
    const added = change.add.map((l) => l.match(/^directive:use-model-(.+)-cost-/)?.[1]).find(Boolean)
    if (added) issue.model = added
    else if (change.remove.some((l) => l.startsWith('directive:use-model-'))) issue.model = null
  } else if (change.kind === 'comment') {
    if (!issue.timeline.some((e) => e.id === change.id)) {
      issue.timeline.push({ id: change.id, kind: 'human', at: Date.now(), body: change.body, pending: true })
    }
  } else {
    issue.state = change.state
  }
}

/** Records a change: shown at once, then sent now if online (and synced), or kept for later. */
async function change(p: Project, pendingChange: PendingChange): Promise<boolean> {
  applyLocally(p, pendingChange)
  enqueue(p, pendingChange)
  cacheProject(p)
  if (offline.value) return true
  const before = state.notice
  await refresh(p)
  return state.notice === before || state.notice?.tone !== 'error'
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncIfStale()
  else clearTimeout(pollTimer)
})
window.addEventListener('offline', () => (state.connectionLost = true))
window.addEventListener('online', () => {
  state.connectionLost = false
  failures = 0
  syncIfStale()
})
// Start: the cache at once, then a background sync of every repository (the current one first,
// with its screen's part), then polling.
for (const p of state.projects) {
  void restoreCache(p).then(async () => {
    if (p !== project.value) return refresh(p, 'background')
    await refreshScreen(p, 'background')
    schedulePoll()
  })
}
// Docs and commits load when their screen is entered (if the branch moved), not at every sync.
watch(
  () => state.view,
  (view) => {
    if (view === 'docs') void refreshDocs()
    else if (view === 'timeline') void refreshTimeline()
  },
)
// Polling speed follows the pipeline: faster as soon as an agent starts or an issue is queued.
watch(
  () => !!holder.value || queue.value.length > 0 || pending.value.length > 0,
  () => schedulePoll(),
)

// ---------- repositories ----------

/** `owner/name`, as GitHub spells repository names. */
export const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

export function selectProject(id: string) {
  state.projectId = id
  state.selected = null
  const p = state.projects.find((x) => x.id === id)
  failures = 0
  // Its cache is already shown: refresh in the background, then poll this repository.
  if (p) void refreshScreen(p, 'background').then(() => schedulePoll())
}

const NEEDS_CONNECTION = 'This needs a connection to GitHub. Turn off "Work offline" in the options, or check your connection.'

/**
 * Checks that the token can read the repository, then adds it and loads it. Throws a readable
 * error when the token or the repository is wrong, or when offline.
 */
export async function addProject(repo: string, token: string, remember: boolean): Promise<Project> {
  if (state.workOffline) throw new Error(NEEDS_CONNECTION)
  const [owner, name] = repo.trim().split('/')
  const details = await fetchRepo(createClient(token), owner, name)
  const [realOwner, realName] = details.full_name.split('/')
  const added = newProject({ owner: realOwner, name: realName, token, remember })
  state.projects.push(added)
  const p = state.projects.at(-1)!
  state.projectId = p.id
  state.selected = null
  state.view = 'issues'
  await refresh(p)
  return p
}

/**
 * Replaces a repository's token (for example an expired one) after checking it can read the
 * repository. Throws a readable error, and keeps the old token, when the check fails.
 */
export async function updateToken(id: string, token: string, remember: boolean): Promise<void> {
  if (state.workOffline) throw new Error(NEEDS_CONNECTION)
  const p = state.projects.find((x) => x.id === id)
  if (!p) return
  await fetchRepo(createClient(token), p.owner, p.name)
  p.token = token
  p.remember = remember
  clients.delete(id) // the next call builds a client with the new token
  await refreshScreen(p)
}

export function removeProject(id: string) {
  const index = state.projects.findIndex((p) => p.id === id)
  if (index === -1) return
  state.projects.splice(index, 1)
  clients.delete(id)
  delete state.outbox[id]
  void deleteCache(id)
  if (state.projectId === id) {
    state.projectId = state.projects[0]?.id ?? ''
    state.selected = null
  }
}

// ---------- pipeline actions (need a connection) ----------

export function openEditor(issue?: Issue) {
  if (issue && isLocked(issue)) return
  state.editor = issue ? { mode: 'edit', number: issue.number } : { mode: 'new' }
  // The form shows the docs beside it.
  void refreshDocs()
}

/** Adds `status:todo`, which starts Squadron's claim. Not available offline. */
export function addToQueue(issue: Issue) {
  const p = project.value
  if (offline.value || issue.number < 0 || issue.pending) return act(p, async () => undefined)
  issue.status = 'todo'
  return act(p, (c, base) => addLabels(c, base, issue.number, ['status:todo']))
}

export function removeFromQueue(issue: Issue) {
  const p = project.value
  if (offline.value) return act(p, async () => undefined)
  issue.status = null
  return act(p, (c, base) => removeLabel(c, base, issue.number, 'status:todo'))
}

/**
 * Re-applies the label a failure comment names: removed then added again, so GitHub fires a new
 * `labeled` event. `agent:*` labels go on the issue's pull request. Not available offline.
 */
export function reapply(issue: Issue, label: string) {
  const p = project.value
  const target = label.startsWith('agent:') ? issue.pr?.number : issue.number
  if (!target) return Promise.resolve()
  return act(p, async (c, base) => {
    await removeLabel(c, base, target, label).catch(() => undefined) // may already be gone
    await addLabels(c, base, target, [label])
  })
}

// ---------- issue changes (queued when offline) ----------

/** Closing is refused while an agent holds the issue. */
export async function closeIssue(issue: Issue) {
  if (isActive(issue)) return
  await change(project.value, { id: nextChangeId++, kind: 'state', number: issue.number, state: 'closed' })
}

export async function reopenIssue(issue: Issue) {
  await change(project.value, { id: nextChangeId++, kind: 'state', number: issue.number, state: 'open' })
}

export async function addComment(issue: Issue, body: string) {
  await change(project.value, { id: nextChangeId++, kind: 'comment', number: issue.number, body })
}

/** Saves the issue form of an existing issue. Refused while it has a Squadron status. */
export async function updateIssue(
  issue: Issue,
  changes: { title: string; body: string; skipCheck: boolean; fastTrack: boolean; model: string | null },
): Promise<boolean> {
  if (isLocked(issue)) return false
  const p = project.value
  // An issue created offline and not sent yet: edit its pending creation instead.
  const creation = (state.outbox[p.id] ?? []).find((c) => c.kind === 'create' && c.number === issue.number)
  if (creation && creation.kind === 'create') {
    creation.title = changes.title
    creation.body = changes.body
    creation.labels = [
      ...(changes.skipCheck ? ['directive:skip-requirements-check'] : []),
      ...(changes.fastTrack ? ['directive:fast-track'] : []),
      ...(modelLabel(changes.model) ? [modelLabel(changes.model)!] : []),
    ]
    Object.assign(issue, changes)
    cacheProject(p)
    return true
  }
  // Directive labels: only the differences, so unrelated labels are left alone.
  const add: string[] = []
  const remove: string[] = []
  if (changes.skipCheck !== issue.skipCheck) (changes.skipCheck ? add : remove).push('directive:skip-requirements-check')
  if (changes.fastTrack !== issue.fastTrack) (changes.fastTrack ? add : remove).push('directive:fast-track')
  if (changes.model !== issue.model) {
    const oldLabel = modelLabel(issue.model)
    const newLabel = modelLabel(changes.model)
    if (oldLabel) remove.push(oldLabel)
    if (newLabel) add.push(newLabel)
  }
  return change(p, { id: nextChangeId++, kind: 'update', number: issue.number, title: changes.title, body: changes.body, add, remove })
}

/**
 * Creates an issue with the form's body and labels. Returns its number (negative while it waits
 * to be sent offline), or null on failure. Queueing is not available offline.
 */
export async function createIssue(input: {
  template: TemplateId
  title: string
  values: Record<string, string>
  queue: boolean
  skipCheck: boolean
  fastTrack: boolean
  model: string | null
}): Promise<number | null> {
  const p = project.value
  const labels: string[] = []
  if (input.queue && !offline.value) labels.push('status:todo')
  if (input.skipCheck) labels.push('directive:skip-requirements-check')
  if (input.fastTrack) labels.push('directive:fast-track')
  const model = modelLabel(input.model)
  if (model) labels.push(model)
  const temp = Math.min(0, ...p.issues.map((i) => i.number)) - 1
  const body = buildBody(templateById(input.template), input.values)
  const id = nextChangeId++
  const ok = await change(p, { id, kind: 'create', number: temp, title: input.title, body, labels })
  // Once sent, the issue has the number GitHub gave it (even if the sync that followed missed it).
  const sent = createdNumbers.get(id)
  if (sent !== undefined) {
    createdNumbers.delete(id)
    return sent
  }
  if (!ok) return null
  // Still waiting to be sent (offline, connection lost, or another sync is sending it).
  if ((state.outbox[p.id] ?? []).some((c) => c.id === id)) return temp
  return null
}

// ---------- Issue artifacts ----------
// GitHub issue artifacts (public preview since October 2026): documents attached to an issue.
// Images go in an HTML artifact that contains them (base64): no upload, so no CORS problem
// (uploads.github.com refuses browsers) and no external link for the agents to open.

/** The image types accepted, and the size limit (the limit GitHub sets on artifacts is not documented). */
export const ARTIFACT_IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}
export const ARTIFACT_IMAGE_MAX = 10 * 1024 * 1024

const artifactsPath = (p: Project, number: number) => `${repoPath(p.owner, p.name)}/issues/${number}/artifacts`

/** An image picked in the issue form, uploaded as an artifact when the form is saved. */
export interface PendingImage {
  id: number
  file: File
  name: string
  alt: string
  /** Object URL for the thumbnail. */
  preview: string
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The file as a `data:` URL (base64). */
function readAsDataUrl(file: File, contentType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    // The type comes from the extension, as for the accepted list (the browser's may be empty).
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;,]*/, `data:${contentType}`))
    reader.onerror = () => reject(new GitHubError(`Could not read ${file.name}.`, 0))
    reader.readAsDataURL(file)
  })
}

/**
 * The HTML artifact holding an image: one self-contained page, the image inline as base64 (no
 * upload, no external link, so it can be read with the issue's own access). The first line is a
 * marker for the agents: the original file name and type.
 */
export function imageArtifactHtml(name: string, fileName: string, contentType: string, alt: string, dataUrl: string): string {
  const caption = alt.trim()
  return [
    `<!-- squadron-image file="${escapeHtml(fileName)}" type="${contentType}" -->`,
    '<!DOCTYPE html>',
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${escapeHtml(name)}</title>`,
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f8fa;font-family:system-ui,sans-serif}figure{margin:16px;text-align:center}img{max-width:100%;height:auto}figcaption{margin-top:8px;color:#57606a;font-size:14px}</style>',
    '</head>',
    `<body><figure><img src="${dataUrl}" alt="${escapeHtml(caption)}">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure></body>`,
    '</html>',
  ].join('\n')
}

/**
 * Attaches an image to the issue as an HTML artifact that contains it (base64). Only
 * api.github.com is called. Throws a GitHubError with GitHub's reason.
 */
export async function addImageArtifact(issueNumber: number, file: File, name: string, alt: string): Promise<void> {
  const p = project.value
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = ARTIFACT_IMAGE_TYPES[extension]
  if (!contentType) throw new GitHubError(`Not a supported image: use ${Object.keys(ARTIFACT_IMAGE_TYPES).join(', ')}.`, 0)
  if (!file.size || file.size > ARTIFACT_IMAGE_MAX) throw new GitHubError('The image must be between 1 byte and 10 MB.', 0)
  const body = imageArtifactHtml(name, file.name, contentType, alt, await readAsDataUrl(file, contentType))
  await client(p).send('POST', artifactsPath(p, issueNumber), { type: 'embedded_html', name, body }, { apiVersion: ARTIFACTS_API })
}

/**
 * Uploads the images picked in the issue form once the issue is saved, one after the other.
 * Failures are reported in the notice (the form is closed by then). Returns the images that failed.
 */
export async function addImageArtifacts(issueNumber: number, images: PendingImage[]): Promise<PendingImage[]> {
  if (!images.length) return []
  if (DEMO || offline.value || issueNumber <= 0) {
    state.notice = { tone: 'info', text: `The ${images.length} image(s) were not added: artifacts need a connection to GitHub and an issue already on GitHub.` }
    return images
  }
  const failed: PendingImage[] = []
  const errors: string[] = []
  for (const image of images) {
    try {
      await addImageArtifact(issueNumber, image.file, image.name.trim() || image.file.name, image.alt)
    } catch (error) {
      failed.push(image)
      errors.push(`${image.file.name}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (errors.length) state.notice = { tone: 'error', text: `The issue was saved, but ${errors.length} image artifact(s) failed. ${errors.join(' · ')}` }
  // Show the new artifacts now rather than at the next sync.
  if (failed.length < images.length) {
    const p = project.value
    try {
      const artifacts = await fetchArtifacts(client(p), p.owner, p.name, issueNumber)
      const issue = p.issues.find((i) => i.number === issueNumber)
      if (issue) issue.artifacts = artifacts
      cacheProject(p)
    } catch {
      // The next sync loads them.
    }
  }
  return failed
}
