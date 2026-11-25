<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { project, state, updateToken } from '../store'

// Replaces the token of the current repository. The current token is never shown.
const dialog = ref<HTMLDialogElement>()
const token = ref('')
const remember = ref(project.value.remember)
const showToken = ref(false)
const tried = ref(false)
const checking = ref(false)
const failure = ref('')

const tokenError = computed(() => {
  if (!token.value.trim()) return 'Enter the new GitHub token.'
  if (/\s/.test(token.value.trim())) return 'A token has no spaces.'
  return ''
})

onMounted(() => dialog.value?.showModal())

function close() {
  state.editingToken = false
}

async function submit() {
  tried.value = true
  failure.value = ''
  if (tokenError.value || checking.value) return
  checking.value = true
  try {
    await updateToken(project.value.id, token.value.trim(), remember.value)
    token.value = ''
    close()
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <dialog ref="dialog" class="dialog" aria-labelledby="token-title" @close="close" @cancel.prevent="close">
    <form class="dialog__inner glass" novalidate @submit.prevent="submit">
      <header class="dialog__head">
        <div>
          <p class="kicker">{{ project.owner }}/{{ project.name }}</p>
          <h2 id="token-title">Change the token</h2>
        </div>
        <button class="icon-button" type="button" aria-label="Close" @click="close">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" /></svg>
        </button>
      </header>

      <div class="dialog__body">
        <p class="muted small">
          The new token replaces the current one once it is checked against the repository. The current token is never
          shown. Use your own
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a>,
          not <code>SQUADRON_GITHUB_TOKEN</code>.
        </p>

        <div class="field">
          <label class="field__label" for="new-token">New GitHub token<span class="req">*</span></label>
          <div class="secret">
            <input
              id="new-token"
              v-model="token"
              class="input mono"
              :type="showToken ? 'text' : 'password'"
              placeholder="github_pat_…"
              autocomplete="off"
              spellcheck="false"
              autofocus
              :aria-invalid="tried && !!tokenError"
              aria-describedby="new-token-error"
            />
            <button class="button button--small button--ghost" type="button" :aria-pressed="showToken" @click="showToken = !showToken">
              {{ showToken ? 'Hide' : 'Show' }}
            </button>
          </div>
          <p v-if="tried && tokenError" id="new-token-error" class="error">{{ tokenError }}</p>
        </div>

        <label class="switch">
          <input v-model="remember" type="checkbox" />
          <span class="switch__track" />
          <span>
            <b>Remember on this device</b>
            <span class="hint">
              {{ remember
                ? 'Kept in this browser until you remove the repository. Anyone using this browser profile can read it.'
                : 'Forgotten when this tab closes.' }}
            </span>
          </span>
        </label>

        <p v-if="failure" class="failure" role="alert">{{ failure }} The current token is unchanged.</p>
      </div>

      <footer class="dialog__foot">
        <button class="button button--ghost" type="button" @click="close">Cancel</button>
        <button class="button button--primary" type="submit" :disabled="checking">{{ checking ? 'Checking access…' : 'Save token' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.dialog { padding: 0; border: none; background: transparent; color: inherit; width: min(500px, calc(100% - 2 * var(--gutter))); overflow: visible; }
.dialog::backdrop { background: color-mix(in srgb, var(--well) 70%, transparent); backdrop-filter: blur(4px); }
.dialog__inner { display: flex; flex-direction: column; max-height: calc(100vh - 2 * var(--gutter)); background: color-mix(in srgb, var(--bg) 94%, transparent); box-shadow: 0 30px 80px -30px color-mix(in srgb, var(--sky-mid) 70%, transparent); animation: pop-in 320ms var(--easing); }
.dialog__head { display: flex; justify-content: space-between; gap: 1rem; padding: 1.3rem 1.5rem 0.8rem; }
.dialog__head h2 { font-size: 1.6rem; font-weight: 900; letter-spacing: -0.03em; margin-top: 0.35rem; }
.dialog__body { overflow-y: auto; padding: 0.2rem 1.5rem 1.2rem; display: grid; gap: 1.1rem; }
.dialog__body > p { margin: 0; }
.dialog__foot { display: flex; justify-content: flex-end; gap: 0.6rem; padding: 0.9rem 1.5rem; border-top: 1px solid var(--line); }
.small { font-size: 0.82rem; }
.secret { display: flex; gap: 0.5rem; align-items: center; }
.secret .input { flex: 1; min-width: 0; }
.error { margin: 0; font-size: 0.8rem; color: var(--rose); }
.input[aria-invalid='true'] { border-color: color-mix(in srgb, var(--rose) 60%, transparent); }
.switch b { font-size: 0.85rem; color: var(--strong); }
.hint { display: block; font-size: 0.76rem; color: var(--muted); }
.failure { margin: 0; padding: 0.6rem 0.85rem; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--rose) 45%, transparent); background: color-mix(in srgb, var(--rose) 8%, transparent); color: var(--rose); font-size: 0.84rem; }
</style>
