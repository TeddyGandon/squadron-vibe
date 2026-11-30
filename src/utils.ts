import type { Issue, Status } from './types'

/** The logo, relative to the app's base URL (works from a web server and from a file in the desktop app). */
export const MARK_URL = `${import.meta.env.BASE_URL}mark.svg`

export const STATUS_META: Record<Status, { title: string; hint: string; tone: string }> = {
  todo: { title: 'Queued', hint: 'Waits for the pipeline, oldest first', tone: 'amber' },
  refinement: { title: 'Refinement', hint: 'The coder checks the requirements', tone: 'coral' },
  'in-progress': { title: 'In Progress', hint: 'Being implemented or fixed', tone: 'sky' },
  review: { title: 'Review', hint: 'The reviewer checks the pull request', tone: 'violet' },
  testing: { title: 'Testing', hint: 'The tester writes and runs tests', tone: 'pink' },
  done: { title: 'Done', hint: 'Merged', tone: 'mint' },
}

/** A readable model name: `claude-sonnet-4.6` → "Claude Sonnet 4.6", `gpt-5.6-luna` → "GPT-5.6 Luna". */
export function modelName(id: string): string {
  const UPPER = new Set(['gpt', 'mai'])
  const words = id.split('-').filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (UPPER.has(word) && /^\d/.test(words[i + 1] ?? '')) {
      out.push(`${word.toUpperCase()}-${words[++i]}`) // "GPT-5.6"
    } else if (UPPER.has(word)) {
      out.push(word.toUpperCase())
    } else {
      out.push(/^\d/.test(word) ? word : word[0].toUpperCase() + word.slice(1))
    }
  }
  return out.join(' ')
}

const COST: Record<string, string> = { low: 'low cost', medium: 'medium cost', high: 'high cost' }
const AGENT: Record<string, string> = { coder: 'Coder', reviewer: 'Reviewer', tester: 'Tester' }

/** Squadron's own labels: statuses, agent hand-offs, and directives. Others are not shown. */
export const isSquadronLabel = (label: string) =>
  /^status:(todo|refinement|in-progress|review|testing|done)$/.test(label) ||
  /^agent:(coder|reviewer|tester)$/.test(label) ||
  label === 'directive:skip-requirements-check' ||
  /^directive:use-model-.+-cost-(low|medium|high)$/.test(label)

/** The name the interface shows for a Squadron label (the GitHub label name stays in tooltips). */
export function labelText(label: string): string {
  if (label.startsWith('status:')) return STATUS_META[label.slice(7) as Status]?.title ?? label
  if (label.startsWith('agent:')) return AGENT[label.slice(6)] ?? label
  if (label === 'directive:skip-requirements-check') return 'Skip requirements check'
  const model = label.match(/^directive:use-model-(.+)-cost-(low|medium|high)$/)
  if (model) return `${modelName(model[1])} · ${COST[model[2]]}`
  return label
}

/** A model directive's text, from the model id and its cost tier. */
export const modelText = (model: { id: string; cost: string }) => `${modelName(model.id)} · ${COST[model.cost] ?? model.cost}`

/** Tone of a GitHub label, matching the landing page's label pills. */
export function labelTone(label: string): string {
  if (label.startsWith('status:')) return STATUS_META[label.slice(7) as Status]?.tone ?? 'neutral'
  if (label.startsWith('directive:')) return 'directive'
  if (label.startsWith('agent:')) return 'agent'
  return 'neutral'
}

export function timeAgo(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return `${d} d ago`
}

export function duration(sec: number): string {
  if (sec <= 0) return 'running'
  const m = Math.floor(sec / 60)
  return m ? `${m}m ${sec % 60}s` : `${sec}s`
}

/** The latest Squadron comment, ignoring label events and people's comments. */
export const lastBotComment = (issue: Issue) =>
  [...issue.timeline].reverse().find((e) => e.kind !== 'event' && e.kind !== 'human')

/** The requirements check sent the issue back and nobody re-queued it yet. */
export const needsAnswers = (issue: Issue) =>
  issue.state === 'open' && !issue.status && lastBotComment(issue)?.kind === 'requirements'

/** The label a failure comment tells the user to re-apply, if the latest Squadron comment is one. */
export function retryLabel(issue: Issue): string | null {
  const last = lastBotComment(issue)
  if (issue.state !== 'open' || last?.kind !== 'failure') return null
  return last.body.match(/`((?:agent|status):[a-z-]+)`/)?.[1] ?? null
}

