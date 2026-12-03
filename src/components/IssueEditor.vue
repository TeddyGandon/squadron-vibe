<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { buildBody, parseBody, templateById, templates } from '../data/templates'
import { addImageArtifacts, createIssue, holder, isLocked, issueRef, offline, project, state, updateIssue, type PendingImage } from '../store'
import type { Issue, TemplateId } from '../types'
import { labelText, labelTone, lastBotComment, modelText } from '../utils'
import ArtifactsPanel from './ArtifactsPanel.vue'
import DocsPanel from './DocsPanel.vue'
import IssuesPanel from './IssuesPanel.vue'
import RichMarkdownField from './RichMarkdownField.vue'
import SquadronComment from './SquadronComment.vue'

const props = defineProps<{ mode: 'new' | 'edit'; issue?: Issue | null }>()

const ACCENT: Record<TemplateId, string> = { feature: 'var(--sky)', technical: 'var(--violet)', bug: 'var(--rose)', other: 'var(--muted)' }

const editing = computed(() => props.mode === 'edit' && !!props.issue)
const startTemplate = props.issue?.template ?? 'feature'
const startTemplateDef = templateById(startTemplate)

const form = reactive({
  template: startTemplate as TemplateId,
  title: props.issue?.title ?? startTemplateDef.titlePrefix,
  values: props.issue ? parseBody(startTemplateDef, props.issue.body) : ({} as Record<string, string>),
  queue: false,
  skipCheck: props.issue?.skipCheck ?? false,
  fastTrack: props.issue?.fastTrack ?? false,
  model: props.issue?.model ?? '',
})
const initial = JSON.stringify(form)
/** Images to upload as issue artifacts once the issue is saved. */
const images = ref<PendingImage[]>([])
const dirty = computed(() => JSON.stringify(form) !== initial || images.value.length > 0)

const tried = ref(false)
/** The raw Markdown body, at the end of the form. */
const preview = ref(false)
const pane = ref<'form' | 'squadron' | 'docs'>('form')
/** The documentation column shows the repository's issues instead of /docs. */
const showIssues = ref(false)
const lastField = ref<string | null>(null)
const flash = ref<string | null>(null)
const titleInput = ref<HTMLInputElement>()

const template = computed(() => templateById(form.template))
watch(
  () => form.template,
  (_, previous) => {
    const oldPrefix = templateById(previous).titlePrefix
    form.title = template.value.titlePrefix + form.title.replace(oldPrefix, '')
  },
)

/** The latest Squadron comment (requirements questions, review findings...), to answer while editing. */
const lastComment = computed(() => (editing.value ? lastBotComment(props.issue!) ?? null : null))
/** Every Squadron comment on the issue and its pull request, newest first (top right). */
const squadronComments = computed(() =>
  editing.value ? [...props.issue!.timeline].reverse().filter((e) => e.kind !== 'event' && e.kind !== 'human') : [],
)

// An agent can take the issue while the form is open: it can no longer be saved.
const locked = computed(() => editing.value && isLocked(props.issue!))

const titleOk = computed(() => form.title.replace(template.value.titlePrefix, '').trim().length > 0)
const missing = computed(() => template.value.fields.filter((f) => f.required && !form.values[f.id]?.trim()))
const valid = computed(() => titleOk.value && !missing.value.length)
const body = computed(() => buildBody(template.value, form.values))
const bodyLines = computed(() => body.value.split('\n'))
const labels = computed(() => {
  const list: string[] = []
  if (!editing.value && form.queue && !offline.value) list.push('status:todo')
  else if (editing.value && props.issue!.status) list.push(`status:${props.issue!.status}`)
  if (form.skipCheck) list.push('directive:skip-requirements-check')
  if (form.fastTrack) list.push('directive:fast-track')
  const model = project.value.models.find((m) => m.id === form.model)
  if (model) list.push(`directive:use-model-${model.id}-cost-${model.cost}`)
  return list
})

function close(force = false) {
  if (!force && dirty.value && !window.confirm('Discard your changes?')) return
  state.editor = null
}

const saving = ref(false)

/** Sends the form to GitHub. On failure the editor stays open with the user's input. */
async function submit() {
  tried.value = true
  if (!valid.value || locked.value || saving.value) return
  saving.value = true
  try {
    if (editing.value) {
      const number = props.issue!.number
      const ok = await updateIssue(props.issue!, {
        title: form.title.trim(),
        body: body.value,
        skipCheck: form.skipCheck,
        fastTrack: form.fastTrack,
        model: form.model || null,
      })
      if (!ok) return
      await addImageArtifacts(number, images.value)
      state.selected = number
    } else {
      const number = await createIssue({
        template: form.template,
        title: form.title.trim(),
        values: form.values,
        queue: form.queue && !offline.value,
        skipCheck: form.skipCheck,
        fastTrack: form.fastTrack,
        model: form.model || null,
      })
      if (number === null) return
      await addImageArtifacts(number, images.value)
      state.selected = number
    }
    close(true)
  } finally {
    saving.value = false
  }
}

