<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ARTIFACT_IMAGE_MAX, ARTIFACT_IMAGE_TYPES, offline, type PendingImage } from '../store'
import { DEMO } from '../demo'
import type { Issue } from '../types'
import { timeAgo } from '../utils'

// GitHub issue artifacts (public preview on GitHub).
// - Read-only (the issue panel): lists the issue's artifacts.
// - Editable (the issue form): also picks images, uploaded as Markdown artifacts when the form
//   is saved (see addImageArtifacts). A new issue has no artifact yet.
const props = defineProps<{ issue: Issue | null; editable?: boolean }>()
const pending = defineModel<PendingImage[]>('pending', { default: () => [] })

const pickError = ref<string | null>(null)
const fileInput = ref<HTMLInputElement>()

/** Loaded by the sync; undefined until the first sync that knows artifacts. */
const artifacts = computed(() => props.issue?.artifacts)
/** Images can be picked when they can be uploaded on save: online, real repository, issue not waiting to be sent. */
const canPick = computed(() => !DEMO && !offline.value && (!props.issue || props.issue.number > 0))
const accept = Object.keys(ARTIFACT_IMAGE_TYPES).map((e) => `.${e}`).join(',')

let nextId = 1
function pick(event: Event) {
  pickError.value = null
  const rejected: string[] = []
  for (const file of Array.from((event.target as HTMLInputElement).files ?? [])) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!ARTIFACT_IMAGE_TYPES[extension] || !file.size || file.size > ARTIFACT_IMAGE_MAX) {
      rejected.push(file.name)
      continue
    }
    const base = file.name.replace(/\.[^.]+$/, '')
    pending.value = [...pending.value, { id: nextId++, file, name: base, alt: base.replace(/[._-]+/g, ' '), preview: URL.createObjectURL(file) }]
  }
  if (rejected.length) pickError.value = `Not added (not a png, jpg, gif, webp or svg image, or over 10 MB): ${rejected.join(', ')}`
  if (fileInput.value) fileInput.value.value = ''
}

function remove(image: PendingImage) {
  URL.revokeObjectURL(image.preview)
  pending.value = pending.value.filter((i) => i.id !== image.id)
}
onBeforeUnmount(() => pending.value.forEach((i) => URL.revokeObjectURL(i.preview)))
</script>

<template>
  <section class="panel artifacts">
    <p class="kicker" style="--accent: var(--sky)">Artifacts</p>

    <!-- The issue's artifacts, as of the last sync. -->
    <template v-if="issue">
      <ul v-if="artifacts?.length" class="list">
        <li v-for="a in artifacts" :key="a.number" class="item">
          <div class="item__head">
            <a v-if="a.url" :href="a.url" target="_blank" rel="noreferrer"><b>{{ a.name }}</b></a>
            <b v-else>{{ a.name }}</b>
            <span v-if="a.createdAt" class="note">{{ timeAgo(a.createdAt) }}</span>
          </div>
          <img v-if="a.image" :src="a.image" :alt="a.name" class="item__image" />
          <!-- GitHub's own rendering of the artifact (sanitized by GitHub). -->
          <div v-else-if="a.bodyHtml" class="markdown item__body" v-html="a.bodyHtml" />
          <pre v-else-if="a.type !== 'embedded_html'" class="item__raw">{{ a.body }}</pre>
          <p v-else class="note">HTML artifact: open it on GitHub to preview it.</p>
        </li>
      </ul>
      <p v-else-if="artifacts" class="note">No artifact on this issue.</p>
      <p v-else class="note">
        {{ DEMO ? 'Not available in demo mode.' : issue.number <= 0 ? 'Available once the issue is sent to GitHub.' : 'Loaded with the next sync.' }}
      </p>
    </template>

    <!-- Images to add when the form is saved. -->
    <div v-if="editable" class="add">
      <p class="add__title">Add images</p>
      <template v-if="canPick">
        <p class="note">Each image becomes an HTML artifact of the issue that contains it, created when you {{ issue ? 'save the changes' : 'create the issue' }}.</p>
        <ul v-if="pending.length" class="list">
          <li v-for="image in pending" :key="image.id" class="pending">
            <img :src="image.preview" alt="" class="pending__thumb" />
            <div class="pending__fields">
              <label class="field">
                <span class="field__label">Artifact name</span>
                <input v-model="image.name" class="input" />
              </label>
              <label class="field">
                <span class="field__label">Alt text</span>
                <input v-model="image.alt" class="input" placeholder="What the image shows" />
              </label>
            </div>
            <button class="button button--small button--ghost" type="button" :aria-label="`Remove ${image.file.name}`" @click="remove(image)">Remove</button>
          </li>
        </ul>
        <input ref="fileInput" class="input" type="file" multiple :accept="accept" @change="pick" />
        <p v-if="pickError" class="error">{{ pickError }}</p>
      </template>
      <p v-else class="note">
        {{ offline ? 'Not available offline.' : DEMO ? 'Not available in demo mode.' : 'Available once the issue is sent to GitHub.' }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.note { margin: 0; font-size: 0.8rem; color: var(--muted); }
.error { margin: 0; font-size: 0.8rem; color: var(--rose); overflow-wrap: anywhere; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
.item { display: grid; gap: 0.4rem; padding: 0.6rem 0.7rem; border-radius: 10px; border: 1px solid var(--line); }
.item__head { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; font-size: 0.85rem; }
.item__head a { color: var(--strong); }
.item__body :deep(img), .item__image { max-width: 100%; height: auto; border-radius: 8px; }
.item__raw { margin: 0; font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--muted); }
.add { display: grid; gap: 0.5rem; }
.artifacts > .add:not(:first-child) { padding-top: 0.6rem; border-top: 1px solid var(--line); }
.add__title { margin: 0; font-size: 0.85rem; font-weight: 700; color: var(--strong); }
.pending { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto; gap: 0.7rem; align-items: start; padding: 0.6rem 0.7rem; border-radius: 10px; border: 1px solid var(--line); }
.pending__thumb { width: 72px; height: 72px; object-fit: cover; border-radius: 8px; background: var(--well); }
.pending__fields { display: grid; gap: 0.4rem; }
</style>
