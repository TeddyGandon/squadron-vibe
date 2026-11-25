import type { Doc } from '../types'

export type { Doc }

/** A page's title: its first `#` heading, else its file name. */
export const docTitle = (doc: Doc) => doc.content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? doc.path.split('/').at(-1)!