/** The issue waits for a person: answers to the requirements check, or a retry. */
export const needsYou = (issue: Issue) => needsAnswers(issue) || retryLabel(issue) !== null

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The few HTML entities Markdown text uses (the issue editor writes `&amp;` and `&lt;` when needed). */
const decodeEntities = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[e]!)

function inline(s: string, doc: boolean): string {
  // Code spans and backslash escapes keep their characters: set aside, put back at the end.
  const kept: string[] = []
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`
  const text = s
    .replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${escape(code)}</code>`))
    .replace(/\\([!-/:-@[-`{-~])/g, (_, char: string) => keep(escape(char)))
  let html = escape(decodeEntities(text))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s](?:[^_]*[^_\s])?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    // Underline: the issue editor writes <ins> (GitHub drops <u>).
    .replace(/&lt;(ins|u)&gt;(.+?)&lt;\/\1&gt;/g, '<ins>$2</ins>')
  // Links: in docs, relative links point to other docs and are resolved by the reader.
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) =>
    doc && !/^[a-z]+:/i.test(href)
      ? `<a href="#" data-doc-link="${href}">${label}</a>`
      : `<a href="${/^https?:/i.test(href) ? href : '#'}" target="_blank" rel="noreferrer">${label}</a>`,
  )
  return html.replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)])
}

// ---------- tables (GitHub-flavored) ----------

/** Splits a table row into cells: outer pipes optional, `\|` is a literal pipe. */
function splitRow(line: string): string[] {
  let row = line.trim()
  if (row.startsWith('|')) row = row.slice(1)
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1)
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

/** The `| --- | :-: |` line under a table header. */
const isTableSeparator = (line: string) => line.includes('-') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)
const isTableRow = (line: string) => line.includes('|') && line.trim() !== ''

function renderTable(header: string, separator: string, rows: string[], doc: boolean): string {
  const align = splitRow(separator).map((cell) =>
    cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : '',
  )
  const heads = splitRow(header)
  const attr = (i: number) => (align[i] ? ` style="text-align:${align[i]}"` : '')
  const cells = (values: string[], tag: 'th' | 'td') =>
    heads.map((_, i) => `<${tag}${attr(i)}>${inline(values[i] ?? '', doc)}</${tag}>`).join('')
  return (
    `<div class="table-wrap"><table><thead><tr>${cells(heads, 'th')}</tr></thead>` +
    `<tbody>${rows.map((row) => `<tr>${cells(splitRow(row), 'td')}</tr>`).join('')}</tbody></table></div>`
  )
}

/**
 * Minimal Markdown: headings, lists, task lists, code blocks, tables, links.
 * `doc` keeps heading levels (for documentation pages); otherwise every heading is a small
 * section title, like issue-form sections.
 */
export function renderMarkdown(md: string, options: { doc?: boolean } = {}): string {
  const doc = !!options.doc
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let code: string[] | null = null
  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  // Issue code blocks wrap long lines and number them (numbers are CSS, so they are not copied).
  const codeBlock = (lines: string[]) =>
    doc
      ? `<pre><code>${escape(lines.join('\n'))}</code></pre>`
      : `<pre class="code-lines"><code>${lines.map((l) => `<span class="line">${escape(l)}</span>`).join('')}</code></pre>`
  // HTML comments are invisible on GitHub (Squadron uses them as markers): drop them.
  const lines = md.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n/g, '\n').split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (line.startsWith('```')) {
      if (code) {
        out.push(codeBlock(code))
        code = null
      } else {
        closeList()
        code = []
      }
      continue
    }
    if (code) {
      code.push(line)
      continue
    }
    // A table: a header row, then a separator row, then rows until a blank or non-row line.
    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      closeList()
      const rows: string[] = []
      let next = index + 2
      while (next < lines.length && isTableRow(lines[next]) && !lines[next].startsWith('```')) rows.push(lines[next++])
      out.push(renderTable(line, lines[index + 1], rows, doc))
      index = next - 1
      continue
    }
    let m: RegExpMatchArray | null
    if ((m = line.match(/^(#{1,6})\s+(.*)/))) {
      closeList()
      const level = doc ? Math.min(m[1].length + 1, 4) : 4
      out.push(`<h${level}>${inline(m[2], doc)}</h${level}>`)
    } else if ((m = line.match(/^- \[( |x)\] (.*)/))) {
      if (list !== 'ul') { closeList(); out.push('<ul class="tasks">'); list = 'ul' }
      out.push(`<li><input type="checkbox" disabled ${m[1] === 'x' ? 'checked' : ''}/> ${inline(m[2], doc)}</li>`)
    } else if ((m = line.match(/^- (.*)/))) {
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul' }
      out.push(`<li>${inline(m[1], doc)}</li>`)
    } else if ((m = line.match(/^\d+\. (.*)/))) {
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol' }
      out.push(`<li>${inline(m[1], doc)}</li>`)
    } else if ((m = line.match(/^>\s?(.*)/))) {
      // A quote: this line and the next `>` lines.
      closeList()
      const quoted = [m[1]]
      while (index + 1 < lines.length && /^>/.test(lines[index + 1])) quoted.push(lines[++index].replace(/^>\s?/, ''))
      out.push(`<blockquote>${quoted.filter((q) => q.trim()).map((q) => `<p>${inline(q, doc)}</p>`).join('')}</blockquote>`)
    } else if (line.trim() === '') {
      closeList()
    } else {
      closeList()
      out.push(`<p>${inline(line, doc)}</p>`)
    }
  }
  closeList()
  if (code) out.push(codeBlock(code))
  return out.join('')
}

// ---------- documentation search ----------

/** Lowercase and strip accents, so "creme" finds "crème". */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export const searchTerms = (query: string) => fold(query).split(/\s+/).filter((t) => t.length > 1)

export interface DocHit {
  path: string
  title: string
  score: number
  /** Matching lines, with the terms wrapped in <mark> (HTML-escaped). */
  snippets: string[]
}

/** Wraps the search terms in <mark> in plain text, escaping the rest. */
export function markText(text: string, terms: string[]): string {
  if (!terms.length) return escape(text)
  const folded = fold(text)
  const ranges: [number, number][] = []
  for (const term of terms) {
    let i = folded.indexOf(term)
    while (i !== -1) {
      ranges.push([i, i + term.length])
      i = folded.indexOf(term, i + term.length)
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  let html = ''
  let pos = 0
  for (const [a, b] of ranges) {
    if (a < pos) continue
    html += `${escape(text.slice(pos, a))}<mark>${escape(text.slice(a, b))}</mark>`
    pos = b
  }
  return html + escape(text.slice(pos))
}

/**
 * Full-text search: every term must appear in the document (title, path, or content).
 * Title and path matches rank first, then the number of matches.
 */
export function searchDocs(docs: { path: string; content: string }[], query: string, titleOf: (d: { path: string; content: string }) => string): DocHit[] {
  const terms = searchTerms(query)
  if (!terms.length) return []
  const hits: DocHit[] = []
  for (const doc of docs) {
    const title = titleOf(doc)
    const haystack = fold(`${title}\n${doc.path}\n${doc.content}`)
    if (!terms.every((t) => haystack.includes(t))) continue
    let score = 0
    for (const t of terms) {
      if (fold(title).includes(t)) score += 20
      if (fold(doc.path).includes(t)) score += 5
      score += haystack.split(t).length - 1
    }
    const snippets = doc.content
      .split('\n')
      .filter((line) => !isTableSeparator(line))
      .map((line) =>
        (line.trim().startsWith('|') ? splitRow(line).filter(Boolean).join(' · ') : line)
          .replace(/^#+\s+|^- (\[.\] )?|^\d+\. /, '')
          .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/[`*]/g, '')
          .trim(),
      )
      .filter((line) => line && terms.some((t) => fold(line).includes(t)))
      .slice(0, 3)
      .map((line) => markText(line.length > 160 ? `${line.slice(0, 157)}…` : line, terms))
    hits.push({ path: doc.path, title, score, snippets })
  }
  return hits.sort((a, b) => b.score - a.score)
}

/** Wraps the search terms in <mark> inside rendered HTML, without touching tags or code blocks' markup. */
export function highlightHtml(html: string, terms: string[]): string {
  if (!terms.length) return html
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) return part
      // Text nodes are already escaped: unescape, mark, re-escape.
      const text = part.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
      return markText(text, terms)
    })
    .join('')
}

/** Resolves a relative link from one doc to another (docs/a/b.md + ../c.md → docs/c.md). */
export function resolveDocPath(from: string, href: string): string {
  const parts = from.split('/').slice(0, -1)
  for (const segment of href.split('#')[0].split('/')) {
    if (segment === '..') parts.pop()
    else if (segment && segment !== '.') parts.push(segment)
  }
  return parts.join('/')
}
