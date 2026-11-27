// Export and import of everything the app keeps in this browser: repositories (tokens only on
// request), cached data, pending changes, and preferences. An import replaces the app's data.

import { clearCache, loadAllCache, saveCache, type CachedProject } from './cache'

const PREFIX = 'squadron-ide:'
const REPOSITORIES = `${PREFIX}repositories`
const FORMAT = 'squadron-vibe-backup'

interface Repository {
  owner: string
  name: string
  remember: boolean
  token?: string
}

export interface Backup {
  format: typeof FORMAT
  version: 1
  exportedAt: string
  repositories: Repository[]
  /** Other stored values (preferences, pending changes), by storage key. */
  settings: Record<string, string>
  cache: CachedProject[]
}

function readKeys(storage: Storage): Record<string, string> {
  const values: Record<string, string> = {}
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith(PREFIX)) values[key] = storage.getItem(key) ?? ''
  }
  return values
}

function readRepositories(storage: Storage): Repository[] {
  try {
    const saved = JSON.parse(storage.getItem(REPOSITORIES) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

/** Builds the backup. Tokens are left out unless asked for. */
export async function createBackup(includeTokens: boolean): Promise<Backup> {
  const repositories = [...readRepositories(localStorage), ...readRepositories(sessionStorage)].map((r) => ({
    owner: r.owner,
    name: r.name,
    remember: !!r.remember,
    ...(includeTokens && r.token ? { token: r.token } : {}),
  }))
  const settings = readKeys(localStorage)
  delete settings[REPOSITORIES]
  return {
    format: FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    repositories,
    settings,
    cache: await loadAllCache(),
  }
}

/** Saves the backup as a JSON file (a download; the desktop app asks where to save it). */
export function downloadBackup(backup: Backup) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `squadron-vibe-${backup.exportedAt.slice(0, 10)}.json`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Reads and checks a backup file. Throws a readable error when it is not one. */
export async function readBackup(file: File): Promise<Backup> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  const backup = data as Partial<Backup>
  if (!backup || backup.format !== FORMAT) throw new Error('This file is not a Squadron Vibe backup.')
  if (backup.version !== 1) throw new Error(`This backup was made by a newer version of Squadron Vibe (format ${backup.version}).`)
  if (!Array.isArray(backup.repositories) || !Array.isArray(backup.cache) || typeof backup.settings !== 'object' || !backup.settings) {
    throw new Error('This backup is incomplete or damaged.')
  }
  const validRepo = (r: Repository) => r && typeof r.owner === 'string' && typeof r.name === 'string'
  if (!backup.repositories.every(validRepo)) throw new Error('This backup lists an invalid repository.')
  return backup as Backup
}

/**
 * Replaces the app's data with the backup, then reloads. Repositories without a token are not
 * connected (a token is required); their cached data is kept for when they are added again.
 */
export async function restoreBackup(backup: Backup): Promise<void> {
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(readKeys(storage))) storage.removeItem(key)
  }
  await clearCache()

  for (const [key, value] of Object.entries(backup.settings)) {
    if (key.startsWith(PREFIX) && key !== REPOSITORIES && typeof value === 'string') localStorage.setItem(key, value)
  }
  const connected = backup.repositories.filter((r) => r.token)
  const remembered = connected.filter((r) => r.remember)
  const session = connected.filter((r) => !r.remember)
  if (remembered.length) localStorage.setItem(REPOSITORIES, JSON.stringify(remembered))
  if (session.length) sessionStorage.setItem(REPOSITORIES, JSON.stringify(session))
  for (const cached of backup.cache) {
    if (cached && typeof cached.id === 'string') await saveCache(cached)
  }
  location.replace(location.pathname)
}
