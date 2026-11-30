<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { isLoading, openEditor, pending, prefetch, project, refreshScreen, removeProject, selectProject, state } from '../store'
import { MARK_URL, timeAgo } from '../utils'

// Re-renders the "synced … ago" text every 10 seconds.
const tick = ref(0)
const timer = setInterval(() => tick.value++, 10_000)
onBeforeUnmount(() => clearInterval(timer))

/** A sync the user waits for (button, save, action): the only one that says "Syncing…". */
const userSync = computed(() => state.userSyncs > 0)
/** Any sync of this repository, background ones included: animates the dot only. */
const busy = computed(() => userSync.value || isLoading('issues') || isLoading('docs') || isLoading('timeline'))

const sync = computed(() => {
  void tick.value
  const s = project.value.sync
  const count = pending.value.length ? ` · ${pending.value.length} pending` : ''
  if (state.workOffline) return { tone: 'amber', text: `Offline${count}`, title: 'Working offline (see Options). Changes are sent when you go back online.' }
  if (state.connectionLost) return { tone: 'rose', text: `Connection lost${count}`, title: 'GitHub cannot be reached. Changes are kept and sent when the connection is back. Click to try now.' }
  if (pending.value.length && busy.value) return { tone: 'sky', text: `Sending ${pending.value.length}…`, title: 'Sending your changes to GitHub' }
  if (userSync.value) return { tone: 'sky', text: 'Syncing…', title: 'Loading from GitHub' }
  if (s.error) return { tone: 'rose', text: 'Sync failed', title: s.error }
  if (s.at) {
    return {
      tone: 'mint',
      text: `Synced ${timeAgo(s.at)}`,
      title: 'Issues refresh in the background: every 10 seconds while agents work, every 45 seconds otherwise. Docs and the timeline reload when the default branch moves. Click to refresh now.',
    }
  }
  return { tone: 'neutral', text: 'Not synced', title: '' }
})

function remove() {
  const p = project.value
  if (window.confirm(`Remove ${p.owner}/${p.name} from Squadron Vibe? Its token is forgotten from this browser. Nothing changes on GitHub.`)) {
    removeProject(p.id)
  }
}
</script>

