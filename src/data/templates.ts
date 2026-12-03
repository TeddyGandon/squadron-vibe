import type { IssueTemplate, TemplateId } from '../types'

// Mirrors .github/ISSUE_TEMPLATE/*.yml in the Squadron template (the forms every Squadron
// repository gets from the update workflow).
export const templates: IssueTemplate[] = [
  {
    id: 'feature',
    name: 'Feature',
    description: 'Propose a new feature or user-facing improvement.',
    titlePrefix: '[Feature]: ',
    fields: [
      {
        id: 'problem',
        label: 'Problem or opportunity',
        description: 'Who is affected, and what problem or opportunity should this feature address?',
        placeholder: 'As a..., I need..., so that...',
        required: true,
      },
      {
        id: 'proposed_behavior',
        label: 'Proposed behavior',
        description: "Explain what the product should do from the user's perspective.",
        required: true,
      },
      {
        id: 'acceptance_criteria',
        label: 'Acceptance criteria',
        description: 'List observable outcomes that define when this feature is complete.',
        placeholder:
          '- [ ] Given ..., when ..., then ...\n- [ ] Relevant documentation is updated when behavior or usage changes.',
        required: true,
      },
      {
        id: 'scope',
        label: 'Scope and constraints',
        description: 'Note important limitations, dependencies, or out-of-scope behavior.',
        required: false,
      },
      {
        id: 'context',
        label: 'Additional context',
        description:
          'Add examples, screenshots, or related links if useful. Reference mockups committed to the repository by their path; the agents build the UI to match.',
        required: false,
      },
    ],
  },
  {
    id: 'technical',
    name: 'Technical task',
    description: 'Propose engineering work, maintenance, or an infrastructure change.',
    titlePrefix: '[Technical]: ',
    fields: [
      {
        id: 'objective',
        label: 'Objective',
        description: 'What technical outcome should this task deliver?',
        required: true,
      },
      {
        id: 'context',
        label: 'Context and motivation',
        description: 'Explain why this work is needed and include relevant system context.',
        required: true,
      },
      {
        id: 'approach',
        label: 'Constraints or proposed approach',
        description: 'Note required technologies, compatibility needs, or approaches to avoid.',
        required: false,
      },
      {
        id: 'acceptance_criteria',
        label: 'Acceptance criteria',
        description:
          'List verifiable outcomes, including required tests and documentation updates where applicable.',
        placeholder: '- [ ] ...\n- [ ] Relevant documentation is updated when behavior or operation changes.',
        required: true,
      },
      {
        id: 'references',
        label: 'References',
        description: 'Add related issues, designs, logs, or technical references.',
        required: false,
      },
    ],
  },
  {
    id: 'bug',
    name: 'Bug report',
    description: 'Report incorrect or unexpected product behavior.',
    titlePrefix: '[Bug]: ',
    fields: [
      { id: 'summary', label: 'Bug summary', description: 'What is going wrong?', required: true },
      {
        id: 'actual',
        label: 'Actual behavior',
        description: 'What happened? Include exact errors if available.',
        required: true,
      },
      {
        id: 'expected',
        label: 'Expected behavior',
        description: 'What should have happened instead?',
        required: true,
      },
      {
        id: 'steps',
        label: 'Steps to reproduce',
        description: 'Provide the smallest reliable sequence that reproduces the issue.',
        required: true,
      },
      {
        id: 'environment',
        label: 'Environment',
        description: 'Include relevant OS, browser, runtime, version, or configuration details.',
        required: false,
      },
      {
        id: 'acceptance_criteria',
        label: 'Fix acceptance criteria',
        description: 'Describe how the fix can be verified and what regression coverage is needed.',
        placeholder:
          '- [ ] The reported behavior is corrected.\n- [ ] A regression test covers the failure.\n- [ ] Relevant documentation is updated if behavior or usage changes.',
        required: true,
      },
      {
        id: 'logs',
        label: 'Logs or screenshots',
        description: 'Add useful error output, screenshots, or other diagnostic details.',
        required: false,
      },
    ],
  },
]

/** Free text, for issues that were not written with one of Squadron's issue forms. */
export const otherTemplate: IssueTemplate = {
  id: 'other',
  name: 'Other',
  description: 'An issue written without one of the Squadron issue forms.',
  titlePrefix: '',
  fields: [{ id: 'description', label: 'Description', description: 'The issue body, as Markdown.', required: false }],
}

export const templateById = (id: TemplateId) => (id === 'other' ? otherTemplate : templates.find((t) => t.id === id)!)

/** The form an issue was written with, from the prefix the issue forms put in the title. */
export function templateFromTitle(title: string): TemplateId {
  return templates.find((t) => title.startsWith(t.titlePrefix.trim()))?.id ?? 'other'
}

/**
 * Reads an issue-form body back into field values (the reverse of buildBody), so an existing
 * issue can be edited with its creation form. Sections that match no field, or a body without
 * sections, go to the first field so nothing is lost.
 */
export function parseBody(template: IssueTemplate, body: string): Record<string, string> {
  if (template.id === 'other') return { description: body }
  const values: Record<string, string> = {}
  const byLabel = new Map(template.fields.map((f) => [f.label.toLowerCase(), f.id]))
  const extra: string[] = []
  let current: string | null = null
  let lines: string[] = []
  const flush = () => {
    const text = lines.join('\n').trim()
    const value = text === '_No response_' ? '' : text
    if (current) values[current] = value
    else if (value) extra.push(value)
    lines = []
  }
  for (const line of body.split('\n')) {
    const heading = line.match(/^###\s+(.*)$/)
    if (heading) {
      flush()
      current = byLabel.get(heading[1].trim().toLowerCase()) ?? null
      if (!current) lines.push(line)
    } else {
      lines.push(line)
    }
  }
  flush()
  if (extra.length) {
    const first = template.fields[0].id
    values[first] = [values[first], ...extra].filter(Boolean).join('\n\n')
  }
  return values
}

/** Builds an issue body the way GitHub issue forms do: one `### Label` section per field. */
export function buildBody(template: IssueTemplate, values: Record<string, string>): string {
  if (template.id === 'other') return values.description ?? ''
  return template.fields
    .map((field) => `### ${field.label}\n\n${values[field.id]?.trim() || '_No response_'}`)
    .join('\n\n')
}
