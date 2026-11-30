import { Editor, type AnyExtension, type MarkdownLexerConfiguration, type MarkdownToken } from '@tiptap/core'
import Underline from '@tiptap/extension-underline'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { Marked } from 'marked'

/**
 * A plain GitHub-flavored parser to compare Markdown with: the editor adds its own syntax to
 * the shared `marked` instance, so this one is separate.
 */
const reference = new Marked({ gfm: true, async: false })

// The rich text fields of the issue form edit Markdown: what the editor shows is formatted, and
// what it stores (and GitHub and the agents read) is Markdown.
//
// A field only opens as rich text when its Markdown survives the trip through the editor
// unchanged in meaning (`canEditRich`); otherwise it opens as Markdown, so nothing is lost.

/**
 * Underline, written as `<ins>`: GitHub drops `<u>` from issue bodies but keeps `<ins>`.
 * Reads both.
 */
const GitHubUnderline = Underline.extend({
  parseHTML() {
    return [{ tag: 'u' }, { tag: 'ins' }]
  },
  renderMarkdown(node, helpers) {
    return `<ins>${helpers.renderChildren(node)}</ins>`
  },
  markdownTokenizer: {
    name: 'underline',
    level: 'inline',
    start(src: string) {
      const match = src.match(/<(u|ins)>/i)
      return match?.index ?? -1
    },
    tokenize(src: string, _tokens: MarkdownToken[], lexer: MarkdownLexerConfiguration): MarkdownToken | undefined {
      const match = src.match(/^<(u|ins)>([\s\S]+?)<\/\1>/i)
      if (!match) return undefined
      return { type: 'underline', raw: match[0], text: match[2], tokens: lexer.inlineTokens(match[2]) }
    },
  },
})

/**
 * The editor's extensions. Headings 1, 2, 4, 5, 6: level 3 (`###`) is reserved for the issue
 * form's own sections (see parseBody), so a field never contains it.
 */
export function richExtensions(placeholder = ''): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 4, 5, 6] },
      underline: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    GitHubUnderline,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit,
    Image,
    Markdown.configure({ indentation: { style: 'space', size: 2 } }),
    Placeholder.configure({ placeholder }),
  ] as AnyExtension[]
}

/**
 * Escapes only what would change meaning, instead of every Markdown character, so the body
 * the agents read stays plain: `snake_case`, `A & B`, and `a < b` are kept as typed.
 */
function escapeText(text: string): string {
  const out = text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\')
    .replace(/&(?=#?\w+;)/g, '&amp;')
    .replace(/<(?=[A-Za-z/!?])/g, '&lt;')
    .replace(/[`*[\]]/g, '\\$&')
    .replace(/~~/g, '\\~\\~')
  // GitHub ignores underscores inside words: only the others can start emphasis.
  return out.replace(/_/g, (m, i: number, s: string) => (/[A-Za-z0-9]/.test(s[i - 1] ?? '') && /[A-Za-z0-9]/.test(s[i + 1] ?? '') ? m : '\\_'))
}

/** Uses `escapeText` for the editor's text (code keeps its characters as they are). */
export function useLightEscaping(editor: Editor) {
  const manager = editor.markdown as unknown as {
    encodeTextForMarkdown: (text: string, node: unknown, parent: unknown) => string
  } | undefined
  if (!manager) return
  const original = manager.encodeTextForMarkdown.bind(manager)
  manager.encodeTextForMarkdown = (text, node, parent) => {
    // The original returns code text unchanged: a backtick tells code from text.
    const inCode = original('`', node, parent) === '`'
    return inCode ? text : escapeText(text)
  }
}

/** Markdown as HTML, normalized to compare meaning rather than spelling. */
function meaning(markdown: string): string {
  const html = reference.parse(markdown) as string
  return html
    .replace(/<\/?p>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/ (start|class)="[^"]*"/g, '')
    .trim()
}

/** Writes a Markdown string the way the editor would after loading it. */
function roundTrip(markdown: string): string {
  // Content is set after creation: Markdown given at creation cannot use the extensions' own
  // syntax yet (checklists fail to parse).
  const editor = new Editor({ extensions: richExtensions() })
  try {
    editor.commands.setContent(markdown, { contentType: 'markdown', emitUpdate: false })
    useLightEscaping(editor)
    return editor.getMarkdown()
  } finally {
    editor.destroy()
  }
}

/** Whether a field can be edited as rich text without changing its Markdown's meaning. */
export function canEditRich(markdown: string): boolean {
  if (!markdown.trim()) return true
  try {
    return meaning(roundTrip(markdown)) === meaning(markdown)
  } catch {
    return false
  }
}
