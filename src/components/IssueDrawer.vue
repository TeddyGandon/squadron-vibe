<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  addComment,
  addToQueue,
  closeIssue,
  holder,
  isActive,
  issueRef,
  offline,
  isLocked,
  lockReason,
  labelsOf,
  openEditor,
  project,
  queue,
  reapply,
  removeFromQueue,
  reopenIssue,
  state,
} from '../store'
import type { Issue } from '../types'
import { STATUS_META, duration, labelText, labelTone, modelText, needsAnswers, renderMarkdown, retryLabel, timeAgo } from '../utils'
import AiUnitsCard from './AiUnitsCard.vue'
import ArtifactsPanel from './ArtifactsPanel.vue'
import SquadronComment from './SquadronComment.vue'

// Read-only overview: every change to the issue itself goes through the full-screen editor.
const props = defineProps<{ issue: Issue }>()

const KIND = { feature: 'Feature', technical: 'Technical task', bug: 'Bug report', other: 'Issue' } as const
const tab = ref<'overview' | 'activity' | 'runs'>('overview')
const reply = ref('')
const showEarlier = ref(false)

watch(
  () => props.issue.number,
  () => {
    reply.value = ''
    showEarlier.value = false
  },
)

const title = computed(() => props.issue.title.replace(/^\[[^\]]+\]:\s*/, ''))
const labels = computed(() => labelsOf(props.issue))
const retry = computed(() => retryLabel(props.issue))
const answers = computed(() => needsAnswers(props.issue))
const position = computed(() => queue.value.findIndex((i) => i.number === props.issue.number))
const model = computed(() => project.value.models.find((m) => m.id === props.issue.model) ?? null)
const locked = computed(() => isLocked(props.issue))
const lock = computed(() => lockReason(props.issue))
const timeline = computed(() => [...props.issue.timeline].reverse())
const runs = computed(() => [...props.issue.runs].reverse())
/** Squadron's comments (requirements check, reviews, tester results, failures, queue notices), newest first. */
const squadronComments = computed(() => timeline.value.filter((e) => e.kind !== 'event' && e.kind !== 'human'))

/** True while a GitHub call started here is running: buttons wait for it. */
const busy = ref(false)
async function perform(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
  } finally {
    busy.value = false
  }
}

async function send() {
  const body = reply.value.trim()
  if (!body) return
  await perform(() => addComment(props.issue, body))
  reply.value = ''
}

