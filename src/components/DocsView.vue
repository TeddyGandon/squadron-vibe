<script setup lang="ts">
import { docs, project } from '../store'
import DocsPanel from './DocsPanel.vue'

defineProps<{ initialPath?: string | null; initialQuery?: string }>()
const emit = defineEmits<{ open: [path: string | null] }>()
</script>

<template>
  <section class="docs-view" aria-label="Documentation">
    <header class="docs-view__head">
      <div>
        <p class="kicker" style="--accent: var(--mint)">Documentation · {{ project.owner }}/{{ project.name }}/docs</p>
        <h1>Docs</h1>
      </div>
      <p class="muted">
        {{ docs.length }} Markdown {{ docs.length === 1 ? 'page' : 'pages' }} from <code>/docs</code>. Use them to write
        precise requirements: the editor shows them next to the issue form.
      </p>
    </header>
    <DocsPanel :key="project.id" class="docs-view__panel" :initial-path="initialPath" :initial-query="initialQuery" @open="emit('open', $event)" />
  </section>
</template>

<style scoped>
.docs-view { display: flex; flex-direction: column; gap: 0.8rem; height: 100%; padding: 12px var(--gutter) var(--gutter); }
.docs-view__head { display: flex; align-items: flex-end; gap: 1.2rem; flex-wrap: wrap; }
.docs-view__head h1 { font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 900; letter-spacing: -0.03em; margin-top: 0.3rem; }
.docs-view__head > p { flex: 1; min-width: 240px; margin: 0; font-size: 0.86rem; }
.docs-view__panel { flex: 1; min-height: 0; }
</style>
