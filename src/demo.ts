import { computeAiUnits, type StatusAdded } from './aiUnits'
import { buildBody, templateById, templateFromTitle } from './data/templates'
import type { Commit, Doc, Issue, Model, Project, PullRequest, Run, Status, TimelineEntry } from './types'

// Demo mode (`?demo` in the URL): a fake repository, built in memory, for screenshots and
// presentations. Nothing is loaded from or sent to GitHub, and nothing is stored in this browser.

export const DEMO = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo')

const OWNER = 'acme'
const NAME = 'pantry'
const REPO_URL = `https://github.com/${OWNER}/${NAME}`

const MIN = 60_000
const DAY = 24 * 60 * MIN
/** A moment `minutes` ago. */
const ago = (minutes: number) => Date.now() - minutes * MIN
/** `days` days ago at hh:mm (clamped to the past). */
function on(days: number, hh: number, mm: number) {
  const date = new Date(Date.now() - days * DAY)
  date.setHours(hh, mm, 0, 0)
  return Math.min(date.getTime(), Date.now() - 5 * MIN)
}

const MODELS: Model[] = [
  { id: 'gpt-5.6-luna', cost: 'low' },
  { id: 'claude-haiku-5.5', cost: 'low' },
  { id: 'claude-haiku-4.5', cost: 'medium' },
  { id: 'claude-sonnet-5', cost: 'high' },
  { id: 'claude-sonnet-4.6', cost: 'high' },
]

let nextId = 1000
const entry = (kind: TimelineEntry['kind'], at: number, body: string, onPullRequest?: number): TimelineEntry => ({
  id: nextId++,
  kind,
  at,
  body,
  onPullRequest,
  url: kind === 'event' ? undefined : `${REPO_URL}/issues/${onPullRequest ?? 0}#issuecomment-${nextId}`,
})
const event = (at: number, body: string) => entry('event', at, body)

const queuedNotice = (holder: number, position: number) =>
  `Squadron queued this issue: #${holder} holds the pipeline. It is number ${position} in the queue and starts automatically when the pipeline is free.\n\n<!-- squadron-queued -->`

function form(id: 'feature' | 'technical' | 'bug', values: Record<string, string>) {
  return buildBody(templateById(id), values)
}

interface Spec {
  number: number
  title: string
  body: string
  status: Status | null
  state?: 'open' | 'closed'
  createdAt: number
  updatedAt: number
  skipCheck?: boolean
  model?: string
  pr?: Omit<PullRequest, 'url' | 'branch' | 'headSha'> & { headSha?: string }
  timeline?: TimelineEntry[]
  runs?: Omit<Run, 'url' | 'id'>[]
  /** Status labels added by Squadron (the agent steps behind the AI Units). */
  history?: StatusAdded[]
}

function issue(spec: Spec): Issue {
  return {
    number: spec.number,
    title: spec.title,
    body: spec.body,
    template: templateFromTitle(spec.title),
    state: spec.state ?? (spec.status === 'done' ? 'closed' : 'open'),
    status: spec.status,
    skipCheck: !!spec.skipCheck,
    model: spec.model ?? null,
    otherLabels: [],
    createdAt: spec.createdAt,
    updatedAt: spec.updatedAt,
    url: `${REPO_URL}/issues/${spec.number}`,
    pr: spec.pr
      ? {
          ...spec.pr,
          branch: `squadron/issue-${spec.number}`,
          headSha: spec.pr.headSha ?? fakeSha(spec.number * 7),
          url: `${REPO_URL}/pull/${spec.pr.number}`,
        }
      : null,
    timeline: (spec.timeline ?? []).sort((a, b) => a.at - b.at),
    runs: (spec.runs ?? []).map((r) => ({ ...r, id: nextId++, url: `${REPO_URL}/actions/runs/${nextId}` })),
    aiUnits: computeAiUnits(spec.history ?? [], { status: spec.status, model: spec.model ?? null }, MODELS),
  }
}

function fakeSha(seed: number): string {
  let x = (seed * 2654435761) >>> 0
  let out = ''
  while (out.length < 40) {
    x = (x * 1103515245 + 12345) >>> 0
    out += x.toString(16).padStart(8, '0')
  }
  return out.slice(0, 40)
}

