<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { createBackup, downloadBackup, readBackup, restoreBackup, type Backup } from '../backup'
import { pending, resetEverything, state, type Theme } from '../store'

const dialog = ref<HTMLDialogElement>()
const confirming = ref(false)
onMounted(() => dialog.value?.showModal())

// ---------- backup ----------
const includeTokens = ref(false)
const exporting = ref(false)
const fileInput = ref<HTMLInputElement>()
const incoming = ref<Backup | null>(null)
const backupError = ref('')
const restoring = ref(false)

async function exportData() {
  exporting.value = true
  backupError.value = ''
  try {
    downloadBackup(await createBackup(includeTokens.value))
  } catch (error) {
    backupError.value = error instanceof Error ? error.message : String(error)
  } finally {
    exporting.value = false
  }
}

async function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // picking the same file again still triggers a change
  if (!file) return
  backupError.value = ''
  incoming.value = null
  try {
    incoming.value = await readBackup(file)
  } catch (error) {
    backupError.value = error instanceof Error ? error.message : String(error)
  }
}

const pendingCount = (backup: Backup) => {
  try {
    const outbox = JSON.parse(backup.settings['squadron-ide:pending-changes'] ?? '{}') as Record<string, unknown[]>
    return Object.values(outbox).reduce((total, changes) => total + (Array.isArray(changes) ? changes.length : 0), 0)
  } catch {
    return 0
  }
}

async function importData() {
  if (!incoming.value) return
  restoring.value = true
  await restoreBackup(incoming.value)
}

function close() {
  state.options = false
}

/** Each card previews its theme with its own colors, whatever theme is active. */
const THEMES: { id: Theme; name: string; description: string; colors: { bg: string; panel: string; text: string; accents: string[] } }[] = [
  {
    id: 'squadron',
    name: 'Squadron',
    description: 'Deep slate and sky blue, from the Squadron logo.',
    colors: { bg: '#0b1120', panel: '#0f172a', text: '#e2e8f0', accents: ['#38bdf8', '#818cf8', '#f472b6', '#fbbf24', '#34d399'] },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    description: 'The Dracula palette: purple, pink, cyan, and green on dark grey.',
    colors: { bg: '#282a36', panel: '#44475a', text: '#f8f8f2', accents: ['#bd93f9', '#ff79c6', '#8be9fd', '#50fa7b', '#ffb86c'] },
  },
]
</script>

