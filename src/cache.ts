// Local cache of each repository's synced data (issues, comments, pull requests, runs, commits,
// docs, models), in IndexedDB: too large for localStorage once docs and timelines are in. The
// board shows the cache at once on start and when offline; every sync replaces it. Tokens are
// never cached here (see store.ts).

import type { Commit, Doc, Issue, Model, PartSync } from './types'

export interface CachedProject {
  id: string
  at: number | null
  defaultBranch: string
  url: string
  setupMissing: boolean
  models: Model[]
  issues: Issue[]
  commits: Commit[]
  docs: Doc[]
  /** Absent in caches written before docs and commits were loaded on their own screen. */
  docsSync?: PartSync
  commitsSync?: PartSync
}

/** Named with the app's storage prefix, so the reset finds it. */
const DB_NAME = 'squadron-ide:cache'
const STORE = 'projects'

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  if (!opening) {
    opening = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1)
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null) // no cache (private window, blocked storage): the app still works online
        request.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return opening
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(null)
        try {
          const request = action(db.transaction(STORE, mode).objectStore(STORE))
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      }),
  )
}

export const loadCache = (id: string) => run<CachedProject | undefined>('readonly', (s) => s.get(id)).then((r) => r ?? null)

/** Plain copies only: reactive objects cannot be stored. */
export const saveCache = (data: CachedProject) =>
  run('readwrite', (s) => s.put(JSON.parse(JSON.stringify(data)) as CachedProject))

export const deleteCache = (id: string) => run('readwrite', (s) => s.delete(id))

/** Every cached repository (export). */
export const loadAllCache = () => run<CachedProject[]>('readonly', (s) => s.getAll()).then((r) => r ?? [])

/** Deletes the whole cache (reset). */
export async function clearCache(): Promise<void> {
  const db = await open()
  db?.close()
  opening = null
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB_NAME)
      request.onsuccess = request.onerror = request.onblocked = () => resolve()
    } catch {
      resolve()
    }
  })
}