/** "Reference" in the docs panel: link the page from the field edited last. */
function reference(doc: { path: string; title: string }) {
  const id =
    lastField.value ??
    template.value.fields.find((f) => f.id === 'context' || f.id === 'references')?.id ??
    template.value.fields[0].id
  const current = form.values[id]?.trimEnd() ?? ''
  form.values[id] = `${current}${current ? '\n' : ''}- See [${doc.title}](${doc.path})`
  flash.value = id
  pane.value = 'form'
  nextTick(() => document.getElementById(`f-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  setTimeout(() => (flash.value = flash.value === id ? null : flash.value), 1400)
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit()
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  titleInput.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title">
    <header class="editor__head">
      <div class="editor__heading">
        <p class="kicker">
          {{ editing ? `Edit ${issueRef(issue!)}` : 'New issue' }} · {{ project.owner }}/{{ project.name }}
        </p>
        <h2 id="editor-title">{{ editing ? 'Refine the requirements' : 'What should the squad build?' }}</h2>
      </div>
      <nav class="panes" aria-label="Show">
        <button type="button" :aria-pressed="pane === 'form'" @click="pane = 'form'">Form</button>
        <button v-if="squadronComments.length" type="button" :aria-pressed="pane === 'squadron'" @click="pane = 'squadron'">Squadron</button>
        <button type="button" :aria-pressed="pane === 'docs'" @click="pane = 'docs'">Docs</button>
      </nav>
      <div class="editor__actions">
        <span v-if="dirty" class="unsaved">Unsaved changes</span>
        <button class="button button--ghost" type="button" @click="close()">Cancel</button>
        <button class="button button--primary" type="submit" form="issue-form" :disabled="locked || saving">
          {{ saving ? (images.length ? 'Saving and uploading…' : 'Saving…') : editing ? 'Save changes' : form.queue && !offline ? 'Create and queue' : 'Create issue' }}
        </button>
      </div>
    </header>

    <p v-if="locked" class="banner tone-rose">
      This issue got a Squadron status while you were editing it ({{ issue!.status }}), so it cannot be saved now.
      Copy your changes; it can be edited again once it is back in the backlog.
    </p>

    <div class="editor__main" :data-pane="pane">
      <form id="issue-form" class="editor__form" novalidate @submit.prevent="submit">
        <fieldset v-if="!editing" class="templates">
          <legend class="visually-hidden">Issue form</legend>
          <label
            v-for="t in templates"
            :key="t.id"
            class="template"
            :style="{ '--accent': ACCENT[t.id] }"
            :class="{ 'template--on': form.template === t.id }"
          >
            <input v-model="form.template" type="radio" name="template" :value="t.id" />
            <span class="kicker">{{ t.name }}</span>
            <span class="template__desc">{{ t.description }}</span>
          </label>
        </fieldset>
        <p v-else class="form-kind">
          <span class="kicker" :style="{ '--accent': ACCENT[form.template] }">{{ form.template === 'other' ? 'Free-text issue (not written with a Squadron form)' : `${template.name} form` }}</span>
        </p>


        <div class="field">
          <label class="field__label" for="issue-title">Title<span class="req">*</span></label>
          <input id="issue-title" ref="titleInput" v-model="form.title" class="input" :aria-invalid="tried && !titleOk" />
          <p v-if="tried && !titleOk" class="error">Add a title after the prefix.</p>
        </div>

        <div v-for="f in template.fields" :key="`${form.template}-${f.id}`" class="field" :class="{ 'field--flash': flash === f.id }">
          <span :id="`l-${f.id}`" class="field__label">{{ f.label }}<span v-if="f.required" class="req">*</span></span>
          <p class="field__hint">{{ f.description }}</p>
          <RichMarkdownField
            :id="`f-${f.id}`"
            :label-id="`l-${f.id}`"
            :model-value="form.values[f.id] ?? ''"
            :placeholder="f.placeholder"
            :invalid="tried && f.required && !form.values[f.id]?.trim()"
            @update:model-value="form.values[f.id] = $event"
            @focus="lastField = f.id"
          />
        </div>

        <div class="options">
          <section v-if="!editing" class="panel">
            <p class="kicker" style="--accent: var(--amber)">Queue</p>
            <label class="switch">
              <input v-model="form.queue" type="checkbox" :disabled="offline" />
              <span class="switch__track" />
              <span>
                <b>Add to the queue</b>
                <span class="hint">{{ offline ? 'Not available offline: queue it once the issue is sent to GitHub.' : holder ? `Waits for #${holder.number}, then starts automatically.` : 'The pipeline is free: it starts right away.' }}</span>
              </span>
            </label>
          </section>
          <section class="panel">
            <p class="kicker" style="--accent: var(--directive)">Directives</p>
            <label class="switch">
              <input v-model="form.skipCheck" type="checkbox" />
              <span class="switch__track" />
              <span><b>Skip requirements check</b><span class="hint">The coder implements it directly.</span></span>
            </label>
            <label class="switch">
              <input v-model="form.fastTrack" type="checkbox" />
              <span class="switch__track" />
              <span><b>Fast track</b><span class="hint">For small tasks: no requirements check and no AI review; the tests still gate the merge.</span></span>
            </label>
            <div class="field">
              <label class="field__label" for="editor-model">Model</label>
              <select id="editor-model" v-model="form.model" class="input">
                <option value="">Default Copilot model</option>
                <option v-for="m in project.models" :key="m.id" :value="m.id">{{ modelText(m) }}</option>
              </select>
              <p v-if="!project.models.length" class="hint">
                No <code>.github/squadron-models.txt</code> in this repository: run Squadron Update to get the model list.
              </p>
            </div>
          </section>
          <section class="panel">
            <p class="kicker">Labels</p>
            <div class="chips">
              <span v-for="l in labels" :key="l" class="label" :class="`tone-${labelTone(l)}`" :title="`GitHub label ${l}`">{{ labelText(l) }}</span>
              <span v-if="!labels.length" class="hint">None: the issue stays in the backlog.</span>
            </div>
          </section>
        </div>

        <ArtifactsPanel v-model:pending="images" :issue="editing ? issue! : null" editable />

        <section class="panel">
          <div class="panel__head">
            <p class="kicker">Body the agents will read · Markdown</p>
            <button class="button button--small button--ghost" type="button" @click="preview = !preview">{{ preview ? 'Hide' : 'Show Markdown' }}</button>
          </div>
          <pre v-if="preview" class="code-lines raw-body"><code><span v-for="(line, i) in bodyLines" :key="i" class="line">{{ line }}</span></code></pre>
        </section>

        <p v-if="tried && missing.length" class="error">Required: {{ missing.map((f) => f.label).join(', ') }}</p>
      </form>

      <div class="editor__side" :class="{ 'editor__side--split': squadronComments.length }">
        <section v-if="squadronComments.length" class="editor__squadron" aria-label="Squadron comments">
          <header class="side__head">
            <p class="kicker" style="--accent: var(--coral)">Squadron comments · {{ squadronComments.length }}</p>
            <p v-if="lastComment?.kind === 'requirements'" class="hint">
              Answer the latest questions in the form: agents only read the issue body.
            </p>
          </header>
          <div class="squadron-list">
            <SquadronComment v-for="e in squadronComments" :key="e.id" :entry="e" compact />
          </div>
        </section>

        <aside class="editor__docs" aria-label="Documentation">
          <div class="side__head side__head--row">
            <p class="kicker" :style="{ '--accent': showIssues ? 'var(--sky)' : 'var(--mint)' }">
              {{ showIssues ? 'Issues' : 'Documentation · /docs' }}
            </p>
            <nav class="views" aria-label="Show in this column">
              <button type="button" :aria-pressed="showIssues" @click="showIssues = true">Issues</button>
              <button type="button" :aria-pressed="!showIssues" @click="showIssues = false">Docs</button>
            </nav>
          </div>
          <IssuesPanel v-show="showIssues" :exclude="editing ? issue!.number : null" />
          <DocsPanel v-show="!showIssues" layout="stacked" can-reference @reference="reference" />
        </aside>
      </div>
    </div>
  </div>
</template>

<style scoped>
.editor {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  animation: pop-in 260ms var(--easing);
}
.editor::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(60vmax 40vmax at 15% -10%, color-mix(in srgb, var(--sky-mid) 22%, transparent), transparent 70%),
    radial-gradient(50vmax 40vmax at 110% 110%, rgba(192, 38, 211, 0.12), transparent 70%);
}
.editor__head {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.9rem 1.4rem;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg) 70%, transparent);
  backdrop-filter: blur(14px);
}
.editor__heading { flex: 1; min-width: 0; }
.editor__heading h2 { font-size: clamp(1.2rem, 2.5vw, 1.6rem); font-weight: 900; letter-spacing: -0.03em; margin-top: 0.25rem; }
.editor__actions { display: flex; align-items: center; gap: 0.6rem; }
.unsaved { font-size: 0.78rem; color: var(--amber); }
.panes { display: none; }
.banner { margin: 0.8rem 1.4rem 0; padding: 0.6rem 0.9rem; border-radius: 12px; border: 1px solid; font-size: 0.84rem; }