// ---------- agent steps ----------

/** Minutes each step takes, for spacing the demo's label history. */
const STEP_MINUTES: Record<string, [Status, number]> = {
  R: ['refinement', 11],
  C: ['in-progress', 38],
  V: ['review', 14],
  T: ['testing', 24],
}
/**
 * A status label history from a path of steps, starting at `start`: R refinement, C coding
 * (In Progress), V review, T testing. "RCVCVT" is a review rejection and one fix round.
 */
function steps(start: number, path: string): StatusAdded[] {
  let at = start
  return [...path].map((code) => {
    const [status, minutes] = STEP_MINUTES[code]
    const added = { status, at }
    at += (minutes + 3) * MIN
    return added
  })
}
/** When the last step of a path ends (the merge). */
const pathEnd = (start: number, path: string) => start + [...path].reduce((sum, code) => sum + (STEP_MINUTES[code][1] + 3) * MIN, 0)

// ---------- issues ----------

function issues(): Issue[] {
  const list: Issue[] = []

  // In progress: the coder fixes the reviewer's findings on its pull request.
  list.push(
    issue({
      number: 48,
      title: '[Feature]: Export the weekly meal plan as a PDF',
      status: 'in-progress',
      model: 'claude-sonnet-5',
      createdAt: on(4, 10, 12),
      updatedAt: ago(3),
      body: form('feature', {
        problem: 'As a home cook, I need to print my weekly meal plan and stick it on the fridge, so that the whole household knows what is for dinner without opening the app.',
        proposed_behavior: 'An **Export as PDF** button on the meal plan page downloads an A4 page with one column per day (breakfast, lunch, dinner), the recipe names, and the prep time of each meal. A second page lists the shopping list grouped by aisle.',
        acceptance_criteria: [
          '- [ ] Given a meal plan with meals on at least one day, when I click **Export as PDF**, then a PDF named `meal-plan-<week>.pdf` downloads.',
          '- [ ] The first page shows the 7 days of the week, empty days included.',
          '- [ ] The second page lists the shopping list grouped by aisle, in store order.',
          '- [ ] The export works offline with the cached plan.',
          '- [ ] `docs/features/meal-plans.md` documents the export.',
        ].join('\n'),
        scope: 'Letter paper size and custom layouts are out of scope.',
        context: '- See [Meal plans](docs/features/meal-plans.md)\n- See [Shopping list](docs/features/shopping-list.md)',
      }),
      pr: { number: 50, state: 'open', agent: 'coder' },
      history: [
        { status: 'todo', at: on(4, 10, 15) },
        { status: 'refinement', at: ago(140) },
        { status: 'in-progress', at: ago(128) },
        { status: 'review', at: ago(62) },
        { status: 'in-progress', at: ago(40) },
      ],
      timeline: [
        event(on(4, 10, 15), 'Added **Queued**'),
        event(ago(140), 'Added **Refinement**'),
        event(ago(128), 'Added **In Progress**'),
        entry('squadron', ago(96), 'Squadron coder opened pull request #50 for this issue.'),
        event(ago(95), 'Added **Coder** on #50'),
        event(ago(64), 'Added **Reviewer** on #50'),
        event(ago(62), 'Added **Review**'),
        entry(
          'review',
          ago(41),
          [
            '## Squadron automated review',
            '',
            '**Validated:** false',
            '',
            'The PDF export works and is documented, but empty days are skipped instead of being shown, and the shopping list page ignores the store order the issue asks for.',
            '',
            '### Findings',
            '- [blocking] src/export/mealPlanPdf.ts:58: days without meals are filtered out; the acceptance criteria require the 7 days of the week, empty days included.',
            '- [blocking] src/export/shoppingPage.ts:22: aisles are sorted alphabetically instead of with `sortByStoreLayout()` from `src/shopping/aisles.ts`.',
            '- [minor] docs/features/meal-plans.md:41: mention that the export also works offline.',
          ].join('\n'),
          50,
        ),
        event(ago(40), 'Added **In Progress**'),
        event(ago(40), 'Added **Coder** on #50'),
      ],
      runs: [
        { name: 'Squadron', status: 'completed', conclusion: 'success', at: ago(140), durationSec: 9 * 60 + 12 },
        { name: 'Squadron', status: 'completed', conclusion: 'success', at: ago(64), durationSec: 6 * 60 + 41 },
        { name: 'Squadron', status: 'in_progress', conclusion: null, at: ago(39), durationSec: 0 },
      ],
    }),
  )

  // Queued, oldest first.
  list.push(
    issue({
      number: 49,
      title: '[Bug]: Shopping list duplicates ingredients written with different units',
      status: 'todo',
      createdAt: on(3, 16, 40),
      updatedAt: ago(52),
      body: form('bug', {
        summary: 'The shopping list shows the same ingredient twice when two recipes use different units.',
        actual: 'A plan with a pancake recipe (`250 g flour`) and a bread recipe (`2 cups flour`) shows two "flour" lines.',
        expected: 'One "flour" line with the quantities converted and added up: `~ 500 g flour`.',
        steps: '1. Add "Fluffy pancakes" and "Country bread" to the same week.\n2. Open the shopping list.',
        environment: 'Web app, production, Chrome 141 and Safari 19.',
        acceptance_criteria: '- [ ] The reported behavior is corrected.\n- [ ] A regression test covers grams, cups and tablespoons.\n- [ ] `docs/features/shopping-list.md` explains how units are merged.',
      }),
      timeline: [event(ago(55), 'Added **Queued**'), entry('queued', ago(53), queuedNotice(48, 1))],
    }),
  )
  list.push(
    issue({
      number: 51,
      title: '[Technical]: Move recipe photo uploads to signed URLs',
      status: 'todo',
      skipCheck: true,
      model: 'gpt-5.6-luna',
      createdAt: on(2, 9, 5),
      updatedAt: ago(21),
      body: form('technical', {
        objective: 'Recipe photos are uploaded straight to the object storage with a signed URL instead of going through the API server.',
        context: 'Uploads through the API time out for photos over 8 MB and block a worker for the whole upload.',
        approach: 'Use the storage SDK already in `package.json`. URLs expire after 10 minutes.',
        acceptance_criteria: '- [ ] `POST /api/uploads` returns a signed URL and the final photo URL.\n- [ ] The recipe form uploads with it and shows the progress.\n- [ ] `docs/api/recipes.md` documents the endpoint.',
      }),
      timeline: [event(ago(24), 'Added **Queued**'), entry('queued', ago(22), queuedNotice(48, 2))],
    }),
  )

  // Backlog: the requirements check sent this one back (the issue being edited in the screenshots).
  list.push(
    issue({
      number: 52,
      title: '[Feature]: Dietary filters in the recipe search',
      status: null,
      createdAt: on(1, 14, 2),
      updatedAt: ago(180),
      history: [
        { status: 'todo', at: ago(230) },
        { status: 'refinement', at: ago(200) },
      ],
      body: form('feature', {
        problem: 'As a cook with guests who are vegetarian or gluten-free, I need to find recipes that suit everyone, so that I do not have to open every recipe to check its ingredients.',
        proposed_behavior: 'The recipe search gets a **Diet** filter with chips above the results. Selecting chips only shows the recipes that match.',
        acceptance_criteria: '- [ ] Given I select a diet, when the results refresh, then only matching recipes are shown.\n- [ ] The selected filters are kept in the URL.',
        scope: '',
        context: '- See [Recipe search](docs/features/search.md)',
      }),
      timeline: [
        event(ago(230), 'Added **Queued**'),
        entry('queued', ago(229), queuedNotice(47, 1)),
        event(ago(200), 'Added **Refinement**'),
        entry(
          'requirements',
          ago(181),
          [
            '## Squadron requirements check',
            '',
            'The coder did not start: the issue is missing requirements needed to implement and test it without guessing.',
            '',
            'The filter itself is clear, but the list of diets, how several diets combine, and where a recipe gets its diets from are not.',
            '',
            '### Missing requirements',
            '1. **Diets:** Which diets should the filter offer?',
            '   _Why:_ The tester needs the exact list of chips to check.',
            '2. **Combining filters:** When two diets are selected, should a recipe match both (AND) or either (OR)?',
            '   _Why:_ Both are reasonable and give different results.',
            '3. **Recipe data:** Recipes have no diet field today (see `docs/features/search.md`). Should diets be computed from the ingredients, or entered by the recipe author?',
            '   _Why:_ This decides whether the work includes a data migration.',
            '',
            '### Next step',
            'Answer these points **in the issue title or body** (the coder and tester only read those, not comments), then add `status:todo` again to queue the issue for the coder.',
          ].join('\n'),
        ),
        event(ago(180), 'Removed **Refinement**'),
      ],
    }),
  )
  list.push(
    issue({
      number: 53,
      title: '[Feature]: Cooking mode keeps the screen awake',
      status: null,
      createdAt: on(1, 18, 20),
      updatedAt: ago(9 * 60),
      body: form('feature', {
        problem: 'As a cook following a recipe step by step, I need the screen to stay on, so that I do not unlock my phone with floury hands.',
        proposed_behavior: 'Cooking mode requests a screen wake lock while it is open.',
        acceptance_criteria: '- [ ] The screen stays on while cooking mode is open.\n- [ ] The wake lock is released when leaving cooking mode.',
      }),
    }),
  )
  list.push(
    issue({
      number: 54,
      title: '[Bug]: Timer notification shows the wrong recipe name',
      status: null,
      createdAt: on(0, 8, 30),
      updatedAt: ago(70),
      model: 'claude-haiku-5.5',
      body: form('bug', {
        summary: 'With two timers running, the notification names the recipe of the first timer for both.',
        actual: '"Pasta sauce: time is up" for the rice timer.',
        expected: '"Basmati rice: time is up".',
        steps: '1. Start a timer in "Pasta sauce".\n2. Start a timer in "Basmati rice".\n3. Wait for the rice timer.',
        acceptance_criteria: '- [ ] Each notification names its own recipe.\n- [ ] A regression test covers two timers.',
        logs: [
          '```',
          '[timers] scheduled id=t_81f2 recipe="Pasta sauce" in=900s',
          '[timers] scheduled id=t_c09a recipe="Basmati rice" in=720s',
          '[notify] fired id=t_c09a title="Pasta sauce: time is up" body="Your timer for Pasta sauce is done. Open the recipe to see the next step." tag=timer channel=cooking',
          "TypeError: Cannot read properties of undefined (reading 'recipeName') at TimerStore.lookup (src/app/timers/store.ts:42:31) at NotificationService.fire (src/app/notify/service.ts:88:17)",
          '```',
        ].join('\n'),
      }),
    }),
  )
  list.push(
    issue({
      number: 55,
      title: '[Technical]: Rate limit the public recipes API',
      status: null,
      createdAt: on(2, 11, 45),
      updatedAt: ago(26 * 60),
      body: form('technical', {
        objective: 'Limit `GET /api/public/recipes` to 60 requests per minute per IP.',
        context: 'A scraper sent 40k requests last week and slowed the app down for everyone.',
        acceptance_criteria: '- [ ] Over the limit, the API answers 429 with a `Retry-After` header.\n- [ ] `docs/api/authentication.md` documents the limit.',
      }),
    }),
  )
  list.push(
    issue({
      number: 56,
      title: '[Feature]: Import a recipe from a photo of a cookbook page',
      status: null,
      createdAt: on(0, 9, 10),
      updatedAt: ago(35),
      body: form('feature', {
        problem: 'As a cook with a shelf of cookbooks, I need to add a printed recipe without typing it.',
        proposed_behavior: 'Take or upload a photo; the app fills the recipe form with the title, ingredients and steps for review.',
        acceptance_criteria: '- [ ] The form is filled from the photo and nothing is saved before I confirm.',
      }),
    }),
  )

  // Done: merged by Squadron (their squash merges are in the timeline).
  for (const { number, pr, title, start, model, path } of DONE) {
    const end = pathEnd(start, path)
    list.push(
      issue({
        number,
        title,
        status: 'done',
        model: model ?? undefined,
        skipCheck: !path.startsWith('R'),
        createdAt: start - 2 * DAY,
        updatedAt: end + 5 * MIN,
        body: form(templateFromTitle(title) as 'feature' | 'technical' | 'bug', {}),
        pr: { number: pr, state: 'merged', agent: null },
        timeline: [entry('tester-pass', end - 4 * MIN, `Squadron tester passed on commit ${fakeSha(pr).slice(0, 7)}.`, pr)],
        history: [...steps(start, path), { status: 'done', at: end }],
      }),
    )
  }
  return list
}