function runTone(conclusion: string | null) {
  if (conclusion === null) return 'amber'
  if (conclusion === 'success') return 'mint'
  if (conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure') return 'rose'
  return 'neutral'
}
</script>

<template>
  <aside class="drawer glass" :aria-label="`Issue #${issue.number}`">
    <header class="drawer__head">
      <div class="drawer__heading">
        <p class="kicker">{{ issueRef(issue) }} · {{ issue.template ? KIND[issue.template] : 'Issue' }} · {{ issue.state }}</p>
        <h2>
          <a v-if="issue.number > 0" class="title-link" :href="issue.url" target="_blank" rel="noreferrer" title="Open on GitHub">{{ title }}</a>
          <template v-else>{{ title }}</template>
        </h2>
        <p class="drawer__meta">
          opened {{ timeAgo(issue.createdAt) }} · updated {{ timeAgo(issue.updatedAt) }}
        </p>
      </div>
      <button
        class="button button--small button--sky"
        type="button"
        v-if="!locked"
        :title="lock ? `${lock.title} ${lock.detail}` : 'Edit the issue in the full-screen form'"
        @click="openEditor(issue)"
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M11.01 1.68a1.75 1.75 0 0 1 2.48 0l.83.83a1.75 1.75 0 0 1 0 2.48l-8.3 8.3a1.75 1.75 0 0 1-.8.46l-2.92.73a.75.75 0 0 1-.91-.91l.73-2.92c.08-.3.24-.58.46-.8Zm1.42 1.06a.25.25 0 0 0-.36 0l-1.06 1.07 1.18 1.18 1.07-1.06a.25.25 0 0 0 0-.36ZM11.13 6.05 9.95 4.87 3.83 10.99a.25.25 0 0 0-.07.12l-.43 1.71 1.71-.43a.25.25 0 0 0 .12-.07Z" /></svg>
        Edit
      </button>
      <button v-else class="button button--small" type="button" :disabled="busy" @click="perform(() => reopenIssue(issue))">Reopen</button>
      <button class="icon-button" type="button" aria-label="Close" @click="state.selected = null">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" /></svg>
      </button>
    </header>

    <div class="drawer__labels">
      <span v-for="label in labels" :key="label" class="label" :class="`tone-${labelTone(label)}`" :title="`GitHub label ${label}`">{{ labelText(label) }}</span>
      <span v-if="!labels.length" class="muted small">No labels</span>
    </div>

    <!-- Pipeline actions (not edits): what a person can trigger through the API at this point. -->
    <div class="actions">
      <template v-if="issue.state === 'open'">
        <button v-if="!issue.status" class="button button--primary button--small" type="button" :disabled="busy || offline || issue.number < 0" :title="offline ? 'Queueing needs a connection to GitHub' : issue.number < 0 ? 'Available once the issue is sent to GitHub' : undefined" @click="perform(() => addToQueue(issue))">
          {{ answers ? 'Re-queue' : 'Add to queue' }}
        </button>
        <button v-if="issue.status === 'todo'" class="button button--small" type="button" :disabled="busy || offline" :title="offline ? 'Needs a connection to GitHub' : undefined" @click="perform(() => removeFromQueue(issue))">
          Remove from queue
        </button>
        <button v-if="retry && retry !== 'status:todo'" class="button button--sky button--small" type="button" :disabled="busy || offline" :title="offline ? 'Needs a connection to GitHub' : undefined" @click="perform(() => reapply(issue, retry!))">
          Retry: {{ labelText(retry!) }}
        </button>
        <button v-if="!isActive(issue)" class="button button--small button--ghost" type="button" :disabled="busy" @click="perform(() => closeIssue(issue))">Close issue</button>
      </template>
    </div>

    <p v-if="issue.pending" class="note tone-amber">
      <b>Pending sync.</b> Changes made {{ offline ? 'offline' : 'here' }} are saved and sent to GitHub at the next sync.
    </p>
    <p v-if="issue.status === 'todo'" class="note tone-amber">
      <template v-if="holder">Waits for #{{ holder.number }}: {{ position === 0 ? 'starts next' : `${position} issue(s) ahead` }}.</template>
      <template v-else>Starts as soon as the claim runs.</template>
    </p>
    <p v-else-if="answers" class="note tone-coral">
      The requirements check sent this issue back. <b>Edit</b> the issue to answer its questions (agents only read
      the issue body, not comments), then re-queue it.
    </p>
    <p v-else-if="retry" class="note tone-rose">The last run failed. Use <b>Retry: {{ labelText(retry) }}</b> to run it again.</p>
    <p v-else-if="isActive(issue)" class="note tone-sky">
      <span class="dot dot--live" /> {{ STATUS_META[issue.status!].hint }}. This issue holds the pipeline.
    </p>
    <p v-if="lock" class="note tone-neutral lock">
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M4 4a4 4 0 0 1 8 0v2h.25c.97 0 1.75.78 1.75 1.75v5.5A1.75 1.75 0 0 1 12.25 15h-8.5A1.75 1.75 0 0 1 2 13.25v-5.5C2 6.78 2.78 6 3.75 6H4Zm6.5 2V4a2.5 2.5 0 0 0-5 0v2Z" /></svg>
      <b>{{ lock.title }}</b> {{ lock.detail }}
    </p>

    <nav class="tabs" role="tablist">
      <button v-for="t in (['overview', 'activity', 'runs'] as const)" :key="t" role="tab" type="button" :aria-selected="tab === t" class="tab" @click="tab = t">
        {{ t }}
        <span v-if="t === 'activity'" class="tab__count">{{ issue.timeline.length }}</span>
        <span v-if="t === 'runs'" class="tab__count">{{ issue.runs.length }}</span>
      </button>
    </nav>

    <div class="drawer__body">
      <!-- OVERVIEW (read-only) -->
      <template v-if="tab === 'overview'">
        <section class="panel">
          <div class="panel__head">
            <p class="kicker" style="--accent: var(--coral)">Squadron comments</p>
            <span class="small muted">{{ squadronComments.length }}</span>
          </div>
          <template v-if="squadronComments.length">
            <SquadronComment :entry="squadronComments[0]" />
            <template v-if="squadronComments.length > 1">
              <button class="button button--small button--ghost earlier" type="button" :aria-expanded="showEarlier" @click="showEarlier = !showEarlier">
                {{ showEarlier ? 'Hide' : 'Show' }} {{ squadronComments.length - 1 }} earlier
              </button>
              <template v-if="showEarlier">
                <SquadronComment v-for="e in squadronComments.slice(1)" :key="e.id" :entry="e" compact />
              </template>
            </template>
          </template>
          <p v-else class="small muted">No comment from Squadron yet.</p>
        </section>

        <section class="panel">
          <p class="kicker" style="--accent: var(--directive)">Directives</p>
          <dl class="facts">
            <div>
              <dt>Requirements check</dt>
              <dd>
                <span v-if="issue.fastTrack" class="label tone-directive">Fast track</span>
                <span v-else-if="issue.skipCheck" class="label tone-directive">Skip requirements check</span>
                <span v-else class="muted">runs</span>
              </dd>
            </div>
            <div>
              <dt>AI review</dt>
              <dd>
                <span v-if="issue.fastTrack" class="label tone-directive">Fast track</span>
                <span v-else class="muted">runs</span>
              </dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>
                <span v-if="model" class="label tone-directive">{{ modelText(model) }}</span>
                <span v-else class="muted">default</span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="panel">
          <p class="kicker">Issue body</p>
          <div v-if="issue.body" class="markdown" v-html="renderMarkdown(issue.body)" />
          <p v-else class="muted small">No description.</p>
        </section>

        <ArtifactsPanel :issue="issue" />

        <section v-if="issue.pr" class="panel">
          <p class="kicker" style="--accent: var(--violet)">Pull request</p>
          <div class="pr">
            <a class="pr__title" :href="issue.pr.url" target="_blank" rel="noreferrer"><b>#{{ issue.pr.number }}</b> {{ title }}</a>
            <span class="label" :class="issue.pr.state === 'open' ? 'tone-mint' : issue.pr.state === 'merged' ? 'tone-violet' : 'tone-rose'">{{ issue.pr.state }}</span>
          </div>
          <dl class="facts">
            <div><dt>Branch</dt><dd class="mono">{{ issue.pr.branch }}</dd></div>
            <div><dt>Head</dt><dd class="mono">{{ issue.pr.headSha.slice(0, 7) }}</dd></div>
            <div><dt>Agent</dt><dd><span v-if="issue.pr.agent" class="label tone-agent">{{ labelText(`agent:${issue.pr.agent}`) }}</span><span v-else class="muted">none</span></dd></div>
          </dl>
        </section>

        <AiUnitsCard v-if="issue.aiUnits" :units="issue.aiUnits" />
      </template>

      <!-- ACTIVITY -->
      <template v-else-if="tab === 'activity'">
        <form class="reply" @submit.prevent="send">
          <textarea v-model="reply" class="input" rows="3" placeholder="Leave a comment (agents only read the issue body)" aria-label="Comment" />
          <button class="button button--small button--sky" type="submit" :disabled="!reply.trim() || busy">Comment</button>
        </form>
        <ol class="timeline">
          <li v-for="e in timeline" :key="e.id" class="entry">
            <template v-if="e.kind === 'event'">
              <span class="entry__dot" />
              <p class="entry__event"><span v-html="renderMarkdown(e.body).replace(/^<p>|<\/p>$/g, '')" /> <span class="muted">· {{ timeAgo(e.at) }}</span></p>
            </template>
            <SquadronComment v-else :entry="e" />
          </li>
          <li v-if="!timeline.length" class="muted small">No activity yet.</li>
        </ol>
      </template>

      <!-- RUNS -->
      <template v-else>
        <p class="muted small runs-note">
          Workflow runs started by this issue (queue, requirements check, coder) and by its pull request on
          <code>squadron/issue-{{ issue.number }}</code> (reviewer, tester, fixes, merge).
        </p>
        <table v-if="runs.length" class="runs">
          <thead><tr><th>Workflow</th><th>Result</th><th>When</th><th>Took</th></tr></thead>
          <tbody>
            <tr v-for="r in runs" :key="r.id">
              <td>
                <a :href="r.url" target="_blank" rel="noreferrer">{{ r.name }}</a>
                <span v-if="r.on" class="run-on muted">{{ r.on === 'issue' ? 'issue' : issue.pr ? `pull request #${issue.pr.number}` : 'pull request' }}</span>
              </td>
              <td>
                <span class="label" :class="`tone-${runTone(r.conclusion)}`">
                  <span class="dot" :class="{ 'dot--live': !r.conclusion }" />{{ (r.conclusion ?? r.status).replace(/_/g, ' ') }}
                </span>
              </td>
              <td class="muted">{{ timeAgo(r.at) }}</td>
              <td class="mono muted">{{ duration(r.durationSec) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted small">No workflow run yet.</p>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.drawer {
  display: flex;
  flex-direction: column;
  width: min(560px, 100%);
  min-height: 0;
  margin: 12px var(--gutter) var(--gutter) 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  box-shadow: -20px 0 60px -30px color-mix(in srgb, var(--sky-mid) 50%, transparent);
  animation: slide-in 320ms var(--easing);
}
.drawer__head { display: flex; gap: 0.6rem; align-items: flex-start; padding: 1.2rem 1.3rem 0.6rem; }
.drawer__heading { flex: 1; min-width: 0; }
.drawer__heading h2 { font-size: 1.35rem; font-weight: 900; letter-spacing: -0.02em; margin: 0.35rem 0 0.3rem; }
.drawer__meta { font-size: 0.78rem; color: var(--muted); margin: 0; }
.drawer__meta b { color: var(--text); }
.drawer__labels { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0 1.3rem 0.8rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.45rem; padding: 0 1.3rem 0.8rem; }
.actions code { font-size: 0.75rem; }
.note {
  margin: 0 1.3rem 0.8rem;
  padding: 0.55rem 0.85rem;
  border-radius: 12px;
  border: 1px solid;
  font-size: 0.82rem;
  line-height: 1.45;
}
.note b { color: var(--strong); }
.note .dot { display: inline-block; margin-right: 0.35rem; vertical-align: 1px; }
.lock svg { vertical-align: -2px; margin-right: 0.3rem; }
.tabs { display: flex; gap: 0.2rem; padding: 0 1.3rem; border-bottom: 1px solid var(--line); }
.tab {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.55rem 0.8rem;
  border: none;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--muted);
  font-family: var(--mono);
  font-size: 0.72rem;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  cursor: pointer;
  margin-bottom: -1px;
}
.tab:hover { color: var(--strong); }
.tab[aria-selected='true'] { color: var(--strong); border-bottom-color: var(--sky); }
.tab__count { font-size: 0.68rem; padding: 0 0.4rem; border-radius: 999px; background: color-mix(in srgb, var(--muted) 15%, transparent); }

.drawer__body { flex: 1; overflow-y: auto; padding: 1rem 1.3rem 1.3rem; display: grid; align-content: start; gap: 0.9rem; }
.panel { display: grid; gap: 0.7rem; padding: 1rem 1.05rem; border-radius: var(--radius); border: 1px solid var(--line); background: color-mix(in srgb, var(--slate) 60%, transparent); }
.panel__head { display: flex; align-items: center; justify-content: space-between; }
.earlier { justify-self: start; }
.small { font-size: 0.8rem; }

.pr { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }
.pr__title { font-size: 0.9rem; color: var(--text); }
.pr__title:hover { color: var(--ice); }
.title-link { color: inherit; }
.title-link:hover { color: var(--ice); }
.runs-note { margin: 0; }
.run-on { display: block; font-size: 0.72rem; }
.pr__title b { color: var(--strong); }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem 1rem; margin: 0; }
.facts dt { font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); }
.facts dd { margin: 0.15rem 0 0; font-size: 0.84rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.reply { display: grid; gap: 0.5rem; justify-items: end; }
.timeline { list-style: none; margin: 0; padding: 0 0 0 0.4rem; display: grid; gap: 0.7rem; border-left: 1px solid var(--line); }
.entry { position: relative; padding-left: 1rem; }
.entry__dot { position: absolute; left: -0.78rem; top: 0.45rem; width: 9px; height: 9px; border-radius: 50%; background: var(--slate-2); border: 1px solid var(--line-strong); }
.entry__event { margin: 0; font-size: 0.8rem; color: var(--text); }
.entry__event :deep(code) { font-size: 0.72rem; }

.runs { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.runs th { text-align: left; font-family: var(--mono); font-size: 0.62rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); font-weight: 600; padding: 0 0.5rem 0.5rem; }
.runs td { padding: 0.55rem 0.5rem; border-top: 1px solid var(--line); }

@media (max-width: 860px) {
  .drawer { position: fixed; inset: 0; width: 100%; margin: 0; border: none; border-radius: 0; z-index: 30; background: var(--bg); }
}
</style>
