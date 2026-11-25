<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { state } from '../store'
import AddRepoForm from './AddRepoForm.vue'

const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())

function close() {
  state.addingRepo = false
}
</script>

<template>
  <dialog ref="dialog" class="dialog" aria-labelledby="add-repo-title" @close="close" @cancel.prevent="close">
    <div class="dialog__inner glass">
      <header class="dialog__head">
        <div>
          <p class="kicker">Repositories</p>
          <h2 id="add-repo-title">Add a repository</h2>
        </div>
        <button class="icon-button" type="button" aria-label="Close" @click="close">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" /></svg>
        </button>
      </header>
      <div class="dialog__body">
        <AddRepoForm cancellable @added="close" @cancel="close" />
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dialog {
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  width: min(540px, calc(100% - 2 * var(--gutter)));
  overflow: visible;
}
.dialog::backdrop { background: color-mix(in srgb, var(--well) 70%, transparent); backdrop-filter: blur(4px); }
.dialog__inner {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 2 * var(--gutter));
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  box-shadow: 0 30px 80px -30px color-mix(in srgb, var(--sky-mid) 70%, transparent);
  animation: pop-in 320ms var(--easing);
}
.dialog__head { display: flex; justify-content: space-between; gap: 1rem; padding: 1.3rem 1.5rem 0.8rem; }
.dialog__head h2 { font-size: 1.6rem; font-weight: 900; letter-spacing: -0.03em; margin-top: 0.35rem; }
.dialog__body { overflow-y: auto; padding: 0.3rem 1.5rem 1.4rem; }
</style>
