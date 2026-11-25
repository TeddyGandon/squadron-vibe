import { GitHubError, repoPath, type Client } from './github'
import { templateFromTitle } from './data/templates'
import { isSquadronLabel, labelText } from './utils'
import type { Agent, Commit, Doc, EntryKind, Issue, Model, Project, PullRequest, Run, Status, TimelineEntry } from './types'

// Turns GitHub API responses into the board's data. A sync makes a handful of repository-wide
// calls (issues, pull requests, comments, label events, runs, commits) instead of calls per issue, and
// polling reuses ETags so unchanged answers cost nothing against the rate limit.

interface GhLabel { name: string }
interface GhIssue {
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

/** Reads every Markdown file under docs/ on the default branch (up to 150 files). */
export async function fetchDocs(client: Client, base: string, ref: string): Promise<Doc[]> {
  let tree: { tree: { path: string; type: string }[] }
  try {
    tree = await client.get(`${base}/git/trees/${encodeURIComponent(ref)}?recursive=1`)
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 404 || error.status === 409)) return [] // empty repository
    throw error
  }
  const paths = tree.tree
    .filter((item) => item.type === 'blob' && /^docs\/.+\.(md|markdown)$/i.test(item.path))
    .map((item) => item.path)
    .slice(0, 150)
  const docs = await Promise.all(
    paths.map(async (path) => {
      const encoded = path.split('/').map(encodeURIComponent).join('/')
      const content = await client.get<string>(`${base}/contents/${encoded}?ref=${encodeURIComponent(ref)}`, { raw: true })
      return { path, content }
    }),
  )
  return docs.sort((a, b) => a.path.localeCompare(b.path))
}

/** Loads the board. With `withDocs`, also reloads /docs (skipped by the periodic refresh). */
export async function syncProject(client: Client, project: Project, withDocs: boolean): Promise<void> {
  const base = repoPath(project.owner, project.name)
  const repo = await fetchRepo(client, project.owner, project.name)
  project.defaultBranch = repo.default_branch
  project.url = repo.html_url

  const [ghIssues, ghPulls, ghComments, ghEvents, ghRuns, models, setupLabel, docs, ghCommits] = await Promise.all([
    client.paginate<GhIssue>(`${base}/issues?state=all&sort=updated&direction=desc&per_page=100`, 5),
    client.paginate<GhPull>(`${base}/pulls?state=all&sort=updated&direction=desc&per_page=100`, 3),
    client.paginate<GhComment>(`${base}/issues/comments?sort=created&direction=desc&per_page=100`, 5),
    client.paginate<GhEvent>(`${base}/issues/events?per_page=100`, 3),
    // Actions read access is optional: without it the Runs tab stays empty.
    client
      .get<{ workflow_runs: GhRun[] }>(`${base}/actions/runs?per_page=100`)
      .then((r) => r.workflow_runs)
      .catch(() => [] as GhRun[]),
    fetchModels(client, base, repo.default_branch),
    client
      .get(`${base}/labels/${encodeURIComponent('status:todo')}`)
      .then(() => true)
      .catch((error) => (error instanceof GitHubError && error.status === 404 ? false : true)),
    withDocs ? fetchDocs(client, base, repo.default_branch) : Promise.resolve(null),
    // An empty repository has no commits (409).
    client
      .paginate<GhCommit>(`${base}/commits?sha=${encodeURIComponent(repo.default_branch)}&per_page=100`, 3)
      .catch((error) => {
        if (error instanceof GitHubError && error.status === 409) return [] as GhCommit[]
        throw error
      }),
  ])

  project.models = models
  project.setupMissing = !setupLabel
  if (docs) project.docs = docs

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

  for (const e of ghEvents) {
    if (!e.issue) continue
    const number = e.issue.number
    const onPullRequest = issueOfPull.has(number) ? number : undefined
    const issueNumber = onPullRequest ? issueOfPull.get(number)! : number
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

  const runs = new Map<number, Run[]>()
  for (const r of ghRuns) {
    const issueNumber = Number(r.head_branch?.match(BRANCH)?.[1])
    if (!issueNumber) continue
    const started = time(r.run_started_at ?? r.created_at)
    const list = runs.get(issueNumber) ?? []
    list.push({
      id: r.id,
      name: r.name ?? 'workflow',
      status: r.status,
      conclusion: r.conclusion,
      at: started,
      durationSec: r.status === 'completed' ? Math.max(0, Math.round((time(r.updated_at) - started) / 1000)) : 0,
      url: r.html_url,
    })
    runs.set(issueNumber, list)
  }

  const knownModels = new Set(models.map((m) => `directive:use-model-${m.id}-cost-${m.cost}`))
  project.issues = ghIssues
    .filter((i) => !i.pull_request)
    .map((i): Issue => {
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
        model: modelLabel?.match(MODEL_LABEL)?.[1] ?? null,
        otherLabels: names.filter(
          (n) => n !== statusLabel && n !== modelLabel && n !== 'directive:skip-requirements-check' && !(n.startsWith('status:') && STATUSES.includes(n.slice(7) as Status)),
        ),
        createdAt: time(i.created_at),
        updatedAt: time(i.updated_at),
        url: i.html_url,
        pr: pulls.get(i.number) ?? null,
        timeline: (timelines.get(i.number) ?? []).sort((a, b) => a.at - b.at),
        runs: (runs.get(i.number) ?? []).sort((a, b) => a.at - b.at),
      }
    })
}
