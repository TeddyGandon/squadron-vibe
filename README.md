# Squadron Vibe

A Vue 3 app to manage the issues of repositories that use Squadron. It talks to the GitHub API directly from the browser with a token you provide: there is no server, and it never pushes code.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and build to dist/
npm run app      # build and open the desktop app (Electron)
npm run dist:win # build the portable Windows executable: release/Squadron-Vibe.exe
npm run screenshots # build and capture screenshots/*.png from the demo data
```

**Demo mode**: add `?demo` to the URL (for example `http://localhost:5173/?demo`) to open a fake repository, `acme/pantry` (`src/demo.ts`), with issues, Squadron comments, docs, and commits. Nothing is loaded from or sent to GitHub, and nothing is stored in the browser.

## Desktop app and releases

The desktop app is the same build wrapped in Electron (`electron/main.cjs`): the page has no Node access, links open in the default browser, and only one window runs at a time. Its icon is the Squadron logo (`electron/icon.png`, rendered from `public/mark.svg`). The executable is portable (no installer) and not code-signed, so Windows SmartScreen may ask for confirmation on first launch.

`.github/workflows/release.yml` publishes it: on every push to `main` (each merge), it builds the executable on a Windows runner, tags the commit `v-1`, `v-2`, `v-3`, and so on (the next number after the highest existing `v-<n>` tag), and creates a GitHub release with `Squadron-Vibe-v-<n>.exe` attached. The build gets the tag and the repository (`SQUADRON_VIBE_TAG`, `SQUADRON_VIBE_REPO`), which the app uses for its build information and update check. The tag is only created once the build succeeds. GitHub only runs workflows from the repository root's `.github/workflows`, so this applies when this folder is the root of its own repository.

## Build information and update banners

- **Build**: the options dialog's footer, and the tooltip of the Squadron Vibe logo, show the release tag and the build date and time (`v-12 · built 7 Dec 2026, 14:05`; `Development build` without a tag). They are set at build time in `vite.config.ts`.
- **Update available** (blue banner): on start and every 6 hours, the app reads the latest release of `SQUADRON_VIBE_REPO` without a token. A release build compares tag numbers (its own release is published after it is built, so dates would always call it outdated); a build without a tag compares its build date with the release date. The banner links to the release; **Dismiss** hides it until the next release. Local builds check only when `SQUADRON_VIBE_REPO` is set, and demo mode never checks.
- **Squadron is out of date** (amber banner): after a sync, the app compares the repository's Squadron files (the list that **Squadron Update** copies, read from the template's `.github/workflows/update.yml`) with the template's latest ones, by blob SHA. The template is the `repository:` named in the repository's `update.yml`, else `TeddyGandon/squadron`, and it is read with the repository's token (a fine-grained token can read public repositories). The banner names the differing files and links to the repository's **Squadron Update** workflow. The default branch is checked every 5 minutes (at once on a manual sync), and the files again when it moved, at most once an hour otherwise. A private or unreachable template shows no banner.

## Connecting a repository

With no repository set up, the app opens on an onboarding screen. Add a repository with:

