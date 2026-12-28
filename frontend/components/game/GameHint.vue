<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { snapshot } from '../../state/game'
import { gameHint } from '../../state/gameView'
import { boardSelection } from '../../state/boardSelection'

// The board hint is a Vue-rendered text (#hint keeps its id and role="status" in
// index.html; the classic page is the mount target only, so #hint stays the
// stable node the resource animation measures). The text priority is the pure
// gameHint() of state/gameView: setup, own discard, waiting discard, robber,
// steal, free road, selection mode, over, own turn, waiting player, plus the
// own large-map mobile pinch hint. Selection changes update the text without a
// full page render.
const viewportWidth = ref(window.innerWidth)
const text = computed(() => gameHint({
  snapshot: snapshot.value, mode: boardSelection.mode, innerWidth: viewportWidth.value,
}))
function onResize() { viewportWidth.value = window.innerWidth }
onMounted(() => window.addEventListener('resize', onResize, { passive: true }))
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
</script>

<template>{{ text }}</template>
