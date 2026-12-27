<script setup lang="ts">
import { computed } from 'vue'
import { botProgress, playerColor, snapshot } from '../../state/game'
import { BOT_PHASE_LABELS, BOT_TOOL_LABELS } from '../../state/hud'

// Renders the fixed #botProgress box (role=status, aria-live=polite) inside
// GameLog's .logbox template. It subscribes directly to the botProgress
// shallowRef: updateBotProgress already filters by gameId/runId, so a late done
// for an old run never clears the current activity, and disconnect/new game/
// winner clear the ref through state. Only public fields are displayed; the
// hidden attribute is bound here and nowhere else.
const view = computed(() => {
  const state = snapshot.value
  const activity = botProgress.value
  if (!state || !activity || state.winner != null) return null
  const player = state.players[activity.actor]
  if (!player) return null
  return {
    name: player.name,
    seat: activity.actor + 1,
    color: playerColor(player.color),
    phase: BOT_PHASE_LABELS[activity.phase] ?? BOT_PHASE_LABELS.thinking,
    tools: activity.tools.filter(tool => Object.hasOwn(BOT_TOOL_LABELS, tool)).map(tool => BOT_TOOL_LABELS[tool]!),
  }
})
</script>

<template>
  <div id="botProgress" role="status" aria-live="polite" :hidden="view === null">
    <template v-if="view">
      <div class="bot-progress-head"><span class="bot-progress-dot"></span><b :style="{ color: view.color }">{{ view.name }} · {{ view.seat }} 号</b><span>{{ view.phase }}…</span></div>
      <div v-if="view.tools.length" class="thought-tools"><span v-for="label in view.tools" :key="label">已查 {{ label }}</span></div>
      <small v-else>正在整理公开局势和自己的短期目标</small>
    </template>
  </div>
</template>
