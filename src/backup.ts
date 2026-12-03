// Export and import of the app's settings: the repositories (with their tokens, unless left out)
// and the preferences (theme, work offline, monthly AI Units limit, AI Units range, folded columns,
// timeline filter). Cached data (issues, docs, timeline), pending changes, and backlog order are
// never exported nor touched by an import.

import { REPO_PATTERN } from './store'

const PREFIX = 'squadron-ide:'
const FORMAT = 'squadron-vibe-preferences'
const VERSION = 2
/** Backups made by earlier versions, which held everything: only their settings are read. */
const LEGACY_FORMAT = 'squadron-vibe-backup'
const REPOSITORIES = `${PREFIX}repositories`

/** The localStorage keys that hold a preference. Anything else is data, and stays out. */
export const PREFERENCE_KEYS = [
  `${PREFIX}theme`,
  `${PREFIX}work-offline`,
  `${PREFIX}ai-units-limit`,
  `${PREFIX}ai-units-range`,
  `${PREFIX}folded-columns`,
  `${PREFIX}timeline-filter`,
] as const

const LABELS: Record<(typeof PREFERENCE_KEYS)[number], string> = {
  'squadron-ide:theme': 'theme',
  'squadron-ide:work-offline': 'work offline',
  'squadron-ide:ai-units-limit': 'monthly AI Units limit',
  'squadron-ide:ai-units-range': 'AI Units range',
  'squadron-ide:folded-columns': 'folded columns',
  'squadron-ide:timeline-filter': 'timeline filter',
}

export interface Repository {
  owner: string
  name: string
  /** Kept across browser sessions (localStorage) rather than for this tab only (sessionStorage). */
  remember: boolean
  token?: string
}

export interface SettingsFile {
  format: typeof FORMAT
  version: typeof VERSION
  exportedAt: string
  repositories: Repository[]
  /** Stored preference values, by storage key. A key left out means the default. */
  preferences: Record<string, string>
}

const isPreference = (key: string): key is (typeof PREFERENCE_KEYS)[number] =>
  (PREFERENCE_KEYS as readonly string[]).includes(key)

/** Readable names of the preferences a file sets (the others go back to their default). */
export const preferenceNames = (file: SettingsFile) =>
  Object.keys(file.preferences).filter(isPreference).map((key) => LABELS[key])

export const repoId = (r: { owner: string; name: string }) => `${r.owner}/${r.name}`
const sameRepo = (a: Repository, b: Repository) => repoId(a).toLowerCase() === repoId(b).toLowerCase()

function readRepositories(storage: () => Storage): Repository[] {
  try {
    const saved = JSON.parse(storage().getItem(REPOSITORIES) ?? '[]')
    return Array.isArray(saved) ? pickRepositories(saved) : []
  } catch {
    return []
  }
}

/** The repositories stored in this browser: remembered ones first, then this tab's. */
function storedRepositories(): Repository[] {
  const all = [...readRepositories(() => localStorage), ...readRepositories(() => sessionStorage)]
  return all.filter((r, i) => all.findIndex((o) => sameRepo(o, r)) === i)
}

/** Builds the file. Tokens are left out unless asked for. */
export function createSettings(includeTokens: boolean): SettingsFile {
  const preferences: Record<string, string> = {}
  for (const key of PREFERENCE_KEYS) {
    try {
      const value = localStorage.getItem(key)
      if (value !== null) preferences[key] = value
    } catch {
      // Storage unavailable: nothing to export.
    }
  }
  const repositories = storedRepositories().map((r) => ({
    owner: r.owner,
    name: r.name,
    remember: r.remember,
    ...(includeTokens && r.token ? { token: r.token } : {}),
  }))
  return { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), repositories, preferences }
}

/** Saves the file as JSON (a download; the desktop app asks where to save it). */
export function downloadSettings(file: SettingsFile) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `squadron-vibe-settings-${file.exportedAt.slice(0, 10)}.json`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Keeps the known preference keys with a string value; drops everything else. */
function pickPreferences(values: unknown): Record<string, string> {
  const picked: Record<string, string> = {}
  if (!values || typeof values !== 'object') return picked
  for (const [key, value] of Object.entries(values)) {
    if (isPreference(key) && typeof value === 'string') picked[key] = value
  }
  return picked
}