- **Repository**: `owner/name` or its GitHub URL. It must use Squadron, and **Squadron Setup** must have run (it creates the `status:*` labels).
- **GitHub token**: your own [fine-grained token](https://github.com/settings/personal-access-tokens/new) for that repository, never `SQUADRON_GITHUB_TOKEN` (Squadron trusts that token's comments, for example to merge). Permissions:
  - Issues: read and write
  - Pull requests: read
  - Contents: read (read-only, so the app cannot push code)
  - Actions: read (optional, for the Runs tab)
  - Metadata: read

The token is checked against the repository before it is added. It is kept in this tab's `sessionStorage`, or in `localStorage` with **Remember on this device**, and only sent to `api.github.com`. Next to the repository picker, the key button replaces the repository's token (checked against the repository first; the current token is never shown, and an expired or revoked token can also be replaced from the load error screen), and the **−** removes the repository from the app; nothing changes on GitHub.

Labels you add with your own token trigger workflows, so queueing an issue here starts Squadron's claim exactly like adding `status:todo` on github.com.

## What it shows

- **Board**: one column per Squadron status (`status:todo` → `refinement` → `in-progress` → `review` → `testing` → `done`), plus a backlog of open issues with no status. The columns after the queue start folded; click a column to fold or unfold it (remembered in this browser). The issue holding the pipeline has an animated border; queued issues show their position in Squadron's queue (oldest first). The Backlog column can be reordered by drag and drop (or the arrow buttons on each card): the order is kept in this browser only and changes nothing on GitHub. Issues new to the backlog go last; **Reset order** goes back to most recently updated first.
- **Pipeline strip**: the issue holding the pipeline, the queue in start order, and how many issues need a person (requirements answers or a retry).
- **Issue overview** (read-only): labels, actions (queue, remove from queue, re-apply the label a failure comment names, close or reopen the issue), Squadron's comments from the issue and its pull request (requirements check, reviews, tester results, failures, queue notices; latest first), directives, the `squadron/issue-<n>` pull request, the issue body, the activity timeline (comments and label events). The app shows no person (no assignee, author, or actor) except the author of commits not made by Squadron in the Timeline, and the workflow runs on the pull request branch. **Edit** opens the editor.
- **Issue editor** (full screen): the same form for new issues and edits, built from Squadron's Feature, Technical task, and Bug report forms; an issue not written with one of them is edited as free text. The form is on the left. On the right, Squadron's comments on the issue and its pull request are on top (newest first, when editing), and the repository's docs below; on a phone they become Form, Squadron, and Docs tabs. **Reference** in the docs panel adds a link to the open page in the field edited last. The text fields are edited as formatted text and stored as Markdown: a toolbar adds bold, italic, underline (written `<ins>`, which GitHub keeps), strikethrough, inline code, titles (`####`) and subtitles (`#####`), bulleted, numbered, and checklist lists, quotes, code blocks, and links; Markdown shortcuts (`- [ ] `, `1. `, `**bold**`) work while typing. **Markdown** in a field's toolbar edits it as Markdown instead. A field opens as formatted text only when its Markdown comes back unchanged in meaning from the editor (checked on GitHub-flavored Markdown); otherwise (raw HTML such as `<details>`, sized images) it opens as Markdown, so nothing is lost. Opening an issue never changes its Markdown: only edited fields are written again. **Show Markdown**, at the end of the form, shows the whole body the agents will read, with line numbers. `Ctrl+Enter` saves, `Esc` cancels.
- **Images (issue artifacts)**: the issue editor's **Artifacts** block lists the issue's [artifacts](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/using-artifacts-with-issues) and adds images (PNG, JPEG, GIF, WebP, or SVG, up to 10 MB each), each with an artifact name and alt text. They are sent when the issue is created or saved: each image becomes an HTML artifact whose page contains the image as base64 (`embedded_html`, first line `<!-- squadron-image file="…" type="…" -->`), created through `api.github.com` with the repository's token (no other upload). Squadron's agents read these images as mockups. If an image fails, the issue is still saved and the notice says which image failed and why. Images cannot be added offline, in demo mode, or to an issue not yet sent to GitHub. The issue overview shows the same artifacts, read-only, after the issue body. Artifacts are loaded by the sync, one request per issue because GitHub has no list for a whole repository: those of open issues at every sync, those of closed issues by **Sync all** (otherwise they keep the ones cached). An issue's artifacts are also loaded again right after the app adds images to it. Issue artifacts are a GitHub preview feature (API version `2026-03-10`).
- **Runs** (issue overview tab): the workflow runs related to the issue, newest first: those started by an event on the issue (queue claim, requirements check, coder, closing) and those on its `squadron/issue-<n>` pull request branch (reviewer, tester, fixes, merge), each marked **issue** or **pull request**. A run started by an issue event is matched by its name, `Issue #<n>: <title>` (set by Squadron's `coder.yml`); older runs, named with the issue title only, are matched by title when no other issue has the same one. Runs where every job was skipped (any other label change starts one) are not shown. The sync reads the latest 200 runs of the repository (every run on **Sync all**).
- **Locked issues**: only backlog issues (no Squadron status) can be edited. Once an issue is queued (`status:todo`), worked on by an agent (`refinement`, `in-progress`, `review`, `testing`), or done, its body, title, and directives are frozen, because they are what the agents read; remove a queued issue from the queue to edit it. An issue sent back by the requirements check, or whose coder run failed before opening a pull request, loses its status and can be edited again. Closing is only refused while an agent works on the issue. The app never closes pull requests.
- **Timeline**: the latest 300 commits on the default branch, grouped by day. A commit that integrates an issue through Squadron (the squash merge of its `squadron/issue-<n>` pull request) is shown as that issue, with its pull request and no person; clicking it opens the issue. Other commits show who made them. Filter by All, Squadron, or Other commits.
- **AI Units**: a relative score of the AI work Squadron's agents spent, not a bill. Each agent step counts when its status label is added: Refinement 1, Coding 3 (each fix round after a failed review or test too), Review 2, Testing 2. The sum is multiplied by the cost tier of the issue's model directive: low ×1, medium ×2, high ×3, and ×2 without a model directive (Copilot's default model). The **AI Units** screen shows the units per day (each step counts on the day it started; chart or table) and per issue, over 7, 30, or 90 days, with the share spent on fix rounds. The issue overview ends with the issue's AI Units card: total, formula, and each step. Units are computed at each sync from the label events; a done issue's units are computed once and then kept with the cached issues (**Final**), while other issues show their units **so far**. A done issue whose label events are older than the latest 300 shows 0.
- **Monthly AI Units limit** (options): a limit of AI Units per calendar month (from the 1st to the last day, local time), for the current repository. When it is set, the pipeline strip ends with a progress bar (mint, amber from 75%, rose at the limit; it opens the AI Units screen), and the AI Units screen shows the share of the limit used after the fix rounds share.
- **Docs**: the Markdown files under the repository's `docs/` folder on the default branch, with a page tree, links between pages, and a full-text search (case and accent insensitive; every word must match).
- **Directives**: the model list comes from the repository's `.github/squadron-models.txt`.

## Labels

The app only shows Squadron's labels, by name: `status:todo` is **Queued**, `status:refinement` **Refinement**, `status:in-progress` **In Progress**, `status:review` **Review**, `status:testing` **Testing**, `status:done` **Done**, `agent:*` **Coder** / **Reviewer** / **Tester**, `directive:skip-requirements-check` **Skip requirements check**, `directive:fast-track` **Fast track**, and `directive:use-model-<model>-cost-<tier>` the model's readable name and cost (for example **Claude Sonnet 5 · high cost**). Hovering a label shows its GitHub name. Other labels are not shown.

## Options

The gear button (top bar, or top right of the onboarding screen) opens the options, in four tabs (Appearance, Sync, AI Units, Settings):

- **Theme**: Squadron (default), Dracula, or Christmas, remembered in this browser. Dracula is a darker take on the Dracula palette, and flat: no background art, gradients, glows, shadows, or blur. Christmas is holly red, pine green, and gold on a winter night, with snow falling over the app (`Snowfall.vue`; the flakes stay still when the system asks to reduce motion). Themes otherwise only redefine the CSS variables in `src/styles.css`.
- **Offline**: the **Work offline** switch (see Offline mode).
- **Sync all**: a usual sync reads only the most recent pages (500 issues and comments, 300 label events and pull requests, 300 commits). **Sync all** reloads every repository with every page, downloads the docs and commits again, loads the artifacts of every issue (closed ones included), and computes the AI Units of every issue again from its whole label history, done issues included (they are otherwise computed once and kept). It needs a connection and makes many more API calls.
- **Settings**: **Export settings** downloads a JSON file with the repositories and the preferences (theme, work offline, monthly AI Units limit, AI Units range, folded columns, timeline filter). Tokens are included unless **Include tokens** is off (the file then holds them in plain text, so keep it private). Cached data (issues, docs, timeline), pending changes, and backlog order are never exported. **Import settings…** checks a file, shows what it changes, and after a confirmation replaces the preferences (one the file does not set goes back to its default), adds its repositories that have a token, gives repositories already here the file's token, and restarts. Repositories not in the file are kept; those in the file without a token must be added again with a token. Files from earlier versions (preferences only, or a full backup) can still be imported: only their repositories and preferences are read.
- **Reset Squadron Vibe**: after a confirmation, forgets everything the app stored in this browser (repositories and tokens, the cache, pending changes, theme, folded columns, backlog order, timeline filter) and restarts on the onboarding screen. Nothing changes on GitHub.

## Offline mode

Everything synced (issues, comments, pull requests, runs, commits, docs, models) is cached in this browser (IndexedDB, never the tokens), shown at once on start, and replaced by every sync.

The app is offline when **Work offline** is on in the options, or when GitHub cannot be reached (it keeps trying every 30 seconds and when the network comes back). Offline:

- The board shows the cached data, with a banner saying when it was synced.
- New issues, edits (title, body, directives), comments, and closing or reopening are applied on screen and kept as pending changes (saved across restarts). Issues with pending changes show **Pending sync**; a new issue shows as **New** until GitHub numbers it.
- Queueing an issue is not available (nor removing it from the queue or retrying), and a new issue is never created queued. Adding a repository or changing a token also needs a connection.

Back online, the pending changes are sent in order before the next sync. A change GitHub would no longer accept (for example editing an issue that has been queued since) is reported and dropped.

The board refreshes every 30 seconds while the tab is visible (conditional requests, so unchanged data does not count against the rate limit). The sync button in the top bar shows the last refresh and reloads everything, docs included.

Deep links: `?project=owner/name&issue=42`, `&edit=42` opens the editor, `&new` the new issue form, `&add-repo` the add repository form, and `&view=docs&doc=docs/page.md&q=words` the docs with a page and a search, `&view=timeline` the timeline, and `&view=ai-units` the AI Units. Keyboard: `n` opens the new issue form, `Esc` closes the overview.

## Limits

- AI Units come from status label events: a sync reads the latest 300 label events of the repository, so the units of an issue done long ago may be incomplete or 0.
- A sync reads the 500 most recently updated issues, 300 pull requests, 500 comments, 300 label events, 100 workflow runs, and 300 commits, and up to 150 docs pages.
- Issue forms are Squadron's built-in forms; changes to `.github/ISSUE_TEMPLATE` in a repository are not read.

## Structure

- `src/github.ts`: the GitHub REST client (token, pagination, ETags, readable errors).
- `src/sync.ts`: loads a repository and turns API responses into the board's data (statuses, directives, pull requests by branch, Squadron comments by prefix, events, runs, docs, models).
- `src/store.ts`: app state, stored repositories, periodic refresh, offline mode and pending changes, and every action performed with the API.
- `src/aiUnits.ts`: the AI Units weights, multipliers, and calculation.
- `src/updates.ts`: build information, the release check, and the Squadron template comparison.
- `src/cache.ts`: the IndexedDB cache of each repository's synced data.
- `src/backup.ts`: export and import of the repositories and preferences.
- `electron/`: the desktop app's main process and icon.
- `.github/workflows/release.yml`: the Windows release pipeline.
- `src/data/templates.ts`: the issue forms, the body builder, and the parser that reads a body back into form values.
- `src/data/docs.ts`: docs page titles.
- `src/richMarkdown.ts`: the rich text fields' editor setup (Tiptap), Markdown escaping, and the round-trip check that decides whether a field can be edited as formatted text.
- `src/utils.ts`: Markdown rendering, documentation search and highlighting, status helpers.
- `src/components/`: `OnboardingView`, `AddRepoForm`, `AddRepoDialog`, `TokenDialog`, `TopBar`, `PipelineStrip`, `BoardView`, `IssueCard`, `IssueDrawer` (overview), `IssueEditor`, `ArtifactsPanel`, `RichMarkdownField`, `SquadronComment`, `DocsView`, `DocsPanel`, `TimelineView`, `AiUnitsView`, `AiUnitsCard`, `OptionsDialog`, `Snowfall`.
- `src/styles.css`: design tokens and shared components from the Squadron landing page.
