<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Falling snow for the Christmas theme: a canvas over the whole window that never takes a click.
// Flakes drift with a little sway, and land again at the top once they leave the bottom. With
// "reduce motion" asked by the system, the flakes stay still.

const canvas = ref<HTMLCanvasElement>()

interface Flake {
  x: number
  y: number
  r: number
  speed: number
  sway: number
  phase: number
  alpha: number
}

let flakes: Flake[] = []
let frame = 0
let last = 0
let width = 0
let height = 0
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

function flake(anywhere: boolean): Flake {
  const r = 0.8 + Math.random() ** 2 * 2.8
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -r * 2,
    r,
    // Bigger flakes are nearer, so they fall faster.
    speed: 18 + r * 16 + Math.random() * 10,
    sway: 8 + Math.random() * 18,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.35 + Math.random() * 0.5,
  }
}

function resize() {
  const c = canvas.value
  if (!c) return
  const ratio = window.devicePixelRatio || 1
  width = window.innerWidth
  height = window.innerHeight
  c.width = Math.round(width * ratio)
  c.height = Math.round(height * ratio)
  c.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0)
  // About one flake per 9,000 px², at most 220.
  const count = Math.min(220, Math.round((width * height) / 9000))
  flakes = Array.from({ length: count }, (_, i) => flakes[i] ?? flake(true))
  if (reduced.matches) draw(0)
}

function draw(dt: number) {
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#ffffff'
  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i]
    f.y += f.speed * dt
    f.phase += dt * 0.9
    if (f.y - f.r > height) flakes[i] = flake(false)
    ctx.globalAlpha = f.alpha
    ctx.beginPath()
    ctx.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function tick(now: number) {
  // A hidden tab pauses requestAnimationFrame: cap the step so flakes do not jump on return.
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
  last = now
  draw(dt)
  frame = requestAnimationFrame(tick)
}

function start() {
  cancelAnimationFrame(frame)
  last = 0
  if (reduced.matches) draw(0)
  else frame = requestAnimationFrame(tick)
}

onMounted(() => {
  resize()
  start()
  window.addEventListener('resize', resize)
  reduced.addEventListener('change', start)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', resize)
  reduced.removeEventListener('change', start)
})
</script>

<template>
  <canvas ref="canvas" class="snowfall" aria-hidden="true" />
</template>

<style scoped>
/* Above the board and the issue drawer (30), under the full-screen issue form (40) so typing stays calm. */
.snowfall { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 35; pointer-events: none; }
</style>