interface Done {
  number: number
  pr: number
  title: string
  /** When the first agent step started. */
  start: number
  /** Model directive (none: Copilot's default model). */
  model: string | null
  /** Agent steps (see `steps`). */
  path: string
}
/** Done issues, merged by Squadron: their squash merges are in the timeline. */
const DONE: Done[] = [
  { number: 47, pr: 49, title: '[Bug]: Shopping list sorts aisles alphabetically instead of by store layout', start: ago(300), model: null, path: 'RCVT' },
  { number: 45, pr: 46, title: '[Feature]: Nutrition summary per meal plan', start: on(1, 13, 10), model: 'claude-sonnet-5', path: 'RCVCVT' },
  { number: 43, pr: 44, title: '[Technical]: Cache recipe thumbnails on the CDN', start: on(1, 9, 20), model: 'gpt-5.6-luna', path: 'CVT' },
  { number: 41, pr: 42, title: '[Bug]: Recipe import fails for URLs with a query string', start: on(2, 11, 5), model: 'claude-haiku-5.5', path: 'RCVTCVT' },
  { number: 39, pr: 40, title: '[Feature]: Pantry inventory with expiry reminders', start: on(3, 10, 0), model: 'claude-sonnet-5', path: 'RRCVCVT' },
  { number: 36, pr: 38, title: '[Technical]: Add Playwright smoke tests for the meal planner', start: on(4, 13, 30), model: null, path: 'RCVT' },
  { number: 34, pr: 35, title: '[Bug]: Servings scaler rounds fractions to zero', start: on(5, 9, 40), model: 'claude-haiku-4.5', path: 'RCVT' },
  { number: 31, pr: 33, title: '[Feature]: Share a recipe with a public link', start: on(6, 14, 0), model: null, path: 'RCVCVT' },
  { number: 29, pr: 30, title: '[Bug]: Login link expires before the email arrives', start: on(8, 10, 15), model: 'claude-haiku-5.5', path: 'CVT' },
  { number: 27, pr: 28, title: '[Feature]: Weekly plan templates', start: on(9, 9, 30), model: 'claude-sonnet-5', path: 'RCVCVTCVT' },
  { number: 25, pr: 26, title: '[Technical]: Upgrade to Node 24', start: on(11, 14, 0), model: 'gpt-5.6-luna', path: 'CVT' },
  { number: 23, pr: 24, title: '[Feature]: Household size in the profile', start: on(13, 10, 45), model: null, path: 'RCVT' },
  { number: 21, pr: 22, title: '[Bug]: Duplicate recipes after an offline sync', start: on(14, 11, 20), model: 'claude-haiku-4.5', path: 'RCVTCVT' },
  { number: 19, pr: 20, title: '[Feature]: Recipe ratings and reviews', start: on(16, 9, 5), model: 'claude-sonnet-5', path: 'RRCVT' },
  { number: 17, pr: 18, title: '[Technical]: Move search indexing to a background job', start: on(19, 13, 40), model: null, path: 'RCVCVT' },
  { number: 15, pr: 16, title: '[Feature]: Metric and imperial units switch', start: on(21, 10, 0), model: 'claude-haiku-5.5', path: 'RCVT' },
  { number: 13, pr: 14, title: '[Bug]: Shopping list checkboxes reset on reload', start: on(24, 15, 10), model: 'gpt-5.6-luna', path: 'CVT' },
  { number: 11, pr: 12, title: '[Feature]: Import recipes from a URL', start: on(27, 9, 50), model: 'claude-sonnet-5', path: 'RCVCVT' },
]

