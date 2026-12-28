<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { attachBuildPreview, buildPreview, hideBuildPreview } from './buildPreview'
import { BUILD_ART, type BuildArtKey } from './buildArt'

// The single build cost-card preview, mounted as a child of ActionBar so that
// unmounting the action bar unmounts the preview with it. It is teleported to
// the trailing existing `#buildCardPreview` host element (outside #game; Vue
// moves the host's placeholder text node there and teleports the original
// <img> + note children into it, so the host keeps its id/class and stays the
// positioned element). Placement keeps the original geometry (centered over
// the button, above the action bar, clamped to the viewport). Visibility lives
// in one reactive state; this component is its only DOM adapter.
const img = ref<HTMLImageElement | null>(null)
let anchor: HTMLElement | null = null
let frame = 0
// The cost-card host keeps its id/class/aria-hidden in index.html; position is
// written on the host itself (the same element the classic page positioned)
// with the original placement formula.
const host = () => document.getElementById('buildCardPreview')

function place() {
  const el = host()
  const btn = anchor
  if (!el || !btn || !buildPreview.visible || !btn.isConnected) return
  const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight
  const margin = 10
  const left = Math.max(margin, Math.min(innerWidth - w - margin, r.left + r.width / 2 - w / 2))
  const bar = btn.closest('#actionbar')
  const anchorTop = bar ? Math.min(r.top, bar.getBoundingClientRect().top) : r.top
  let top = anchorTop - h - 12
  if (top < margin) top = Math.min(innerHeight - h - margin, r.bottom + 12)
  el.style.left = `${Math.round(left)}px`
  el.style.top = `${Math.round(Math.max(margin, top))}px`
}

function show(kind: BuildArtKey, cost: string) {
  const el = host()
  if (!el) return
  const art = BUILD_ART[kind]
  const target = img.value
  if (target && target.getAttribute('src') !== art.card) {
    target.src = art.card
    target.alt = art.alt
  }
  const note = el.querySelector<HTMLElement>('.build-card-note')
  const hint = kind === 'buyDev' ? '点击购买一张发展卡' : '点击后选择建造位置'
  if (note) note.textContent = cost ? `${cost} · ${hint}` : hint
  anchor = document.querySelector<HTMLElement>(`#actionbar .build-btn[data-build="${kind}"]`)
  place()
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(place)
  if (target) target.onload = () => place()
}

function hide() {
  cancelAnimationFrame(frame)
  frame = 0
  anchor = null
}

let detach: (() => void) | null = null
onMounted(() => {
  detach = attachBuildPreview({ show, hide })
})
onUnmounted(() => {
  cancelAnimationFrame(frame)
  detach?.()
  detach = null
  anchor = null
})

// Host adapter: the host element keeps its id/class; `is-visible` reflects the
// controller state.
watch(() => buildPreview.visible, visible => { host()?.classList.toggle('is-visible', visible) }, { flush: 'post' })
watch(() => buildPreview.suspended, suspended => { if (suspended) hideBuildPreview() }, { flush: 'post' })
</script>

<template>
  <Teleport to="#buildCardPreview">
    <img ref="img" alt="" draggable="false" /><div class="build-card-note"></div>
  </Teleport>
</template>