.editor__main {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
}
.editor__form {
  overflow-y: auto;
  padding: 1.2rem 1.4rem 2rem;
  display: grid;
  align-content: start;
  gap: 1rem;
  border-right: 1px solid var(--line);
}
/* Right column: Squadron comments on top (when any), docs below. */
.editor__side { display: grid; grid-template-rows: minmax(0, 1fr); min-height: 0; }
.editor__side--split { grid-template-rows: minmax(0, 2fr) minmax(0, 3fr); }
.editor__squadron,
.editor__docs { display: flex; flex-direction: column; gap: 0.6rem; min-height: 0; padding: 1rem 1.2rem 1.2rem; }
.editor__squadron { border-bottom: 1px solid var(--line); }
.side__head { flex: none; display: grid; gap: 0.2rem; margin: 0; }
.squadron-list { flex: 1; min-height: 0; overflow-y: auto; display: grid; align-content: start; gap: 0.6rem; padding-right: 0.2rem; }
.editor__docs > :not(.side__head) { flex: 1; min-height: 0; }
.side__head--row { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }
/* Same Issues / Docs control as the top bar. */
.views { display: inline-flex; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--well) 45%, transparent); flex: none; }
.views button { padding: 0.35rem 0.95rem; border: none; border-radius: 999px; background: none; color: var(--muted); font-weight: 700; font-size: 0.84rem; cursor: pointer; transition: background 200ms var(--easing), color 200ms var(--easing); }
.views button:hover { color: var(--strong); }
.views button[aria-pressed='true'] { background: color-mix(in srgb, var(--sky) 16%, transparent); color: var(--strong); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sky) 40%, transparent); }