/** Keeps valid repositories only (owner/name format), once each. */
function pickRepositories(values: unknown): Repository[] {
  if (!Array.isArray(values)) return []
  const repositories: Repository[] = []
  for (const r of values) {
    if (!r || typeof r.owner !== 'string' || typeof r.name !== 'string' || !REPO_PATTERN.test(`${r.owner}/${r.name}`)) continue
    const repo: Repository = { owner: r.owner, name: r.name, remember: r.remember !== false }
    if (typeof r.token === 'string' && r.token.trim()) repo.token = r.token.trim()
    if (!repositories.some((o) => sameRepo(o, repo))) repositories.push(repo)
  }
  return repositories
}

/**
 * Reads and checks a settings file. Files from earlier versions are accepted: preferences-only
 * files, and full backups (only their repositories and preferences are kept). Throws a readable
 * error when the file is none of these.
 */
export async function readSettings(file: File): Promise<SettingsFile> {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  if (!data || typeof data !== 'object') throw new Error('This file is not a Squadron Vibe settings file.')
  const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString()
  const settings = (repositories: unknown, preferences: unknown): SettingsFile => ({
    format: FORMAT,
    version: VERSION,
    exportedAt,
    repositories: pickRepositories(repositories),
    preferences: pickPreferences(preferences),
  })
  if (data.format === LEGACY_FORMAT) {
    if (data.version !== 1) throw new Error(`This backup was made by a newer version of Squadron Vibe (format ${data.version}).`)
    return settings(data.repositories, data.settings)
  }
  if (data.format !== FORMAT) throw new Error('This file is not a Squadron Vibe settings file.')
  if (data.version !== 1 && data.version !== VERSION) {
    throw new Error(`This file was made by a newer version of Squadron Vibe (format ${data.version}).`)
  }
  if (!data.preferences || typeof data.preferences !== 'object') throw new Error('This file is incomplete or damaged.')
  return settings(data.repositories, data.preferences)
}

/** What an import does to the repositories. */
export function importPlan(file: SettingsFile) {
  const current = storedRepositories()
  const withToken = file.repositories.filter((r) => r.token)
  return {
    added: withToken.filter((r) => !current.some((o) => sameRepo(o, r))),
    updated: withToken.filter((r) => current.some((o) => sameRepo(o, r))),
    /** Not in this browser and without a token in the file: they need a token to be added. */
    skipped: file.repositories.filter((r) => !r.token && !current.some((o) => sameRepo(o, r))),
  }
}

/**
 * Applies the file, then reloads so every screen reads it. Preferences are replaced (one the file
 * does not set goes back to its default). Repositories are merged: those with a token are added,
 * or get the file's token if already here; repositories not in the file are kept. Cached data and
 * pending changes are left as they are.
 */
export function restoreSettings(file: SettingsFile) {
  try {
    for (const key of PREFERENCE_KEYS) {
      const value = file.preferences[key]
      if (typeof value === 'string') localStorage.setItem(key, value)
      else localStorage.removeItem(key)
    }
    const merged = storedRepositories()
    for (const repo of file.repositories) {
      if (!repo.token) continue
      const i = merged.findIndex((o) => sameRepo(o, repo))
      if (i === -1) merged.push(repo)
      else merged[i] = { ...merged[i], token: repo.token, remember: repo.remember }
    }
    const write = (storage: Storage, repos: Repository[]) => {
      if (repos.length) storage.setItem(REPOSITORIES, JSON.stringify(repos))
      else storage.removeItem(REPOSITORIES)
    }
    write(localStorage, merged.filter((r) => r.remember))
    write(sessionStorage, merged.filter((r) => !r.remember))
  } catch {
    throw new Error('The settings could not be saved in this browser (storage is blocked).')
  }
  location.replace(location.pathname)
}
