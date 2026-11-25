<script setup lang="ts">
import { state } from '../store'
import { MARK_URL } from '../utils'
import AddRepoForm from './AddRepoForm.vue'
</script>

<template>
  <button class="icon-button onboarding__options" type="button" title="Options" aria-label="Options" @click="state.options = true">
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 10.16 1.29l.288 1.107c.018.066.079.158.212.224.231.114.454.243.668.386.123.082.233.09.299.071l1.103-.303c.644-.176 1.392.021 1.82.63.27.385.506.792.704 1.218.315.675.111 1.422-.364 1.891l-.814.806c-.049.048-.098.147-.088.294.016.257.016.515 0 .772-.01.147.038.246.088.294l.814.806c.475.469.679 1.216.364 1.891a7.977 7.977 0 0 1-.704 1.217c-.428.61-1.176.807-1.82.63l-1.102-.302c-.067-.019-.177-.011-.3.071a5.909 5.909 0 0 1-.668.386c-.133.066-.194.158-.211.224l-.29 1.106c-.168.646-.715 1.196-1.458 1.26a8.006 8.006 0 0 1-1.402 0c-.743-.064-1.289-.614-1.458-1.26l-.289-1.106c-.018-.066-.079-.158-.212-.224a5.738 5.738 0 0 1-.668-.386c-.123-.082-.233-.09-.299-.071l-1.103.303c-.644.176-1.392-.021-1.82-.63a8.12 8.12 0 0 1-.704-1.218c-.315-.675-.111-1.422.363-1.891l.815-.806c.05-.048.098-.147.088-.294a6.214 6.214 0 0 1 0-.772c.01-.147-.038-.246-.088-.294l-.815-.806C.635 6.045.431 5.298.746 4.623a7.92 7.92 0 0 1 .704-1.217c.428-.61 1.176-.807 1.82-.63l1.102.302c.067.019.177.011.3-.071.214-.143.437-.272.668-.386.133-.066.194-.158.211-.224l.29-1.106C6.009.645 6.556.095 7.299.03 7.53.01 7.764 0 8 0Zm-.571 1.525c-.036.003-.108.036-.137.146l-.289 1.105c-.147.561-.549.967-.998 1.189-.173.086-.34.183-.5.29-.417.278-.97.423-1.529.27l-1.103-.303c-.109-.03-.175.016-.195.045-.22.312-.412.644-.573.99-.014.031-.021.11.059.19l.815.806c.411.406.562.957.53 1.456a4.709 4.709 0 0 0 0 .582c.032.499-.119 1.05-.53 1.456l-.815.806c-.081.08-.073.159-.059.19.162.346.353.677.573.989.02.03.085.076.195.046l1.102-.303c.56-.153 1.113-.008 1.53.27.161.107.328.204.501.29.447.222.85.629.997 1.189l.289 1.105c.029.109.101.143.137.146a6.6 6.6 0 0 0 1.142 0c.036-.003.108-.036.137-.146l.289-1.105c.147-.561.549-.967.998-1.189.173-.086.34-.183.5-.29.417-.278.97-.423 1.529-.27l1.103.303c.109.029.175-.016.195-.045.22-.313.411-.644.573-.99.014-.031.021-.11-.059-.19l-.815-.806c-.411-.406-.562-.957-.53-1.456a4.709 4.709 0 0 0 0-.582c-.032-.499.119-1.05.53-1.456l.815-.806c.081-.08.073-.159.059-.19a6.464 6.464 0 0 0-.573-.989c-.02-.03-.085-.076-.195-.046l-1.102.303c-.56.153-1.113.008-1.53-.27a4.44 4.44 0 0 0-.501-.29c-.447-.222-.85-.629-.997-1.189l-.289-1.105c-.029-.11-.101-.143-.137-.146a6.6 6.6 0 0 0-1.142 0ZM11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9.5 8a1.5 1.5 0 1 0-3.001.001A1.5 1.5 0 0 0 9.5 8Z" /></svg>
  </button>
  <main class="onboarding">
    <section class="hero">
      <img class="hero__mark" :src="MARK_URL" alt="" width="84" height="72" />
      <p class="brand">SQUADRON <span class="gradient-text">VIBE</span></p>
      <h1>Connect your <span class="gradient-text">first repository</span></h1>
      <p class="lead">
        Write requirements next to your docs, queue issues for the coder, reviewer, and tester, and follow every
        Squadron run from one board.
      </p>

      <ol class="steps">
        <li>
          <span class="steps__num">1</span>
          <div>
            <b>Use a Squadron repository</b>
            <p>A repository created from the Squadron template, where <strong>Squadron Setup</strong> has run (it creates the labels).</p>
          </div>
        </li>
        <li>
          <span class="steps__num">2</span>
          <div>
            <b>Create a fine-grained token</b>
            <p>
              On <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">GitHub token settings</a>,
              for that repository only, with the permissions listed in the form.
            </p>
          </div>
        </li>
        <li>
          <span class="steps__num">3</span>
          <div>
            <b>Add it here</b>
            <p>The token is checked against the repository, then stays in this browser. It is only sent to GitHub.</p>
          </div>
        </li>
      </ol>
    </section>

    <section class="card glass" aria-labelledby="first-repo-title">
      <p class="kicker">Get started</p>
      <h2 id="first-repo-title">Add a repository</h2>
      <AddRepoForm submit-label="Connect repository" />
    </section>
  </main>
</template>

<style scoped>
.onboarding {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 480px);
  gap: clamp(2rem, 5vw, 5rem);
  align-items: center;
  min-height: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: clamp(1.5rem, 5vw, 4rem) clamp(var(--gutter), 4vw, 3rem);
  overflow-y: auto;
}
.onboarding__options { position: fixed; top: var(--gutter); right: var(--gutter); z-index: 5; }
.hero__mark { filter: drop-shadow(0 0 22px color-mix(in srgb, var(--sky) 55%, transparent)); animation: float 6s ease-in-out infinite; }
@keyframes float { 50% { transform: translateY(-8px); } }
.brand { margin: 1rem 0 1.2rem; color: var(--strong); font-weight: 900; letter-spacing: 0.32em; font-size: 0.85rem; }
.brand .gradient-text { letter-spacing: 0.2em; }
.hero h1 { font-size: clamp(2.2rem, 5.5vw, 4rem); font-weight: 900; letter-spacing: -0.04em; line-height: 1.02; }
.lead { max-width: 34em; margin: 1.2rem 0 2rem; font-size: 1.1rem; color: var(--muted); }
.steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 1rem; max-width: 36em; }
.steps li { display: flex; gap: 0.9rem; align-items: flex-start; }
.steps__num {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-family: var(--mono);
  font-weight: 700;
  font-size: 0.85rem;
  color: var(--sky);
  border: 1px solid color-mix(in srgb, var(--sky) 45%, transparent);
  background: color-mix(in srgb, var(--sky) 10%, transparent);
}
.steps b { color: var(--strong); }
.steps p { margin: 0.15rem 0 0; color: var(--muted); font-size: 0.9rem; }
.steps strong { color: var(--text); }
.card {
  display: grid;
  gap: 0.6rem;
  padding: 1.6rem;
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  box-shadow: 0 30px 80px -40px color-mix(in srgb, var(--sky-mid) 80%, transparent);
}
.card h2 { font-size: 1.6rem; font-weight: 900; letter-spacing: -0.03em; margin-bottom: 0.6rem; }
@media (max-width: 900px) {
  .onboarding { grid-template-columns: 1fr; align-items: start; }
}
</style>