<template>
  <header class="topbar">
    <div class="topbar__inner">
      <a class="brand" href="#" @click.prevent="state.selected = null">
        <img :src="MARK_URL" alt="" width="30" height="26" />
        <span>SQUADRON</span>
        <span class="brand__name gradient-text">VIBE</span>
      </a>

      <div class="project">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.71 1.71.75.75 0 0 1-1.06 1.06A2.49 2.49 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.71A2.5 2.5 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.09a.25.25 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z" /></svg>
        <select aria-label="Repository" :value="state.projectId" @change="selectProject(($event.target as HTMLSelectElement).value)">
          <option v-for="p in state.projects" :key="p.id" :value="p.id">{{ p.owner }}/{{ p.name }}</option>
        </select>
        <button class="add-repo" type="button" title="Add a repository" aria-label="Add a repository" @click="state.addingRepo = true">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z" /></svg>
        </button>
        <button class="add-repo add-repo--key" type="button" :title="`Change the token of ${project.owner}/${project.name}`" aria-label="Change the token of this repository" @click="state.editingToken = true">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M10.5 0a5.5 5.5 0 1 1-1.5 10.79V12.5a.75.75 0 0 1-.75.75h-1v1a.75.75 0 0 1-.75.75H4.75v.25a.75.75 0 0 1-.75.75H.75a.75.75 0 0 1-.75-.75v-2.5c0-.2.08-.39.22-.53l5.03-5.03A5.5 5.5 0 0 1 10.5 0Zm-4 5.5c0 .55.1 1.07.29 1.55a.75.75 0 0 1-.17.8L1.5 12.97v1.53h1.75v-.25A.75.75 0 0 1 4 13.5h1.5v-1a.75.75 0 0 1 .75-.75h1V10.5a.75.75 0 0 1 1.05-.69A4 4 0 1 0 6.5 5.5ZM11 3.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" /></svg>
        </button>
        <button class="add-repo add-repo--remove" type="button" :title="`Remove ${project.owner}/${project.name} from this app`" aria-label="Remove this repository" @click="remove">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2.75 7.25h10.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5Z" /></svg>
        </button>
      </div>

      <nav class="views" aria-label="View">
        <button type="button" :aria-pressed="state.view === 'issues'" @click="state.view = 'issues'">Issues</button>
        <button type="button" :aria-pressed="state.view === 'docs'" @pointerenter="prefetch('docs')" @focus="prefetch('docs')" @click="state.view = 'docs'">Docs</button>
        <button type="button" :aria-pressed="state.view === 'timeline'" @pointerenter="prefetch('timeline')" @focus="prefetch('timeline')" @click="state.view = 'timeline'">Timeline</button>
        <button type="button" :aria-pressed="state.view === 'ai-units'" @click="state.view = 'ai-units'">AI Units</button>
      </nav>

      <label v-if="state.view === 'issues'" class="search">
        <span class="visually-hidden">Search issues</span>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M10.68 11.74a6 6 0 1 1 1.06-1.06l3.04 3.04a.75.75 0 1 1-1.06 1.06ZM11.5 7a4.5 4.5 0 1 0-9 0 4.5 4.5 0 0 0 9 0Z" /></svg>
        <input v-model="state.query" type="search" :placeholder="`Search ${project.name} issues`" />
      </label>
      <span v-else class="spacer" />

      <button class="icon-button options" type="button" title="Options" aria-label="Options" @click="state.options = true">
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 10.16 1.29l.288 1.107c.018.066.079.158.212.224.231.114.454.243.668.386.123.082.233.09.299.071l1.103-.303c.644-.176 1.392.021 1.82.63.27.385.506.792.704 1.218.315.675.111 1.422-.364 1.891l-.814.806c-.049.048-.098.147-.088.294.016.257.016.515 0 .772-.01.147.038.246.088.294l.814.806c.475.469.679 1.216.364 1.891a7.977 7.977 0 0 1-.704 1.217c-.428.61-1.176.807-1.82.63l-1.102-.302c-.067-.019-.177-.011-.3.071a5.909 5.909 0 0 1-.668.386c-.133.066-.194.158-.211.224l-.29 1.106c-.168.646-.715 1.196-1.458 1.26a8.006 8.006 0 0 1-1.402 0c-.743-.064-1.289-.614-1.458-1.26l-.289-1.106c-.018-.066-.079-.158-.212-.224a5.738 5.738 0 0 1-.668-.386c-.123-.082-.233-.09-.299-.071l-1.103.303c-.644.176-1.392-.021-1.82-.63a8.12 8.12 0 0 1-.704-1.218c-.315-.675-.111-1.422.363-1.891l.815-.806c.05-.048.098-.147.088-.294a6.214 6.214 0 0 1 0-.772c.01-.147-.038-.246-.088-.294l-.815-.806C.635 6.045.431 5.298.746 4.623a7.92 7.92 0 0 1 .704-1.217c.428-.61 1.176-.807 1.82-.63l1.102.302c.067.019.177.011.3-.071.214-.143.437-.272.668-.386.133-.066.194-.158.211-.224l.29-1.106C6.009.645 6.556.095 7.299.03 7.53.01 7.764 0 8 0Zm-.571 1.525c-.036.003-.108.036-.137.146l-.289 1.105c-.147.561-.549.967-.998 1.189-.173.086-.34.183-.5.29-.417.278-.97.423-1.529.27l-1.103-.303c-.109-.03-.175.016-.195.045-.22.312-.412.644-.573.99-.014.031-.021.11.059.19l.815.806c.411.406.562.957.53 1.456a4.709 4.709 0 0 0 0 .582c.032.499-.119 1.05-.53 1.456l-.815.806c-.081.08-.073.159-.059.19.162.346.353.677.573.989.02.03.085.076.195.046l1.102-.303c.56-.153 1.113-.008 1.53.27.161.107.328.204.501.29.447.222.85.629.997 1.189l.289 1.105c.029.109.101.143.137.146a6.6 6.6 0 0 0 1.142 0c.036-.003.108-.036.137-.146l.289-1.105c.147-.561.549-.967.998-1.189.173-.086.34-.183.5-.29.417-.278.97-.423 1.529-.27l1.103.303c.109.029.175-.016.195-.045.22-.313.411-.644.573-.99.014-.031.021-.11-.059-.19l-.815-.806c-.411-.406-.562-.957-.53-1.456a4.709 4.709 0 0 0 0-.582c-.032-.499.119-1.05.53-1.456l.815-.806c.081-.08.073-.159.059-.19a6.464 6.464 0 0 0-.573-.989c-.02-.03-.085-.076-.195-.046l-1.102.303c-.56.153-1.113.008-1.53-.27a4.44 4.44 0 0 0-.501-.29c-.447-.222-.85-.629-.997-1.189l-.289-1.105c-.029-.11-.101-.143-.137-.146a6.6 6.6 0 0 0-1.142 0ZM11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9.5 8a1.5 1.5 0 1 0-3.001.001A1.5 1.5 0 0 0 9.5 8Z" /></svg>
      </button>

      <button class="sync" :class="`tone-${sync.tone}`" type="button" :title="sync.title" :disabled="userSync" @click="state.workOffline ? (state.options = true) : refreshScreen(project)">
        <span class="dot" :class="{ 'dot--live': busy }" />{{ sync.text }}
      </button>

      <button class="button button--primary" type="button" @pointerenter="prefetch('docs')" @click="openEditor()">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z" /></svg>
        New issue
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar { padding: 12px var(--gutter) 0; }
.topbar__inner {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  min-height: 56px;
  padding: 0 0.55rem 0 1rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg) 60%, transparent);
  backdrop-filter: blur(16px) saturate(150%);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
  box-shadow: 0 10px 40px -20px color-mix(in srgb, var(--sky-mid) 60%, transparent);
}
.brand { display: inline-flex; align-items: center; gap: 0.55rem; color: var(--strong); font-weight: 900; letter-spacing: 0.32em; font-size: 0.82rem; flex: none; }
.brand:hover { color: var(--strong); }
.brand img { filter: drop-shadow(0 0 10px color-mix(in srgb, var(--sky) 60%, transparent)); }

