<script setup lang="ts">
import { EditorContent, useEditor } from '@tiptap/vue-3'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { canEditRich, richExtensions, useLightEscaping } from '../richMarkdown'

// A text field of the issue form, edited as formatted text and stored as Markdown. A field
// whose Markdown the editor cannot keep exactly (raw HTML, unusual syntax) opens as Markdown.
const props = defineProps<{
  modelValue: string
  /** Id of the field (scrolled to by "Reference"). */
  id: string
  /** Id of the element that labels the field. */
  labelId: string
  placeholder?: string
  invalid?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string]; focus: [] }>()

const startsRich = canEditRich(props.modelValue)
const mode = ref<'rich' | 'markdown'>(startsRich ? 'rich' : 'markdown')
/** Why the field is shown as Markdown when the person did not choose it. */
const notice = ref(startsRich ? '' : 'This field uses Markdown the formatted editor cannot keep exactly, so it is edited as Markdown.')
/** The last value sent up: a change from outside (e.g. "Reference") is any other value. */
let sent = props.modelValue

function send(value: string) {
  sent = value
  emit('update:modelValue', value)
}

/** The toolbar shows what is on at the cursor only while the field is being edited. */
const focused = ref(false)

const editor = useEditor({
  extensions: richExtensions(props.placeholder?.split('\n')[0] ?? ''),
  editorProps: {
    attributes: { class: 'rich__content', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': props.labelId },
  },
  // Content is set after creation (see roundTrip in richMarkdown.ts), without an update.
  onCreate: ({ editor }) => {
    useLightEscaping(editor)
    if (startsRich) editor.commands.setContent(props.modelValue, { contentType: 'markdown', emitUpdate: false })
  },
  // Only edits are sent: loading a field never changes its Markdown.
  onUpdate: ({ editor }) => send(editor.isEmpty ? '' : editor.getMarkdown().trimEnd()),
  onFocus: () => {
    focused.value = true
    emit('focus')
  },
  onBlur: () => (focused.value = false),
})
onBeforeUnmount(() => editor.value?.destroy())

watch(
  () => props.modelValue,
  (value) => {
    if (value === sent) return
    sent = value
    if (mode.value !== 'rich' || !editor.value) return
    if (canEditRich(value)) editor.value.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
    else {
      mode.value = 'markdown'
      notice.value = 'The new content uses Markdown the formatted editor cannot keep exactly, so this field is now edited as Markdown.'
    }
  },
)

/** Markdown view of the field (also the fallback). */
const source = computed({
  get: () => props.modelValue,
  set: (value: string) => send(value),
})

function toggleMode() {
  if (mode.value === 'rich') {
    mode.value = 'markdown'
    notice.value = ''
    return
  }
  if (!canEditRich(props.modelValue)) {
    notice.value = 'This Markdown cannot be shown as formatted text without changing it: keep editing it as Markdown.'
    return
  }
  editor.value?.commands.setContent(props.modelValue, { contentType: 'markdown', emitUpdate: false })
  mode.value = 'rich'
  notice.value = ''
  nextTick(() => editor.value?.commands.focus('end'))
}

// ---------- toolbar ----------
type Chain = ReturnType<NonNullable<typeof editor.value>['chain']>
interface Tool {
  id: string
  label: string
  run: (chain: Chain) => Chain
  active: () => boolean
}
const is = (name: string, attrs?: Record<string, unknown>) => focused.value && !!editor.value?.isActive(name, attrs)
const groups: Tool[][] = [
  [
    { id: 'bold', label: 'Bold (Ctrl+B)', run: (c) => c.toggleBold(), active: () => is('bold') },
    { id: 'italic', label: 'Italic (Ctrl+I)', run: (c) => c.toggleItalic(), active: () => is('italic') },
    { id: 'underline', label: 'Underline (Ctrl+U)', run: (c) => c.toggleUnderline(), active: () => is('underline') },
    { id: 'strike', label: 'Strikethrough', run: (c) => c.toggleStrike(), active: () => is('strike') },
    { id: 'code', label: 'Inline code', run: (c) => c.toggleCode(), active: () => is('code') },
  ],
  [
    { id: 'title', label: 'Title', run: (c) => c.toggleHeading({ level: 4 }), active: () => is('heading', { level: 4 }) },
    { id: 'subtitle', label: 'Subtitle', run: (c) => c.toggleHeading({ level: 5 }), active: () => is('heading', { level: 5 }) },
  ],
  [
    { id: 'bullets', label: 'Bulleted list', run: (c) => c.toggleBulletList(), active: () => is('bulletList') },
    { id: 'numbers', label: 'Numbered list', run: (c) => c.toggleOrderedList(), active: () => is('orderedList') },
    { id: 'tasks', label: 'Checklist', run: (c) => c.toggleTaskList(), active: () => is('taskList') },
  ],
  [
    { id: 'quote', label: 'Quote', run: (c) => c.toggleBlockquote(), active: () => is('blockquote') },
    { id: 'codeblock', label: 'Code block', run: (c) => c.toggleCodeBlock(), active: () => is('codeBlock') },
  ],
]
function apply(tool: Tool) {
  if (!editor.value) return
  tool.run(editor.value.chain().focus()).run()
}

// Links: a small inline form (the desktop app has no prompt dialog).
const linking = ref(false)
const linkUrl = ref('')
const linkInput = ref<HTMLInputElement>()
function openLink() {
  linkUrl.value = (editor.value?.getAttributes('link').href as string | undefined) ?? ''
  linking.value = true
  nextTick(() => linkInput.value?.focus())
}
function applyLink() {
  const ed = editor.value
  if (!ed) return
  const url = linkUrl.value.trim()
  const chain = ed.chain().focus().extendMarkRange('link')
  if (!url) chain.unsetLink().run()
  else if (ed.state.selection.empty && !ed.isActive('link')) {
    chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run()
  } else chain.setLink({ href: url }).run()
  linking.value = false
}
function cancelLink() {
  linking.value = false
  editor.value?.commands.focus()
}
</script>

<template>
  <div :id="id" class="input rich" :class="{ 'rich--markdown': mode === 'markdown' }" :aria-invalid="invalid">
    <div class="rich__toolbar" role="toolbar" :aria-label="`Formatting`">
      <template v-if="mode === 'rich'">
        <span v-for="(group, g) in groups" :key="g" class="rich__group">
          <button
            v-for="tool in group"
            :key="tool.id"
            type="button"
            class="tool"
            :class="`tool--${tool.id}`"
            :aria-pressed="tool.active()"
            :title="tool.label"
            :aria-label="tool.label"
            @mousedown.prevent
            @click="apply(tool)"
          >
            <template v-if="tool.id === 'bold'"><b>B</b></template>
            <template v-else-if="tool.id === 'italic'"><i>I</i></template>
            <template v-else-if="tool.id === 'underline'"><u>U</u></template>
            <template v-else-if="tool.id === 'strike'"><s>S</s></template>
            <template v-else-if="tool.id === 'code'"><span class="mono">&lt;/&gt;</span></template>
            <template v-else-if="tool.id === 'title'">Title</template>
            <template v-else-if="tool.id === 'subtitle'">Subtitle</template>
            <svg v-else-if="tool.id === 'bullets'" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="2.5" cy="4" r="1.2" fill="currentColor" /><circle cx="2.5" cy="8" r="1.2" fill="currentColor" /><circle cx="2.5" cy="12" r="1.2" fill="currentColor" /><path d="M6 4h8M6 8h8M6 12h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
            <svg v-else-if="tool.id === 'numbers'" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><text x="0.5" y="6" font-size="5.5" font-family="var(--mono)" fill="currentColor">1</text><text x="0.5" y="13" font-size="5.5" font-family="var(--mono)" fill="currentColor">2</text><path d="M6 4h8M6 11h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
            <svg v-else-if="tool.id === 'tasks'" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1" y="2" width="4.5" height="4.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.2" /><path d="M2 4.3l1 1 1.6-2" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" /><rect x="1" y="9.5" width="4.5" height="4.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.2" /><path d="M8 4.3h6M8 11.8h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
            <svg v-else-if="tool.id === 'quote'" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 3v10" stroke="currentColor" stroke-width="2" stroke-linecap="round" /><path d="M6 5h8M6 8h8M6 11h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
            <svg v-else-if="tool.id === 'codeblock'" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1" y="2" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.2" /><path d="M6 6L4 8l2 2M10 6l2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </button>
        </span>
        <span class="rich__group">
          <button type="button" class="tool" :aria-pressed="is('link')" title="Link" aria-label="Link" @mousedown.prevent @click="openLink">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.6-2.6a2.6 2.6 0 0 0-3.7-3.7L8.3 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L2.9 9.4a2.6 2.6 0 0 0 3.7 3.7L7.7 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg>
          </button>
        </span>
      </template>
      <span v-else class="rich__mode-hint">Markdown</span>
      <button type="button" class="tool tool--mode" :aria-pressed="mode === 'markdown'" :title="mode === 'rich' ? 'Edit this field as Markdown' : 'Edit this field as formatted text'" @mousedown.prevent @click="toggleMode">
        {{ mode === 'rich' ? 'Markdown' : 'Formatted' }}
      </button>
    </div>

    <form v-if="linking && mode === 'rich'" class="rich__link" @submit.prevent="applyLink">
      <input ref="linkInput" v-model="linkUrl" type="url" placeholder="https://… (empty removes the link)" aria-label="Link address" @keydown.esc.stop.prevent="cancelLink" />
      <button type="submit" class="button button--small button--sky">Apply</button>
      <button type="button" class="button button--small button--ghost" @click="cancelLink">Cancel</button>
    </form>

    <p v-if="notice" class="rich__notice">{{ notice }}</p>

    <EditorContent v-show="mode === 'rich'" :editor="editor" class="rich__editor" />
    <textarea
      v-if="mode === 'markdown'"
      v-model="source"
      class="rich__source"
      rows="6"
      :placeholder="placeholder"
      :aria-labelledby="labelId"
      @focus="emit('focus')"
    />
  </div>
</template>

<style scoped>
.rich { display: flex; flex-direction: column; padding: 0; overflow: hidden; }
.rich:focus-within { border-color: color-mix(in srgb, var(--sky) 60%, transparent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sky) 15%, transparent); }
.rich[aria-invalid='true'] { border-color: color-mix(in srgb, var(--rose) 60%, transparent); }

