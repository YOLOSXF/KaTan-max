<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { snapshot } from '../../state/game'
import { infoOpen, sidebarGoal, statsOpen } from '../../state/hud'
import AchievementBar from './AchievementBar.vue'
import BankBar from './BankBar.vue'
import DiceStats from './DiceStats.vue'

// Never mounts over #side: the heading/badge/bank/stats hosts stay fixed
// elements in index.html and #playerCards remains PlayerPanel's own root.
// This component renders into display:contents hosts and acts as the single
// host adapter for the two hosts with dynamic state (#diceStats.hidden and
// #game.info-open). It only toggles info-open; spectating/hidden/inert are
// owned elsewhere and never touched here.
const goal = computed(() => sidebarGoal(snapshot.value))
// Single host adapter: only these effects write #diceStats.hidden and the
// info-open class. The class toggle never touches spectating/hidden/inert.
const game = document.getElementById('game')!
const statsHost = document.getElementById('diceStats')!
watchEffect(() => { statsHost.hidden = !statsOpen.value })
watchEffect(() => { game.classList.toggle('info-open', infoOpen.value) })
</script>

<template>
  <!-- Mounted on the display:contents heading host: renders the original
       heading children in place; #side itself is never a mount target. -->
  <span class="eyebrow">开拓者</span><span id="gameGoal">{{ goal }}</span>
  <Teleport to="#badgeBar"><AchievementBar /></Teleport>
  <Teleport to="#bankBar"><BankBar /></Teleport>
  <Teleport to="#diceStats"><DiceStats /></Teleport>
</template>