.project, .search {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0 0.85rem;
  height: 38px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--well) 45%, transparent);
  color: var(--muted);
}
.project select {
  border: none;
  background: transparent;
  color: var(--strong);
  font-weight: 700;
  font-size: 0.86rem;
  cursor: pointer;
  max-width: 220px;
}
.project select:focus { outline: none; }
.project { padding-right: 0.3rem; }
.add-repo {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin-left: 0.2rem;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--sky) 40%, transparent);
  background: color-mix(in srgb, var(--sky) 10%, transparent);
  color: var(--sky);
  cursor: pointer;
  transition: background 200ms var(--easing), color 200ms var(--easing);
}
.add-repo:hover { background: color-mix(in srgb, var(--sky) 22%, transparent); color: var(--strong); }
.project select option { background: var(--slate); }
.search, .spacer { flex: 1; min-width: 0; }
.views { display: inline-flex; gap: 0.2rem; padding: 0.2rem; border-radius: 999px; border: 1px solid var(--line); background: color-mix(in srgb, var(--well) 45%, transparent); flex: none; }
.views button { padding: 0.35rem 0.95rem; border: none; border-radius: 999px; background: none; color: var(--muted); font-weight: 700; font-size: 0.84rem; cursor: pointer; transition: background 200ms var(--easing), color 200ms var(--easing); }
.views button:hover { color: var(--strong); }
.views button[aria-pressed='true'] { background: color-mix(in srgb, var(--sky) 16%, transparent); color: var(--strong); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--sky) 40%, transparent); }
.search input { flex: 1; min-width: 0; border: none; background: transparent; font-size: 0.86rem; }
.search input:focus { outline: none; }
.project:focus-within, .search:focus-within { border-color: color-mix(in srgb, var(--sky) 55%, transparent); }

.sync {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.25rem 0.75rem;
  border-radius: 999px;
  border: 1px solid;
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.sync:disabled { cursor: progress; }
.options { flex: none; }
.add-repo--key { margin-left: 0.15rem; border-color: var(--line); background: transparent; color: var(--muted); }
.add-repo--key:hover { border-color: color-mix(in srgb, var(--amber) 50%, transparent); background: color-mix(in srgb, var(--amber) 12%, transparent); color: var(--amber); }
.add-repo--remove { margin-left: 0.15rem; border-color: var(--line); background: transparent; color: var(--muted); }
.add-repo--remove:hover { border-color: color-mix(in srgb, var(--rose) 50%, transparent); background: color-mix(in srgb, var(--rose) 12%, transparent); color: var(--rose); }

.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

@media (max-width: 860px) {
  .topbar__inner { flex-wrap: wrap; border-radius: var(--radius-lg); padding: 0.6rem; gap: 0.5rem; }
  .brand { order: 0; }
  .sync { order: 2; }
  .search { order: 3; flex-basis: 100%; }
  .spacer { display: none; }
  .button--primary { margin-left: auto; }
}
</style>