.rich__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.15rem 0.35rem;
  padding: 0.3rem 0.4rem;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 55%, transparent);
}
.rich__group { display: inline-flex; gap: 0.1rem; padding-right: 0.35rem; border-right: 1px solid var(--line); }
.rich__group:last-of-type { border-right: none; }
.tool {
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 28px;
  padding: 0 0.45rem;
  border: 1px solid transparent;
  border-radius: 8px;
  background: none;
  color: var(--muted);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 150ms var(--easing), color 150ms var(--easing);
}
.tool:hover { color: var(--strong); background: color-mix(in srgb, var(--muted) 12%, transparent); }
.tool[aria-pressed='true'] { color: var(--strong); background: color-mix(in srgb, var(--sky) 18%, transparent); border-color: color-mix(in srgb, var(--sky) 40%, transparent); }
.tool b, .tool i, .tool u, .tool s { font-size: 0.92rem; font-family: var(--sans); }
.tool .mono { font-family: var(--mono); font-size: 0.74rem; }
.tool--mode { margin-left: auto; font-family: var(--mono); font-size: 0.7rem; letter-spacing: 0.06em; }
.rich__mode-hint { font-family: var(--mono); font-size: 0.7rem; letter-spacing: 0.06em; color: var(--muted); padding-left: 0.3rem; }

