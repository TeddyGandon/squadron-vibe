import { GitHubError, repoPath, type Client } from './github'
import { aiUnitsAfterSync, type StatusAdded } from './aiUnits'
import { templateFromTitle } from './data/templates'
import { isSquadronLabel, labelText } from './utils'
import type { Agent, Commit, Doc, EntryKind, Issue, IssueArtifact, Model, Project, PullRequest, Run, Status, TimelineEntry } from './types'

// Turns GitHub API responses into the board's data. A sync makes a handful of repository-wide
// calls (issues, pull requests, comments, label events, runs, commits) instead of calls per issue, and
// polling reuses ETags so unchanged answers cost nothing against the rate limit.

interface GhLabel { name: string }
export interface GhIssue {
  number: number
  title: string
  body: string | null
  state: 'open' | 'closed'
  labels: (GhLabel | string)[]
  created_at: string
  updated_at: string
  html_url: string
  pull_request?: unknown
}
interface GhPull {
  number: number
  state: 'open' | 'closed'
  merged_at: string | null
  merge_commit_sha: string | null
  head: { ref: string; sha: string }
  labels: GhLabel[]
  html_url: string
  updated_at: string
}
interface GhComment {
  id: number
  body: string | null
  created_at: string
  html_url: string
  issue_url: string
}
interface GhEvent {
  id: number
  event: string
  created_at: string
  label?: GhLabel
  rename?: { from: string; to: string }
  issue?: { number: number }
}
interface GhRun {
  id: number
  name: string | null
  /** The event that started it (`issues`, `pull_request`, `workflow_dispatch`...). */
  event: string
  /** The run name: `Issue #<n>: <title>` for Squadron runs started by an issue event. */
  display_title: string | null
  status: string
  conclusion: string | null
  created_at: string
  updated_at: string
  run_started_at?: string
  head_branch: string | null
  html_url: string
}
interface GhCommit {
  sha: string
  html_url: string
  commit: { message: string; author: { name: string; date: string } | null; committer: { date: string } | null }
  author: { login: string; avatar_url: string } | null
}
interface GhRepo {
  full_name: string
  default_branch: string
  html_url: string
}

const STATUSES: Status[] = ['todo', 'refinement', 'in-progress', 'review', 'testing', 'done']
const MODEL_LABEL = /^directive:use-model-(.+)-cost-(low|medium|high)$/
const BRANCH = /^squadron\/issue-(\d+)$/

/**
 * A full sync ("Sync all" in the options) reads every page instead of the most recent ones, and
 * computes the AI Units of every issue again, done ones included.
 */
export interface SyncOptions {
  full?: boolean
}
const pages = (limit: number, options: SyncOptions) => (options.full ? Infinity : limit)

/**
 * Recent workflow runs: 2 pages of 100 (every page on a full sync). Issue events start a run for
 * every label change, so one page would cover little history.
 */
async function fetchRuns(client: Client, base: string, options: SyncOptions): Promise<GhRun[]> {
  const all: GhRun[] = []
  for (let page = 1; page <= pages(2, options); page++) {
    const { workflow_runs } = await client.get<{ workflow_runs: GhRun[] }>(`${base}/actions/runs?per_page=100&page=${page}`)
    all.push(...workflow_runs)
    if (workflow_runs.length < 100) break
  }
  return all
}

/** Issue artifacts only exist in this API version. */
export const ARTIFACTS_API = '2026-03-10'

interface GhArtifact {
  number: number
  name: string
  type: string
  body: string
  body_html: string | null
  html_url?: string
  created_at: string | null
}

/** The image of an HTML artifact Squadron Vibe made from a picture (see imageArtifactHtml). */
const ARTIFACT_IMAGE = /<img src="(data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+)"/