.templates { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.6rem; border: none; margin: 0; padding: 0; }
.template {
  display: grid;
  gap: 0.3rem;
  padding: 0.75rem 0.9rem;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 60%, transparent);
  cursor: pointer;
  transition: transform 200ms var(--easing), border-color 200ms var(--easing);
}
.template:hover { transform: translateY(-2px); }
.template input { position: absolute; opacity: 0; pointer-events: none; }
.template--on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 14px 34px -22px var(--accent); }
.template:focus-within { outline: 2px solid var(--sky); outline-offset: 2px; }
.template__desc { font-size: 0.78rem; color: var(--muted); line-height: 1.4; }
.form-kind { margin: 0; }

.field--flash .input { border-color: color-mix(in srgb, var(--mint) 70%, transparent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--mint) 18%, transparent); }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.7rem; }
.panel { display: grid; gap: 0.6rem; align-content: start; padding: 0.9rem 1rem; border-radius: var(--radius); border: 1px solid var(--line); background: color-mix(in srgb, var(--slate) 60%, transparent); }
.panel__head { display: flex; align-items: center; justify-content: space-between; }
.hint { display: block; font-size: 0.76rem; color: var(--muted); font-weight: 400; }
.switch b { font-size: 0.85rem; color: var(--strong); }
.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.error { margin: 0; font-size: 0.8rem; color: var(--rose); }
.input[aria-invalid='true'] { border-color: color-mix(in srgb, var(--rose) 60%, transparent); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

@media (max-width: 900px) {
  .editor__head { flex-wrap: wrap; padding: 0.8rem var(--gutter); }
  .editor__heading { flex-basis: 100%; }
  .panes { display: inline-flex; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; border: 1px solid var(--line); }
  .panes button { padding: 0.3rem 0.9rem; border: none; border-radius: 999px; background: none; color: var(--muted); font-weight: 700; font-size: 0.82rem; cursor: pointer; }
  .panes button[aria-pressed='true'] { background: color-mix(in srgb, var(--sky) 15%, transparent); color: var(--strong); }
  .editor__actions { margin-left: auto; }
  .unsaved { display: none; }
  .editor__main { grid-template-columns: 1fr; }
  .editor__main[data-pane='form'] .editor__side, .editor__main:not([data-pane='form']) .editor__form { display: none; }
  .editor__side--split { grid-template-rows: minmax(0, 1fr); }
  .editor__main[data-pane='squadron'] .editor__docs, .editor__main[data-pane='docs'] .editor__squadron { display: none; }
  .editor__squadron { border-bottom: none; padding: 0.8rem var(--gutter) var(--gutter); }
  .editor__form { border-right: none; padding: 1rem var(--gutter) 2rem; }
  .editor__docs { padding: 0.8rem var(--gutter) var(--gutter); }
  .templates { grid-template-columns: 1fr; }
}
</style>
