<script setup lang="ts">
import { createStealSelection } from '../../../state/forced-actions'
import { playerColor } from '../../../state/game'
const { targets, steal } = createStealSelection()
</script>

<template>
  <h3>🥷 强盗来袭 — 选择抢劫目标</h3>
  <button v-for="p in targets" :key="p.seat" type="button" class="stealbtn" @click="steal(p.seat)"><span class="dot" :style="{background: playerColor(p.color)}"></span>抢 <b>{{ p.name }}</b>（手里 {{ p.total }} 张）</button>
</template>