<template>
  <dialog ref="dialog" class="dialog" aria-labelledby="options-title" @close="close" @cancel.prevent="close">
    <div class="dialog__inner glass">
      <header class="dialog__head">
        <div>
          <p class="kicker">Squadron Vibe</p>
          <h2 id="options-title">Options</h2>
        </div>
        <button class="icon-button" type="button" aria-label="Close" @click="close">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" /></svg>
        </button>
      </header>

      <div class="dialog__body">
        <section aria-labelledby="theme-title">
          <h3 id="theme-title" class="section__title">Theme</h3>
          <p class="section__hint">Remembered in this browser.</p>
          <div class="themes" role="radiogroup" aria-labelledby="theme-title">
            <label v-for="t in THEMES" :key="t.id" class="theme" :class="{ 'theme--on': state.theme === t.id }">
              <input v-model="state.theme" type="radio" name="theme" :value="t.id" />
              <span class="preview" :style="{ background: t.colors.bg }" aria-hidden="true">
                <span class="preview__bar" :style="{ background: t.colors.panel }">
                  <span class="preview__dot" :style="{ background: t.colors.accents[0] }" />
                  <span class="preview__line" :style="{ background: t.colors.text }" />
                </span>
                <span class="preview__cards">
                  <span v-for="c in t.colors.accents.slice(0, 3)" :key="c" class="preview__card" :style="{ background: t.colors.panel, borderColor: c }">
                    <span class="preview__line preview__line--short" :style="{ background: c }" />
                    <span class="preview__line" :style="{ background: t.colors.text, opacity: 0.7 }" />
                  </span>
                </span>
                <span class="preview__swatches">
                  <span v-for="c in t.colors.accents" :key="c" :style="{ background: c }" />
                </span>
              </span>
              <span class="theme__name">
                {{ t.name }}
                <span v-if="state.theme === t.id" class="label tone-mint">active</span>
              </span>
              <span class="theme__desc">{{ t.description }}</span>
            </label>
          </div>
        </section>

        <section aria-labelledby="offline-title">
          <h3 id="offline-title" class="section__title">Offline</h3>
          <p class="section__hint">
            Everything synced is cached in this browser. Offline, the app works from the cache: new issues, edits,
            comments, and closing or reopening are kept as pending changes and sent at the next sync. Queueing an
            issue, removing it from the queue, and retrying need a connection.
          </p>
          <label class="switch">
            <input v-model="state.workOffline" type="checkbox" />
            <span class="switch__track" />
            <span>
              <b>Work offline</b>
              <span class="hint">
                {{ state.workOffline
                  ? `Nothing is sent to GitHub. ${pending.length ? `${pending.length} pending change(s) in this repository.` : 'No pending change in this repository.'}`
                  : 'Turn on to stop syncing with GitHub. Turning it off sends the pending changes.' }}
              </span>
            </span>
          </label>
        </section>

        <section aria-labelledby="backup-title">
          <h3 id="backup-title" class="section__title">Backup</h3>
          <p class="section__hint">
            Export everything this app keeps in this browser to a file: repositories, cached data, pending changes, and
            preferences. Import a backup to restore it here or on another computer.
          </p>

          <div class="backup">
            <label class="switch">
              <input v-model="includeTokens" type="checkbox" />
              <span class="switch__track" />
              <span>
                <b>Include tokens</b>
                <span class="hint">
                  {{ includeTokens
                    ? 'The file will contain your GitHub tokens in plain text: anyone who gets it can use them. Keep it private.'
                    : 'Without tokens, imported repositories must be added again with a token (their cached data is kept).' }}
                </span>
              </span>
            </label>
            <div class="backup__actions">
              <button class="button button--sky" type="button" :disabled="exporting" @click="exportData">
                {{ exporting ? 'Exporting…' : 'Export data' }}
              </button>
              <button class="button" type="button" :disabled="restoring" @click="fileInput?.click()">Import data…</button>
              <input ref="fileInput" class="visually-hidden" type="file" accept=".json,application/json" @change="pickFile" />
            </div>

            <p v-if="backupError" class="failure" role="alert">{{ backupError }}</p>

            <div v-if="incoming" class="confirm confirm--import" role="alert">
              <p><b>Import this backup?</b> It replaces all the data of this app in this browser, then the app restarts.</p>
              <ul>
                <li>Exported {{ new Date(incoming.exportedAt).toLocaleString() }}</li>
                <li>
                  {{ incoming.repositories.length }} {{ incoming.repositories.length === 1 ? 'repository' : 'repositories' }}:
                  {{ incoming.repositories.map((r) => `${r.owner}/${r.name}`).join(', ') || 'none' }}
                </li>
                <li v-if="incoming.repositories.some((r) => !r.token)">
                  Without a token, so to add again: {{ incoming.repositories.filter((r) => !r.token).map((r) => `${r.owner}/${r.name}`).join(', ') }}
                </li>
                <li>{{ incoming.cache.length }} cached {{ incoming.cache.length === 1 ? 'repository' : 'repositories' }} · {{ pendingCount(incoming) }} pending change(s)</li>
              </ul>
              <div class="confirm__actions">
                <button class="button button--ghost" type="button" :disabled="restoring" @click="incoming = null">Cancel</button>
                <button class="button button--primary" type="button" :disabled="restoring" @click="importData">
                  {{ restoring ? 'Importing…' : 'Replace my data' }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section class="danger" aria-labelledby="reset-title">
          <h3 id="reset-title" class="section__title">Reset Squadron Vibe</h3>
          <p class="section__hint">
            Forgets everything this app stored in this browser: every repository and its token, the cache, pending
            changes not sent yet, the theme, folded columns, backlog order, and timeline filter. The app restarts on the onboarding screen. Nothing changes on
            GitHub.
          </p>
          <button v-if="!confirming" class="button button--bad" type="button" @click="confirming = true">Reset everything…</button>
          <div v-else class="confirm" role="alert">
            <p><b>Reset Squadron Vibe now?</b> Your tokens are forgotten: you will need them to add your repositories again.</p>
            <div class="confirm__actions">
              <button class="button button--ghost" type="button" @click="confirming = false">Cancel</button>
              <button class="button button--danger" type="button" @click="resetEverything">Reset everything</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dialog { padding: 0; border: none; background: transparent; color: inherit; width: min(620px, calc(100% - 2 * var(--gutter))); overflow: visible; }
.dialog::backdrop { background: color-mix(in srgb, var(--well) 70%, transparent); backdrop-filter: blur(4px); }
.dialog__inner { display: flex; flex-direction: column; max-height: calc(100vh - 2 * var(--gutter)); background: color-mix(in srgb, var(--bg) 94%, transparent); box-shadow: 0 30px 80px -30px color-mix(in srgb, var(--sky-mid) 70%, transparent); animation: pop-in 320ms var(--easing); }
.dialog__head { display: flex; justify-content: space-between; gap: 1rem; padding: 1.3rem 1.5rem 0.8rem; }
.dialog__head h2 { font-size: 1.6rem; font-weight: 900; letter-spacing: -0.03em; margin-top: 0.35rem; }
.dialog__body { overflow-y: auto; padding: 0.2rem 1.5rem 1.5rem; display: grid; gap: 1.6rem; }

.section__title { font-size: 1.05rem; font-weight: 800; }
.switch b { font-size: 0.88rem; color: var(--strong); }
.hint { display: block; font-size: 0.78rem; color: var(--muted); }
.section__hint { margin: 0.25rem 0 0.8rem; font-size: 0.82rem; color: var(--muted); }

.themes { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.8rem; }
.theme {
  display: grid;
  gap: 0.45rem;
  padding: 0.7rem;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--slate) 60%, transparent);
  cursor: pointer;
  transition: border-color 200ms var(--easing), transform 200ms var(--easing);
}
.theme:hover { transform: translateY(-2px); }
.theme input { position: absolute; opacity: 0; pointer-events: none; }
.theme:focus-within { outline: 2px solid var(--sky); outline-offset: 2px; }
.theme--on { border-color: var(--sky); box-shadow: 0 0 0 1px var(--sky); }
.theme__name { display: flex; align-items: center; gap: 0.5rem; font-weight: 800; color: var(--strong); }
.theme__desc { font-size: 0.78rem; color: var(--muted); line-height: 1.4; }

