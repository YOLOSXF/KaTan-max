<script setup lang="ts">
import { diceRowsComputed } from '../../state/hud'

// Mounted inside the fixed #diceStats host; GameSidebar's host adapter owns
// the host's hidden attribute. The computed keeps receiving state while the
// panel is closed, so reopening always shows the latest tally.
const dice = diceRowsComputed()
</script>

<template>
  <div style="font-size:12px;color:var(--muted);margin-bottom:6px">骰子统计（共 {{ dice.total }} 次 · 白线 = 理论概率）</div>
  <div v-for="row in dice.rows" :key="row.n" class="srow">
    <span>{{ row.n }}{{ row.hot ? '🔥' : '' }}</span>
    <span class="sbar"><span class="sfill" :style="{ width: row.fill + '%' }"></span><span class="smark" :style="{ left: row.mark + '%' }"></span></span>
    <span>{{ row.percent }}%</span>
  </div>
</template>
