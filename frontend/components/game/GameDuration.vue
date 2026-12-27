<script setup lang="ts">
import { computed } from 'vue'
import { snapshot } from '../../state/game'
import { boardSubtitle, gameDurationText } from '../../state/hud'

// Mounted on the stable #boardCaptionHost inside #boardwrap (Vue replaces the
// host's inner content only, so the classic dice/hint/tools siblings survive).
// The duration reads the shared display clock through gameDurationDisplay's
// default `now`: no setInterval, no forced render, no local accumulation;
// endedAt freezes the total.
const subtitle = computed(() => boardSubtitle(snapshot.value))
const duration = computed(() => gameDurationText(snapshot.value))
</script>

<template>
  <div class="board-caption">
    <span class="eyebrow">THE ISLAND</span>
    <span id="boardSubtitle">{{ subtitle }}</span>
    <time id="gameDuration" aria-label="游戏时长">{{ duration }}</time>
  </div>
</template>