.preview { display: grid; gap: 6px; padding: 8px; border-radius: 10px; height: 104px; overflow: hidden; }
.preview__bar { display: flex; align-items: center; gap: 6px; height: 16px; padding: 0 6px; border-radius: 999px; }
.preview__dot { width: 7px; height: 7px; border-radius: 50%; }
.preview__line { display: block; height: 4px; width: 60%; border-radius: 2px; }
.preview__line--short { width: 35%; }
.preview__cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
.preview__card { display: grid; gap: 5px; align-content: start; padding: 6px; height: 40px; border-radius: 6px; border: 1px solid; }
.preview__swatches { display: flex; gap: 4px; }
.preview__swatches span { flex: 1; height: 6px; border-radius: 3px; }

.backup { display: grid; gap: 0.8rem; }
.backup__actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.failure { margin: 0; padding: 0.6rem 0.85rem; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--rose) 45%, transparent); background: color-mix(in srgb, var(--rose) 8%, transparent); color: var(--rose); font-size: 0.84rem; }
.confirm--import { border-color: color-mix(in srgb, var(--sky) 45%, transparent); background: color-mix(in srgb, var(--sky) 6%, transparent); }
.confirm--import ul { margin: 0; padding-left: 1.1rem; font-size: 0.82rem; color: var(--muted); display: grid; gap: 0.2rem; overflow-wrap: anywhere; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.danger { padding: 1rem 1.1rem 1.1rem; border-radius: var(--radius); border: 1px solid color-mix(in srgb, var(--rose) 40%, transparent); background: color-mix(in srgb, var(--rose) 5%, transparent); }
.danger .section__title { color: var(--rose); }
.confirm { display: grid; gap: 0.7rem; padding: 0.8rem 0.9rem; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--rose) 50%, transparent); background: color-mix(in srgb, var(--rose) 8%, transparent); }
.confirm p { margin: 0; font-size: 0.86rem; }
.confirm b { color: var(--strong); }
.confirm__actions { display: flex; justify-content: flex-end; gap: 0.5rem; }
.button--danger { border: none; background: var(--rose); color: var(--well); }
.button--danger:hover:not(:disabled) { box-shadow: 0 10px 30px -10px var(--rose); }

@media (max-width: 560px) {
  .themes { grid-template-columns: 1fr; }
}
</style>
