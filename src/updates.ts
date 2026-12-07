// Two checks shown as banners at the top of the app:
// - App update: a newer Squadron Vibe release exists than this build.
// - Template update: the repository's Squadron files (workflows, scripts, skills, guides) differ
//   from the Squadron template, so the user should run the "Squadron Update" workflow.

import { reactive } from 'vue'
import { createClient, GitHubError, repoPath, type Client } from './github'
import type { Project } from './types'

export type { TemplateStatus } from './types'

declare const __BUILD_TIME__: string
declare const __BUILD_TAG__: string
declare const __RELEASE_REPO__: string

/** This build: when it was built, its release tag (v-<n>, release builds only), and where releases are published. */
export const BUILD = {
  time: new Date(__BUILD_TIME__),
  tag: __BUILD_TAG__,
  repo: __RELEASE_REPO__,
}

/** "7 Dec 2026, 14:05": the build or release date in the user's locale. */
export const formatDateTime = (date: Date) =>
  date.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** "v-12 · built 7 Dec 2026, 14:05", or "Development build · built …" without a tag. */
export const buildLabel = () => `${BUILD.tag || 'Development build'} · built ${formatDateTime(BUILD.time)}`

const tagNumber = (tag: string) => Number(tag.match(/^v-(\d+)$/)?.[1] ?? NaN)

// ---------- app update ----------

export interface Release {
  tag: string
  url: string
  publishedAt: Date
}

const DISMISSED_KEY = 'squadron-ide:dismissed-release'
const RELEASE_CHECK_MS = 6 * 60 * 60_000

export const updates = reactive({
  /** The latest release, when it is newer than this build. */
  release: null as Release | null,
  /** The release whose banner the user dismissed (shown again for the next one). */
  dismissed: readDismissed(),
})

function readDismissed(): string {
  try {
    return localStorage.getItem(DISMISSED_KEY) ?? ''
  } catch {
    return ''
  }
}

export function dismissRelease() {
  if (!updates.release) return
  updates.dismissed = updates.release.tag
  try {
    localStorage.setItem(DISMISSED_KEY, updates.release.tag)
  } catch {
    // Shown again after a reload.
  }
}

/**
 * Whether `release` is newer than this build. A release build compares tag numbers: its own
 * release is published after it is built, so dates would always call it outdated. A build
 * without a tag (local or development) compares its build date with the release date.
 */
export function isNewer(release: Release): boolean {
  const own = tagNumber(BUILD.tag)
  const latest = tagNumber(release.tag)
  if (!Number.isNaN(own) && !Number.isNaN(latest)) return latest > own
  return release.publishedAt.getTime() > BUILD.time.getTime()
}

// Releases are public: read them without a token, so no repository token is sent elsewhere.
const publicClient = createClient('')

async function checkRelease() {
  if (!BUILD.repo) return
  try {
    const latest = await publicClient.get<{ tag_name: string; html_url: string; published_at: string }>(`/repos/${BUILD.repo}/releases/latest`)
    const release = { tag: latest.tag_name, url: latest.html_url, publishedAt: new Date(latest.published_at) }
    updates.release = isNewer(release) ? release : null
  } catch {
    // No release yet, private repository, rate limit, or offline: no banner.
  }
}

let releaseTimer: ReturnType<typeof setInterval> | undefined

/** Checks for a newer release now and every 6 hours. */
export function watchReleases() {
  if (releaseTimer || !BUILD.repo) return
  void checkRelease()
  releaseTimer = setInterval(() => void checkRelease(), RELEASE_CHECK_MS)
}

// ---------- template update ----------

/** Where Squadron Update copies its files from, when the repository's update.yml does not say. */
export const DEFAULT_TEMPLATE = 'TeddyGandon/squadron'
const TEMPLATE_CHECK_MS = 60 * 60_000

interface TreeItem {
  path: string
  type: string
  sha: string
}

/** Blob SHAs of the root files and of everything under .github/, by path. */
async function squadronShas(client: Client, base: string, ref: string): Promise<Map<string, string>> {
  const root = await client.get<{ tree: TreeItem[] }>(`${base}/git/trees/${encodeURIComponent(ref)}`)
  const shas = new Map(root.tree.filter((i) => i.type === 'blob').map((i) => [i.path, i.sha]))
  const github = root.tree.find((i) => i.path === '.github' && i.type === 'tree')
  if (github) {
    const tree = await client.get<{ tree: TreeItem[] }>(`${base}/git/trees/${github.sha}?recursive=1`)
    for (const item of tree.tree) if (item.type === 'blob') shas.set(`.github/${item.path}`, item.sha)
  }
  return shas
}

/** The files Squadron Update copies: the `files=( … )` list of the template's update.yml. */
export function parseUpdateFiles(updateYml: string): string[] {
  const list = updateYml.match(/files=\(([\s\S]*?)\)/)?.[1] ?? ''
  const files = list
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, '').trim())
    .filter((line) => /^[\w./-]+$/.test(line))
  return [...new Set([...files, '.github/workflows/update.yml'])]
}

/** The template repository named by the `repository:` of the repository's update.yml. */
export function parseTemplateRepo(updateYml: string | null): string {
  return updateYml?.match(/^\s*repository:\s*['"]?([\w.-]+\/[\w.-]+)['"]?\s*$/m)?.[1] ?? DEFAULT_TEMPLATE
}

const rank = (path: string) => (path.startsWith('.github/workflows/') ? 0 : path.startsWith('.github/') ? 1 : 2)

/** The template's file list and blob SHAs, shared by every repository using it, for an hour. */
const templates = new Map<string, { at: number; files: string[]; shas: Map<string, string> }>()

async function loadTemplate(client: Client, template: string) {
  const known = templates.get(template)
  if (known && Date.now() - known.at < TEMPLATE_CHECK_MS) return known
  const [owner, name] = template.split('/')
  const base = repoPath(owner, name)
  const repo = await client.get<{ default_branch: string }>(base)
  const ref = encodeURIComponent(repo.default_branch)
  const [updateYml, shas] = await Promise.all([
    client.get<string>(`${base}/contents/.github/workflows/update.yml?ref=${ref}`, { raw: true }),
    squadronShas(client, base, repo.default_branch),
  ])
  const loaded = { at: Date.now(), files: parseUpdateFiles(updateYml), shas }
  templates.set(template, loaded)
  return loaded
}

/**
 * Compares the repository's Squadron files at `head` with the template's latest ones. Reads the
 * template with the repository's client (a fine-grained token can read public repositories);
 * skipped and left unchanged when the template cannot be read. Runs at most once an hour per
 * repository, or when the default branch moved.
 */
export async function checkTemplate(client: Client, project: Project, head: string | null) {
  if (!head) return
  const previous = project.templateStatus
  if (previous && previous.head === head && Date.now() - previous.checkedAt < TEMPLATE_CHECK_MS) return
  const base = repoPath(project.owner, project.name)
  try {
    const own = await squadronShas(client, base, head)
    let updateYml: string | null = null
    if (own.has('.github/workflows/update.yml')) {
      updateYml = await client.get<string>(`${base}/contents/.github/workflows/update.yml?ref=${encodeURIComponent(head)}`, { raw: true })
    }
    const template = parseTemplateRepo(updateYml)
    const latest = await loadTemplate(client, template)
    const outdated = latest.files
      .filter((path) => latest.shas.has(path) && own.get(path) !== latest.shas.get(path))
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    project.templateStatus = { template, outdated, checkedAt: Date.now(), head }
  } catch (error) {
    // The template is private or unreachable, or the rate limit is reached: keep what we had.
    if (!(error instanceof GitHubError)) throw error
  }
}