// ---------- commits ----------

const PEOPLE = {
  maya: { name: 'Maya Lindqvist', login: 'mlindqvist', avatar: null },
  tom: { name: 'Tomás Ortega', login: 'tortega', avatar: null },
  ines: { name: 'Inès Durand', login: 'idurand', avatar: null },
}

function commits(): Commit[] {
  const squadron = DONE.map(({ number, pr, title, start, path }): Commit => {
    const sha = fakeSha(pr * 13)
    return {
      sha,
      title: `${title.replace(/^\[[^\]]+\]:\s*/, '')} (#${pr})`,
      at: pathEnd(start, path),
      url: `${REPO_URL}/commit/${sha}`,
      squadron: { issue: number, pullRequest: pr },
      author: null,
    }
  })
  let seed = 1
  const human = (who: keyof typeof PEOPLE, title: string, at: number): Commit => {
    const sha = fakeSha(seed++ * 31)
    return { sha, title, at, url: `${REPO_URL}/commit/${sha}`, squadron: null, author: PEOPLE[who] }
  }
  const people = [
    human('maya', 'docs: add the store layout screenshot to the shopping list page', ago(95)),
    human('tom', 'chore(deps): bump vite from 6.3.4 to 6.3.5', ago(210)),
    human('ines', 'fix: typo in the onboarding email', on(1, 16, 5)),
    human('maya', 'chore: update Squadron', on(1, 9, 2)),
    human('tom', 'ci: cache the Playwright browsers', on(2, 10, 48)),
    human('ines', 'design: new empty state for the pantry', on(3, 14, 21)),
    human('maya', 'docs: describe the meal plan sharing rules', on(3, 9, 37)),
    human('tom', 'refactor: extract the unit conversion table', on(5, 10, 31)),
    human('ines', 'feat: seasonal recipe collection for autumn', on(6, 11, 2)),
    human('maya', 'chore: update Squadron', on(12, 9, 12)),
    human('tom', 'fix: flaky timer test on CI', on(18, 16, 40)),
    human('ines', 'design: recipe card spacing', on(22, 11, 5)),
  ]
  return [...squadron, ...people].sort((a, b) => b.at - a.at)
}

