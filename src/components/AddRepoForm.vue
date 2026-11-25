<script setup lang="ts">
import { computed, ref } from 'vue'
import { REPO_PATTERN, addProject, state } from '../store'

// Shared by the onboarding screen and the "add a repository" dialog.
defineProps<{ cancellable?: boolean; submitLabel?: string }>()
const emit = defineEmits<{ added: []; cancel: [] }>()

const repo = ref('')
const token = ref('')
const remember = ref(false)
const showToken = ref(false)
const tried = ref(false)
const checking = ref(false)
const failure = ref('')

// Accept a pasted URL (https://github.com/owner/name or .git) as well as owner/name.
const normalized = computed(() =>
  repo.value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, ''),
)
const repoError = computed(() => {
  if (!normalized.value) return 'Enter the repository name.'
  if (!REPO_PATTERN.test(normalized.value)) return 'Use the owner/name format, for example acme/storefront.'
  if (state.projects.some((p) => p.id.toLowerCase() === normalized.value.toLowerCase())) return 'This repository is already added.'
  return ''
})
const tokenError = computed(() => {
  if (!token.value.trim()) return 'Enter a GitHub token.'
  if (/\s/.test(token.value.trim())) return 'A token has no spaces.'
  return ''
})
const valid = computed(() => !repoError.value && !tokenError.value)

async function submit() {
  tried.value = true
  failure.value = ''
  if (!valid.value || checking.value) return
  checking.value = true
  try {
    await addProject(normalized.value, token.value.trim(), remember.value)
    token.value = ''
    emit('added')
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <form class="repo-form" novalidate @submit.prevent="submit">
    <div class="field">
      <label class="field__label" for="repo-name">Repository<span class="req">*</span></label>
      <p class="field__hint">A repository that uses Squadron, as <code>owner/name</code> or its GitHub URL.</p>
      <input
        id="repo-name"
        v-model="repo"
        class="input mono"
        placeholder="owner/name"
        autocomplete="off"
        spellcheck="false"
        autofocus
        :aria-invalid="tried && !!repoError"
        aria-describedby="repo-error"
      />
      <p v-if="tried && repoError" id="repo-error" class="error">{{ repoError }}</p>
    </div>

    <div class="field">
      <label class="field__label" for="repo-token">GitHub token<span class="req">*</span></label>
      <p class="field__hint">
        Your own
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a>
        for this repository, not <code>SQUADRON_GITHUB_TOKEN</code>.
      </p>
      <div class="secret">
        <input
          id="repo-token"
          v-model="token"
          class="input mono"
          :type="showToken ? 'text' : 'password'"
          placeholder="github_pat_…"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="tried && !!tokenError"
          aria-describedby="token-error"
        />
        <button class="button button--small button--ghost" type="button" :aria-pressed="showToken" @click="showToken = !showToken">
          {{ showToken ? 'Hide' : 'Show' }}
        </button>
      </div>
      <p v-if="tried && tokenError" id="token-error" class="error">{{ tokenError }}</p>
    </div>

    <section class="perms">
      <p class="kicker" style="--accent: var(--amber)">Token permissions</p>
      <ul>
        <li><b>Issues</b> <span class="label tone-amber">read and write</span></li>
        <li><b>Pull requests</b> <span class="label tone-neutral">read</span></li>
        <li><b>Contents</b> <span class="label tone-neutral">read</span></li>
        <li><b>Actions</b> <span class="label tone-neutral">read, optional</span></li>
        <li><b>Metadata</b> <span class="label tone-neutral">read</span></li>
      </ul>
      <p class="muted small">Read-only contents means this app can never push code.</p>
    </section>

    <label class="switch">
      <input v-model="remember" type="checkbox" />
      <span class="switch__track" />
      <span>
        <b>Remember on this device</b>
        <span class="hint">
          {{ remember
            ? 'The token is kept in this browser until you remove the repository. Anyone using this browser profile can read it.'
            : 'The token is forgotten when this tab closes.' }}
        </span>
      </span>
    </label>

    <p v-if="failure" class="failure" role="alert">{{ failure }}</p>

    <div class="repo-form__actions">
      <button v-if="cancellable" class="button button--ghost" type="button" @click="emit('cancel')">Cancel</button>
      <button class="button button--primary" type="submit" :disabled="checking">
        {{ checking ? 'Checking access…' : submitLabel ?? 'Add repository' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.repo-form { display: grid; gap: 1.1rem; }
.secret { display: flex; gap: 0.5rem; align-items: center; }
.secret .input { flex: 1; min-width: 0; }
.error { margin: 0; font-size: 0.8rem; color: var(--rose); }
.input[aria-invalid='true'] { border-color: color-mix(in srgb, var(--rose) 60%, transparent); }
.perms { display: grid; gap: 0.55rem; padding: 0.9rem 1rem; border-radius: var(--radius); border: 1px solid var(--line); background: color-mix(in srgb, var(--slate) 60%, transparent); }
.perms ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
.perms li { display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; }
.perms li b { color: var(--strong); font-weight: 600; }
.perms p { margin: 0; }
.small { font-size: 0.78rem; }
.switch b { font-size: 0.85rem; color: var(--strong); }
.hint { display: block; font-size: 0.76rem; color: var(--muted); }
.failure { margin: 0; padding: 0.6rem 0.85rem; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--rose) 45%, transparent); background: color-mix(in srgb, var(--rose) 8%, transparent); color: var(--rose); font-size: 0.84rem; }
.repo-form__actions { display: flex; justify-content: flex-end; gap: 0.6rem; }
</style>