/** An issue's artifacts. The client keeps ETags, so an unchanged list costs no rate limit. */
export async function fetchArtifacts(client: Client, owner: string, name: string, issueNumber: number): Promise<IssueArtifact[]> {
  const list = await client.get<GhArtifact[]>(`${repoPath(owner, name)}/issues/${issueNumber}/artifacts?per_page=100`, { apiVersion: ARTIFACTS_API })
  return list.map((a) => {
    const image = a.type === 'embedded_html' && a.body.startsWith('<!-- squadron-image ') ? a.body.match(ARTIFACT_IMAGE)?.[1] ?? null : null
    return {
      number: a.number,
      name: a.name,
      type: a.type,
      image,
      bodyHtml: a.type === 'embedded_html' ? null : a.body_html,
      body: image ? '' : a.body,
      url: a.html_url ?? null,
      createdAt: a.created_at ? time(a.created_at) : null,
    }
  })
}

/** Runs `task` on every item, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await task(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/** Checks that the token can read the repository, and returns its details. */
export async function fetchRepo(client: Client, owner: string, name: string): Promise<GhRepo> {
  return client.get<GhRepo>(repoPath(owner, name))
}

/** Squadron's comment prefixes (coder.yml, reviewer.yml, tester.yml, claim-next-issue.sh). */
function classify(body: string): EntryKind {
  if (body.startsWith('## Squadron requirements check')) return 'requirements'
  if (body.startsWith('## Squadron automated review')) return 'review'
  if (body.startsWith('Squadron tester passed')) return 'tester-pass'
  if (body.startsWith('Squadron tester failed')) return 'tester-fail'
  if (body.includes('<!-- squadron-queued -->')) return 'queued'
  if (/^Squadron [a-z -]+? (failed|could not)|^Squadron coder found merge conflicts|even after a fresh review/.test(body)) return 'failure'
  if (body.startsWith('Squadron ')) return 'squadron'
  return 'human'
}

function parseModels(text: string): Model[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split(/\s+/))
    .filter(([id, cost]) => id && ['low', 'medium', 'high'].includes(cost))
    .map(([id, cost]) => ({ id, cost: cost as Model['cost'] }))
}

const time = (iso: string) => new Date(iso).getTime()

/** Reads `.github/squadron-models.txt`; a repository without it has no model directives. */
async function fetchModels(client: Client, base: string, ref: string): Promise<Model[]> {
  try {
    return parseModels(await client.get<string>(`${base}/contents/.github/squadron-models.txt?ref=${encodeURIComponent(ref)}`, { raw: true }))
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return []
    throw error
  }
}

/**
 * Reads every Markdown file under docs/ at `ref` (up to 150 files). Pages whose blob SHA is the
 * same as in `previous` are reused instead of downloaded again.
 */
export async function fetchDocs(client: Client, base: string, ref: string, previous: Doc[] = []): Promise<Doc[]> {
  let tree: { tree: { path: string; type: string; sha: string }[] }
  try {
    tree = await client.get(`${base}/git/trees/${encodeURIComponent(ref)}?recursive=1`)
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 404 || error.status === 409)) return [] // empty repository
    throw error
  }
  const known = new Map(previous.map((d) => [d.path, d]))
  const items = tree.tree.filter((item) => item.type === 'blob' && /^docs\/.+\.(md|markdown)$/i.test(item.path)).slice(0, 150)
  const docs = await Promise.all(
    items.map(async ({ path, sha }): Promise<Doc> => {
      const same = known.get(path)
      if (same?.sha === sha) return same
      const encoded = path.split('/').map(encodeURIComponent).join('/')
      const content = await client.get<string>(`${base}/contents/${encoded}?ref=${encodeURIComponent(ref)}`, { raw: true })
      return { path, content, sha }
    }),
  )
  return docs.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * The head commit of the default branch (null for an empty repository). Two conditional calls
 * that cost nothing against the rate limit while nothing changed.
 */
export async function fetchHead(client: Client, project: Project): Promise<string | null> {
  const repo = await fetchRepo(client, project.owner, project.name)
  project.defaultBranch = repo.default_branch
  project.url = repo.html_url
  try {
    const branch = await client.get<{ commit: { sha: string } }>(`${repoPath(project.owner, project.name)}/branches/${encodeURIComponent(repo.default_branch)}`)
    return branch.commit.sha
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 404 || error.status === 409)) return null
    throw error
  }
}

/**
 * Reloads /docs if the default branch moved since the last load (or with `force`). Returns
 * whether anything was downloaded.
 */
