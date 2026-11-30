<script setup lang="ts">
import { computed } from 'vue'
import { STEP_META, fixRoundsText, stepTotal } from '../aiUnits'
import type { AiUnits } from '../types'
import { modelText, timeAgo } from '../utils'

// The AI Units of one issue (issue overview): total, formula, and each agent step.
const props = defineProps<{ units: AiUnits }>()

const model = computed(() =>
  props.units.model && props.units.tier ? modelText({ id: props.units.model, cost: props.units.tier }) : 'Default model, counted as medium cost',
)
const stepName = (step: AiUnits['steps'][number]) => (step.fix ? 'Fix' : STEP_META[step.step].title)
</script>

<template>
  <section class="panel ai">
    <div class="panel__head">
      <p class="kicker" style="--accent: var(--coral)">AI Units</p>
      <span class="label" :class="units.final ? 'tone-mint' : 'tone-amber'" :title="units.final ? 'Computed when the issue was done' : 'Grows with each agent step'">
        {{ units.final ? 'Final' : 'So far' }}
      </span>
    </div>

    <div class="ai__summary">
      <p class="ai__total"><b>{{ units.total }}</b> AI Units</p>
      <p class="ai__formula">
        {{ units.base }} base × {{ units.multiplier }}
        <span class="muted">· {{ model }}</span>
      </p>
    </div>

    <template v-if="units.steps.length">
      <div class="ai__bar" role="img" :aria-label="units.steps.map((s) => `${stepName(s)} ${stepTotal(units, s)}`).join(', ')">
        <span
          v-for="(s, i) in units.steps"
          :key="i"
          :style="{ flexGrow: s.units, background: `var(--ai-${s.step})` }"
          :title="`${stepName(s)}: ${stepTotal(units, s)} AI Units`"
        />
      </div>
      <ol class="ai__steps">
        <li v-for="(s, i) in units.steps" :key="i">
          <span class="swatch" :style="{ background: `var(--ai-${s.step})` }" aria-hidden="true" />
          <span class="ai__step">{{ stepName(s) }}</span>
          <span class="muted ai__when">{{ timeAgo(s.at) }}</span>
          <span class="ai__units"><span class="muted">{{ s.units }} × {{ units.multiplier }} =</span> <b>{{ stepTotal(units, s) }}</b></span>
        </li>
      </ol>
      <p v-if="units.fixRounds" class="ai__note">
        {{ fixRoundsText(units.fixRounds) }} after a failed review or test.
      </p>
    </template>
    <p v-else class="ai__note">
      No agent step found: this issue was done before the label history the app reads (the latest 300 label events).
    </p>
  </section>
</template>

<style scoped>
.panel__head { display: flex; align-items: center; justify-content: space-between; }
.ai__summary { display: flex; align-items: baseline; justify-content: space-between; gap: 0.4rem 1rem; flex-wrap: wrap; }
.ai__total { margin: 0; color: var(--muted); font-size: 0.85rem; }
.ai__total b { font-size: 1.7rem; font-weight: 900; color: var(--strong); letter-spacing: -0.02em; margin-right: 0.2rem; }
.ai__formula { margin: 0; font-size: 0.8rem; color: var(--text); }
.ai__bar { display: flex; gap: 2px; height: 10px; border-radius: 4px; overflow: hidden; }
.ai__bar span { flex-basis: 0; min-width: 4px; }
.ai__steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; font-size: 0.82rem; }
.ai__steps li { display: grid; grid-template-columns: auto 1fr auto auto; align-items: center; gap: 0.6rem; }
.swatch { width: 10px; height: 10px; border-radius: 3px; }
.ai__step { color: var(--text); }
.ai__when { font-size: 0.76rem; }
.ai__units { min-width: 6.5em; text-align: right; font-variant-numeric: tabular-nums; }
.ai__units b { color: var(--strong); }
.ai__note { margin: 0; font-size: 0.78rem; color: var(--muted); }
</style>