// ---------- docs ----------

const DOCS: Record<string, string> = {
  'docs/README.md': `# Pantry documentation

Pantry plans your meals for the week, builds the shopping list, and keeps track of what is left in your pantry.

## Features

- [Recipe search](features/search.md): find recipes by name, ingredient, or time.
- [Meal plans](features/meal-plans.md): plan breakfast, lunch, and dinner for the week.
- [Shopping list](features/shopping-list.md): every ingredient of the week, merged and sorted by aisle.
- [Pantry inventory](features/pantry.md): what you have at home, with expiry reminders.
- [Sharing](features/sharing.md): public recipe links and shared meal plans.

## API

- [Authentication](api/authentication.md)
- [Recipes API](api/recipes.md)

## Development

- [Architecture](architecture.md)
- [Getting started](getting-started.md)
`,
  'docs/getting-started.md': `# Getting started

\`\`\`sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run test:e2e   # Playwright smoke tests
\`\`\`

Copy \`.env.example\` to \`.env\` and set \`DATABASE_URL\` and \`STORAGE_BUCKET\`. The seed script (\`npm run seed\`) adds 120 sample recipes.
`,
  'docs/architecture.md': `# Architecture

| Layer | Folder | Notes |
| --- | --- | --- |
| Web app | \`src/app\` | Vue 3, offline first (IndexedDB cache) |
| API | \`src/server\` | Fastify, REST, JSON |
| Database | \`src/db\` | PostgreSQL, migrations in \`src/db/migrations\` |
| Search | \`src/search\` | Full-text index rebuilt on every recipe change |
| Storage | \`src/storage\` | Recipe photos, signed URLs |

Recipes are the core model: a title, servings, ingredients (quantity, unit, name), steps, tags, and a prep time.
`,
  'docs/features/search.md': `# Recipe search

The search bar at the top of every page finds recipes by **title**, **ingredient**, or **tag**. Every word must match; accents and case are ignored.

## Filters

Filters sit above the results and are kept in the URL, so a search can be shared.

| Filter | Values | Field |
| --- | --- | --- |
| Time | under 15, 30, or 60 minutes | \`prepMinutes\` |
| Course | breakfast, main, dessert, snack | \`course\` |
| Tag | any tag of the recipe | \`tags\` |

There is no diet filter yet: recipes have no diet field. Tags such as \`vegetarian\` are free text entered by the recipe author, so they are not reliable for dietary needs.

## Ingredients

Each ingredient links to its entry in the ingredient catalog (\`src/db/ingredients\`), which knows its allergens: **gluten**, **dairy**, **egg**, **nuts**, **soy**, **fish**, and **shellfish**, and whether it is an animal product (\`animal: meat | fish | dairy | egg | none\`).

## Results

- Sorted by relevance, then by rating.
- 24 results per page, with infinite scroll.
- An empty search shows the seasonal collection.

See [Architecture](../architecture.md) for how the index is rebuilt.
`,
  'docs/features/meal-plans.md': `# Meal plans

A meal plan covers one week, Monday to Sunday, with three slots per day: breakfast, lunch, and dinner.

## Planning

- Drag a recipe from the search into a slot, or click **+** in a slot.
- Servings default to the household size set in your profile.
- **Repeat last week** copies the previous plan.

## Nutrition summary

The summary under the plan adds up calories, protein, carbs, and fat per day and for the week.

## Sharing

A plan can be shared with your household: everyone can edit it, and the [shopping list](shopping-list.md) is shared too.
`,
  'docs/features/shopping-list.md': `# Shopping list

The shopping list gathers every ingredient of the week's [meal plan](meal-plans.md).

## Merging ingredients

Ingredients with the same catalog entry are merged into one line. Quantities are added up when their units can be converted:

| From | To | Rule |
| --- | --- | --- |
| \`g\`, \`kg\` | grams | weight |
| \`ml\`, \`l\` | milliliters | volume |
| \`cup\`, \`tbsp\`, \`tsp\` | milliliters | volume, then grams with the ingredient density |

Units that cannot be converted (for example \`1 pinch\`) stay on their own line.

## Store layout

Lines are grouped by aisle and sorted in the order of your store's layout (Settings → Store). Without a layout, the default order is produce, bakery, dairy, meat and fish, dry goods, frozen.

## Pantry

Ingredients you already have in your [pantry](pantry.md) are shown crossed out, with the quantity left.
`,
  'docs/features/pantry.md': `# Pantry inventory

Keep track of what you have at home. Each item has a quantity and an optional expiry date.

- Items expiring within 3 days are highlighted and sent in the morning notification.
- Cooking a planned meal subtracts its ingredients from the pantry.
`,
  'docs/features/sharing.md': `# Sharing

- **Public recipe links**: anyone with the link can view the recipe, without an account.
- **Shared meal plans**: invite members of your household by email.
`,
  'docs/api/authentication.md': `# Authentication

The API uses bearer tokens. Create one in Settings → API tokens.

\`\`\`http
GET /api/recipes
Authorization: Bearer <token>
\`\`\`

Public endpoints (\`/api/public/*\`) need no token.
`,
  'docs/api/recipes.md': `# Recipes API

| Method | Path | Description |
| --- | --- | --- |
| GET | \`/api/recipes\` | Search recipes (\`q\`, \`tag\`, \`course\`, \`maxMinutes\`) |
| GET | \`/api/recipes/:id\` | One recipe |
| POST | \`/api/recipes\` | Create a recipe |
| PATCH | \`/api/recipes/:id\` | Update a recipe |
| GET | \`/api/public/recipes/:slug\` | A shared recipe, no token |
`,
}

function docs(): Doc[] {
  return Object.entries(DOCS)
    .map(([path, content]) => ({ path, content, sha: fakeSha(path.length * 97) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** The demo repository, fully loaded. */
export function demoProject(): Project {
  const head = fakeSha(4242)
  return {
    id: `${OWNER}/${NAME}`,
    owner: OWNER,
    name: NAME,
    token: '',
    remember: false,
    defaultBranch: 'main',
    url: REPO_URL,
    models: MODELS,
    issues: issues(),
    commits: commits(),
    docs: docs(),
    docsSync: { head, checkedAt: Date.now() },
    commitsSync: { head, checkedAt: Date.now() },
    setupMissing: false,
    sync: { state: 'ready', error: null, at: ago(0.3) },
  }
}