.rich__link { display: flex; gap: 0.4rem; align-items: center; padding: 0.4rem; border-bottom: 1px solid var(--line); }
.rich__link input { flex: 1; min-width: 0; padding: 0.3rem 0.6rem; border-radius: 8px; border: 1px solid var(--line); background: color-mix(in srgb, var(--well) 60%, transparent); font-size: 0.82rem; }
.rich__link input:focus { outline: none; border-color: color-mix(in srgb, var(--sky) 60%, transparent); }
.rich__notice { margin: 0; padding: 0.4rem 0.8rem; font-size: 0.76rem; color: var(--amber); border-bottom: 1px solid var(--line); }

/* 6 lines high, as a 6-row text area (50% more than the former 4 rows). */
.rich__editor :deep(.rich__content) { min-height: calc(6 * 1.6em + 1.2rem); padding: 0.6rem 0.8rem; font-size: 0.88rem; line-height: 1.6; outline: none; overflow-wrap: anywhere; }
.rich__source {
  display: block;
  width: 100%;
  min-height: calc(6 * 1.6em + 1.2rem);
  padding: 0.6rem 0.8rem;
  border: none;
  background: transparent;
  resize: vertical;
  font-family: var(--mono);
  font-size: 0.82rem;
  line-height: 1.6;
}
.rich__source:focus { outline: none; }
</style>
