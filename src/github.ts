// Minimal GitHub REST client for the browser. api.github.com allows CORS with a token, so the
// app talks to GitHub directly: no server, and the token never leaves this browser except to
// GitHub.

const API = 'https://api.github.com'

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

interface Cached {
  etag: string
  data: unknown
  link: string | null
}

export interface RequestOptions {
  raw?: boolean
  /** `X-GitHub-Api-Version`, for endpoints only newer versions have (issue artifacts). */
  apiVersion?: string
}

export interface Client {
  get<T>(path: string, options?: RequestOptions): Promise<T>
  /** Follows `Link: rel="next"` up to maxPages pages and concatenates the arrays. */
  paginate<T>(path: string, maxPages?: number): Promise<T[]>
  send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, options?: RequestOptions): Promise<T>
}

/** Explains an API failure in terms of what the user can fix. */
function describe(status: number, path: string, message: string): string {
  if (status === 401) return 'GitHub rejected the token: it is invalid, expired, or revoked.'
  if (status === 403 && /rate limit/i.test(message)) return 'GitHub API rate limit reached. Try again in a few minutes.'
  if (status === 403) return `The token is not allowed to do this (${path}). Check its permissions.`
  if (status === 404) return `Not found (${path}). Check the repository name and that the token can access it.`
  if (status === 422) return `GitHub refused the change: ${message}`
  return `GitHub API error ${status}: ${message}`
}

export function createClient(token: string): Client {
  // Conditional requests: a 304 answer does not count against the rate limit.
  const cache = new Map<string, Cached>()

  async function request(method: string, path: string, body?: unknown, raw = false, apiVersion = '2022-11-28') {
    const url = path.startsWith('http') ? path : `${API}${path}`
    const headers: Record<string, string> = {
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': apiVersion,
    }
    if (token) headers.Authorization = `Bearer ${token}`
    // Raw file contents are cached apart from JSON answers for the same URL.
    const key = raw ? `raw:${url}` : url
    const cached = method === 'GET' ? cache.get(key) : undefined
    if (cached) headers['If-None-Match'] = cached.etag
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      })
    } catch {
      throw new GitHubError('Could not reach GitHub. Check your connection.', 0)
    }

    if (response.status === 304 && cached) return { data: cached.data, link: cached.link }
    if (!response.ok) {
      let message = response.statusText
      try {
        message = ((await response.json()) as { message?: string }).message ?? message
      } catch {
        // Not JSON: keep the status text.
      }
      throw new GitHubError(describe(response.status, path, message), response.status)
    }
    if (response.status === 204) return { data: null, link: null }
    const data = raw ? await response.text() : await response.json()
    const link = response.headers.get('Link')
    const etag = response.headers.get('ETag')
    if (method === 'GET' && etag) cache.set(key, { etag, data, link })
    return { data, link }
  }

  return {
    async get<T>(path: string, options: RequestOptions = {}) {
      return (await request('GET', path, undefined, options.raw, options.apiVersion)).data as T
    },
    async paginate<T>(path: string, maxPages = 5) {
      const all: T[] = []
      let next: string | null = path
      for (let page = 0; next && page < maxPages; page++) {
        const { data, link }: { data: unknown; link: string | null } = await request('GET', next)
        all.push(...(data as T[]))
        next = link?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null
      }
      return all
    },
    async send<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, options: RequestOptions = {}) {
      return (await request(method, path, body, false, options.apiVersion)).data as T
    },
  }
}

/** Repository path segment, with each part encoded. */
export const repoPath = (owner: string, name: string) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
