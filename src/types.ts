// Shapes the UI works with, built from GitHub API responses (see sync.ts).

export type Status = 'todo' | 'refinement' | 'in-progress' | 'review' | 'testing' | 'done'
export type ActiveStatus = Extract<Status, 'refinement' | 'in-progress' | 'review' | 'testing'>
export type Agent = 'coder' | 'reviewer' | 'tester'
export type Cost = 'low' | 'medium' | 'high'
/** `other`: an issue not written with one of Squadron's issue forms (edited as free text). */
export type TemplateId = 'feature' | 'technical' | 'bug' | 'other'

export interface Model {
  id: string
  cost: Cost
}

export interface TemplateField {
  id: string
  label: string
  description: string
  placeholder?: string
  required: boolean
}

export interface IssueTemplate {
  id: TemplateId
  name: string
  description: string
  titlePrefix: string
  fields: TemplateField[]
}

export type EntryKind =
  | 'human' // a person's comment
  | 'requirements' // ## Squadron requirements check
  | 'review' // ## Squadron automated review
  | 'tester-pass' // Squadron tester passed on commit <sha>
  | 'tester-fail' // Squadron tester failed
  | 'queued' // <!-- squadron-queued -->
  | 'failure' // a failed Squadron run
  | 'squadron' // another Squadron notice
  | 'event' // a label or state change (not a comment)

export interface TimelineEntry {
  id: number
  kind: EntryKind
  at: number
  body: string
  /** Comment posted on the issue's pull request rather than on the issue. */
  onPullRequest?: number
  url?: string
  /** Written offline (or not sent yet): waiting in the pending changes. */
  pending?: boolean
}

export interface PullRequest {
  number: number
  branch: string
  state: 'open' | 'merged' | 'closed'
  agent: Agent | null
  headSha: string
  url: string
}

export interface Run {
  id: number
  name: string
  /** What started it: an event on the issue, or on its `squadron/issue-<n>` pull request. */
  on?: 'issue' | 'pull-request'
  status: string
  conclusion: string | null
  at: number
  durationSec: number
  url: string
}

/** A GitHub issue artifact (public preview), as the app keeps it. */
export interface IssueArtifact {
  number: number
  name: string
  type: string
  /** The image of an artifact Squadron Vibe made from a picture (`data:` URL), else null. */
  image: string | null
  /** GitHub's rendering, for Markdown artifacts; null for images and HTML. */
  bodyHtml: string | null
  /** The raw content, except for images (kept small in the cache). */
  body: string
  url: string | null
  createdAt: number | null
}

export interface Issue {
  number: number
  title: string
  body: string
  template: TemplateId | null
  state: 'open' | 'closed'
  status: Status | null
  skipCheck: boolean
  /** `directive:fast-track`: no requirements check and no AI review. */
  fastTrack: boolean
  model: string | null
  /** Labels other than status and known directives, kept as they are. */
  otherLabels: string[]
  createdAt: number
  updatedAt: number
  url: string
  pr: PullRequest | null
  timeline: TimelineEntry[]
  runs: Run[]
  /** Changed offline (or not sent yet): some changes wait in the pending changes. */
  pending?: boolean
  /**
   * AI Units used by Squadron's agents on this issue (see aiUnits.ts); null when no agent step
   * is known. Absent in caches written before AI Units existed.
   */
  aiUnits?: AiUnits | null
  /** The issue's artifacts, loaded by the sync (open issues each time, closed ones by Sync all). */
  artifacts?: IssueArtifact[]
}

/** An agent step, from the status label Squadron adds when the step starts. */
export type AiStep = 'refinement' | 'coding' | 'review' | 'testing'

export interface AiUnits {
  /** Steps in order, with their units before the model multiplier. `fix`: a coding step after the first one. */
  steps: { step: AiStep; at: number; units: number; fix: boolean }[]
  /** Sum of the step units. */
  base: number
  /** The model directive when the units were computed (null: Copilot's default model). */
  model: string | null
  tier: Cost | null
  multiplier: number
  /** base × multiplier. */
  total: number
  fixRounds: number
  /**
   * Computed once the issue was done: kept as is by later syncs (and in the cache) instead of
   * being computed again.
   */
  final: boolean
}

/** A commit on the default branch. */
export interface Commit {
  sha: string
  /** First line of the message. */
  title: string
  at: number
  url: string
  /**
   * Set when the commit integrates an issue through Squadron (the squash merge of its
   * `squadron/issue-<n>` pull request). Such commits show no person.
   */
  squadron: { issue: number; pullRequest: number } | null
  /** Who made the commit; null for Squadron commits. */
  author: { name: string; login: string | null; avatar: string | null } | null
}

export interface Doc {
  /** Path in the repository, always under docs/. */
  path: string
  content: string
  /** Git blob SHA: a page whose SHA did not change is not downloaded again. */
  sha?: string
}

/**
 * Freshness of the parts loaded on their own screen. Docs and commits only change when the
 * default branch moves, so each remembers the branch head it was loaded at.
 */
export interface PartSync {
  /** Head commit of the default branch at the last load; null before any load. */
  head: string | null
  /** When the head was last checked. */
  checkedAt: number | null
}

export interface TemplateStatus {
  /** The template repository the files were compared with (owner/name). */
  template: string
  /** Squadron files that differ from the template or are missing, workflows first. */
  outdated: string[]
  checkedAt: number
  /** The repository's default branch head the check was made on. */
  head: string
}

export interface Project {
  id: string
  owner: string
  name: string
  /** Never displayed. Stored in this browser only (see store.ts). */
  token: string
  /** Kept in localStorage across browser sessions, instead of this tab's sessionStorage. */
  remember: boolean
  defaultBranch: string
  url: string
  models: Model[]
  issues: Issue[]
  /** Latest commits on the default branch, newest first. */
  commits: Commit[]
  docs: Doc[]
  docsSync: PartSync
  commitsSync: PartSync
  /** Squadron Setup has not run: the status:todo label is missing. */
  setupMissing: boolean
  /** How the repository's Squadron files compare with the template (null: not checked yet). */
  templateStatus: TemplateStatus | null
  sync: { state: 'loading' | 'ready' | 'error'; error: string | null; at: number | null }
}
