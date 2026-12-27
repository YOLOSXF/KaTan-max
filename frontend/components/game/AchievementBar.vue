<script setup lang="ts">
import { computed } from 'vue'
import { snapshot } from '../../state/game'
import { badgeRows } from '../../state/hud'

// Mounted inside the fixed #badgeBar host; Vue owns only its inner content.
// Holders come from snapshot.longest / snapshot.army as-is (server-decided).
const badges = computed(() => {
  const state = snapshot.value
  return state ? badgeRows(state) : { road: '等待 5 段连路', army: '等待 3 张骑士' }
})
</script>

<template>
  <div class="achievement"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 20 4-16m6 0 4 16M12 5v3m0 3v3m0 3v3"/></svg> 最长道路 · +2<b>{{ badges.road }}</b></div>
  <div class="achievement"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6ZM12 7v9M8 11h8"/></svg> 最大骑士团 · +2<b>{{ badges.army }}</b></div>
</template>