export async function syncDocs(client: Client, project: Project, force = false): Promise<boolean> {
  const head = await fetchHead(client, project)
  project.docsSync.checkedAt = Date.now()
  if (!force && project.docsSync.head !== null && (head ?? '') === project.docsSync.head) return false
  project.docs = head ? await fetchDocs(client, repoPath(project.owner, project.name), head, project.docs) : []
  project.docsSync.head = head ?? ''
  return true
}

/**
 * Reloads the commits of the default branch if it moved since the last load (or with `force`).
 * Returns whether anything was downloaded.
 */
export async function syncTimeline(client: Client, project: Project, force = false, options: SyncOptions = {}): Promise<boolean> {
  const head = await fetchHead(client, project)
  project.commitsSync.checkedAt = Date.now()
  if (!force && project.commitsSync.head !== null && (head ?? '') === project.commitsSync.head) return false
  if (!head) {
    project.commits = []
    project.commitsSync.head = ''
    return true
  }
  const base = repoPath(project.owner, project.name)
  const [ghPulls, ghCommits] = await Promise.all([
    // The pull requests tell which commits are Squadron integrations.
    client.paginate<GhPull>(`${base}/pulls?state=all&sort=updated&direction=desc&per_page=100`, pages(3, options)),
    client.paginate<GhCommit>(`${base}/commits?sha=${encodeURIComponent(head)}&per_page=100`, pages(3, options)),
  ])
  project.commitsSync.head = head

  // Squadron commits: the squash merges of squadron/issue-<n> pull requests on the default branch.
  const squadronMerge = new Map<string, { issue: number; pullRequest: number }>()
  const squadronPull = new Map<number, number>() // pull request number → issue number
  for (const pull of ghPulls) {
    const issueNumber = Number(pull.head.ref.match(BRANCH)?.[1])
    if (!issueNumber || !pull.merged_at) continue
    squadronPull.set(pull.number, issueNumber)
    if (pull.merge_commit_sha) squadronMerge.set(pull.merge_commit_sha, { issue: issueNumber, pullRequest: pull.number })
  }
  project.commits = ghCommits.map((c): Commit => {
    const title = c.commit.message.split('\n')[0]
    // Fallback for merges whose merge_commit_sha differs: "<title> (#<pr>)" naming a Squadron pull request.
    const pr = Number(title.match(/\(#(\d+)\)\s*$/)?.[1])
    const squadron = squadronMerge.get(c.sha) ?? (squadronPull.has(pr) ? { issue: squadronPull.get(pr)!, pullRequest: pr } : null)
    return {
      sha: c.sha,
      title,
      at: time(c.commit.author?.date ?? c.commit.committer?.date ?? new Date().toISOString()),
      url: c.html_url,
      squadron,
      // Only commits made outside Squadron show who made them.
      author: squadron
        ? null
        : { name: c.commit.author?.name ?? c.author?.login ?? 'unknown', login: c.author?.login ?? null, avatar: c.author?.avatar_url ?? null },
    }
  })
  return true
}

/** Loads the board's issues (docs and commits are loaded by `syncDocs` and `syncTimeline`). */
export async function syncProject(client: Client, project: Project, options: SyncOptions = {}): Promise<void> {
  const base = repoPath(project.owner, project.name)
  const repo = await fetchRepo(client, project.owner, project.name)
  project.defaultBranch = repo.default_branch
  project.url = repo.html_url

  const [ghIssues, ghPulls, ghComments, ghEvents, ghRuns, models, setupLabel] = await Promise.all([
    client.paginate<GhIssue>(`${base}/issues?state=all&sort=updated&direction=desc&per_page=100`, pages(5, options)),
    client.paginate<GhPull>(`${base}/pulls?state=all&sort=updated&direction=desc&per_page=100`, pages(3, options)),
    client.paginate<GhComment>(`${base}/issues/comments?sort=created&direction=desc&per_page=100`, pages(5, options)),
    client.paginate<GhEvent>(`${base}/issues/events?per_page=100`, pages(3, options)),
    // Actions read access is optional: without it the Runs tab stays empty.
    fetchRuns(client, base, options).catch(() => [] as GhRun[]),
    fetchModels(client, base, repo.default_branch),
    client
      .get(`${base}/labels/${encodeURIComponent('status:todo')}`)
      .then(() => true)
      .catch((error) => (error instanceof GitHubError && error.status === 404 ? false : true)),
  ])

  project.models = models
  project.setupMissing = !setupLabel

  // Squadron pull requests, by issue number (an open one wins over older closed ones).
  const pulls = new Map<number, PullRequest>()
  const issueOfPull = new Map<number, number>()
  for (const pull of ghPulls) {
    const issueNumber = Number(pull.head.ref.match(BRANCH)?.[1])
    if (!issueNumber) continue
    issueOfPull.set(pull.number, issueNumber)
    const existing = pulls.get(issueNumber)
    if (existing && (existing.state === 'open' || pull.state !== 'open')) continue
    const agentLabel = pull.labels.map((l) => l.name).find((name) => name.startsWith('agent:'))
    pulls.set(issueNumber, {
      number: pull.number,
      branch: pull.head.ref,
      state: pull.merged_at ? 'merged' : pull.state,
      agent: (agentLabel?.slice('agent:'.length) as Agent | undefined) ?? null,
      headSha: pull.head.sha,
      url: pull.html_url,
    })
  }

  const timelines = new Map<number, TimelineEntry[]>()
  const push = (issueNumber: number, entry: TimelineEntry) => {
    const list = timelines.get(issueNumber) ?? []
    list.push(entry)
    timelines.set(issueNumber, list)
  }

  for (const c of ghComments) {
    const number = Number(c.issue_url.split('/').pop())
    const onPullRequest = issueOfPull.has(number) ? number : undefined
    const issueNumber = onPullRequest ? issueOfPull.get(number)! : number
    const body = c.body ?? ''
    push(issueNumber, {
      id: c.id,
      kind: classify(body),
      at: time(c.created_at),
      body,
      onPullRequest,
      url: c.html_url,
    })
  }

  // Status labels added to each issue: the agent steps behind its AI Units.
  const statusHistory = new Map<number, StatusAdded[]>()
  for (const e of ghEvents) {
    if (!e.issue) continue
    const number = e.issue.number
    const onPullRequest = issueOfPull.has(number) ? number : undefined
    const issueNumber = onPullRequest ? issueOfPull.get(number)! : number
    const status = e.label?.name.startsWith('status:') ? (e.label.name.slice(7) as Status) : null
    if (e.event === 'labeled' && !onPullRequest && status && STATUSES.includes(status)) {
      statusHistory.set(issueNumber, [...(statusHistory.get(issueNumber) ?? []), { status, at: time(e.created_at) }])
    }
    // Worded without the person who acted: the app shows no assignee, author, or actor.
    const where = onPullRequest ? ` on #${onPullRequest}` : ''
    let body: string | null = null
    // Only Squadron labels are shown, by their interface name.
    if ((e.event === 'labeled' || e.event === 'unlabeled') && e.label && !isSquadronLabel(e.label.name)) continue
    if (e.event === 'labeled' && e.label) body = `Added **${labelText(e.label.name)}**${where}`
    else if (e.event === 'unlabeled' && e.label) body = `Removed **${labelText(e.label.name)}**${where}`
    else if (e.event === 'closed') body = onPullRequest ? `Pull request #${onPullRequest} closed` : 'Issue closed'
    else if (e.event === 'reopened') body = onPullRequest ? `Pull request #${onPullRequest} reopened` : 'Issue reopened'
    else if (e.event === 'merged') body = `Pull request #${onPullRequest ?? number} merged`
    else if (e.event === 'renamed' && e.rename && !onPullRequest) body = 'Title changed'
    if (!body) continue
    push(issueNumber, { id: e.id, kind: 'event', at: time(e.created_at), body })
  }

  // Runs of an issue: those on its pull request branch, and those an event on the issue started
  // (named `Issue #<n>: <title>` by Squadron; older runs only carry the issue's title).
  const issueNumberByTitle = new Map<string, number | null>()
  for (const i of ghIssues) {
    if (i.pull_request) continue
    issueNumberByTitle.set(i.title, issueNumberByTitle.has(i.title) ? null : i.number) // null: ambiguous
  }
  const runs = new Map<number, Run[]>()
  for (const r of ghRuns) {
    // Every label change starts a run; those where no job ran say nothing about the issue.
    if (r.conclusion === 'skipped') continue
    const onBranch = Number(r.head_branch?.match(BRANCH)?.[1])
    const onIssue =
      r.event === 'issues'
        ? Number(r.display_title?.match(/^Issue #(\d+): /)?.[1]) || issueNumberByTitle.get(r.display_title ?? '') || 0
        : 0
    const issueNumber = onBranch || onIssue
    if (!issueNumber) continue
    const started = time(r.run_started_at ?? r.created_at)
    const list = runs.get(issueNumber) ?? []
    list.push({
      id: r.id,
      name: r.name ?? 'workflow',
      on: onBranch ? 'pull-request' : 'issue',
      status: r.status,
      conclusion: r.conclusion,
      at: started,
      durationSec: r.status === 'completed' ? Math.max(0, Math.round((time(r.updated_at) - started) / 1000)) : 0,
      url: r.html_url,
    })
    runs.set(issueNumber, list)
  }

  // AI Units of done issues are computed once and kept (they are cached with the issues), except
  // by a full sync, which computes them again from the whole label history.
  const previous = new Map<number, Issue>(options.full ? [] : project.issues.map((i) => [i.number, i]))
  const cachedArtifacts = new Map(project.issues.map((i) => [i.number, i.artifacts]))
  const issues = ghIssues
    .filter((i) => !i.pull_request)
    .map((i): Issue => {
      const issue = toIssue(i, models)
      return {
        ...issue,
        pr: pulls.get(i.number) ?? null,
        timeline: (timelines.get(i.number) ?? []).sort((a, b) => a.at - b.at),
        runs: (runs.get(i.number) ?? []).sort((a, b) => a.at - b.at),
        aiUnits: aiUnitsAfterSync(issue, previous.get(i.number), statusHistory.get(i.number) ?? [], models),
        // The cached ones, until loaded again below (closed issues keep theirs, except on a full sync).
        artifacts: cachedArtifacts.get(i.number),
      }
    })

  // Artifacts: one request per issue (GitHub has no repository-wide list), so only open issues,
  // or every issue on a full sync. A failure keeps what the issue had: the API is a preview.
  await eachLimited(
    issues.filter((i) => options.full || i.state === 'open'),
    6,
    async (issue) => {
      try {
        issue.artifacts = await fetchArtifacts(client, project.owner, project.name, issue.number)
      } catch {
        // Keep the cached artifacts.
      }
    },
  )
  project.issues = issues
}

/**
 * An issue as the board shows it, from GitHub's issue object (a list item, or the answer to its
 * creation). Without pull request, timeline, or runs: `syncProject` adds them.
 */
export function toIssue(i: GhIssue, models: Model[]): Issue {
  const knownModels = new Set(models.map((m) => `directive:use-model-${m.id}-cost-${m.cost}`))
  const names = i.labels.map((l) => (typeof l === 'string' ? l : l.name))
  const statusLabel = names.find((n) => n.startsWith('status:') && STATUSES.includes(n.slice(7) as Status))
  const modelLabel = names.find((n) => knownModels.has(n))
  return {
    number: i.number,
    title: i.title,
    body: i.body ?? '',
    template: templateFromTitle(i.title),
    state: i.state,
    status: (statusLabel?.slice(7) as Status | undefined) ?? null,
    skipCheck: names.includes('directive:skip-requirements-check'),
    fastTrack: names.includes('directive:fast-track'),
    model: modelLabel?.match(MODEL_LABEL)?.[1] ?? null,
    otherLabels: names.filter(
      (n) => n !== statusLabel && n !== modelLabel && n !== 'directive:skip-requirements-check' && n !== 'directive:fast-track' && !(n.startsWith('status:') && STATUSES.includes(n.slice(7) as Status)),
    ),
    createdAt: time(i.created_at),
    updatedAt: time(i.updated_at),
    url: i.html_url,
    pr: null,
    timeline: [],
    runs: [],
  }
}
