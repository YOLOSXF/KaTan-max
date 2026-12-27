<script setup lang="ts">
import { computed } from 'vue'
import { room } from '../../state/game'
import { canEndAiGame, connectionView, toggleStatsPanel } from '../../state/hud'
import { sendCommand } from '../../bridge/legacy'
import { copyCurrentInviteLink } from '../../share'
import TurnBanner from './TurnBanner.vue'

// Vue owns the whole header content under the fixed header.game-header host.
// The stats button is the single statsOpen writer entry: opening at <=900px
// also expands a closed mobile drawer; closing never collapses the drawer.
const connectionState = computed(() => connectionView())
const endVisible = computed(() => canEndAiGame(room.value))

function openHelp() {
  window.katanDialogs.open('help')
}
function toggleStats() {
  toggleStatsPanel(() => matchMedia('(max-width:900px)').matches)
}
function endGame() {
  if (window.confirm('结束当前 AI 对局并返回准备房间？')) sendCommand({ type: 'endGame' })
}
</script>

<template>
  <div class="brand game-brand"><span class="brand-mark">⬡</span><span>KatanPro<small>OPEN SOURCE</small></span><b id="hRoom">{{ room?.code ?? '' }}</b></div>
  <TurnBanner />
  <button v-if="endVisible" id="endGameBtn" class="btn tiny" type="button" @click="endGame">结束对局</button>
  <div class="hright">
    <span id="connectionStatus" class="connection-status" :class="{ offline: connectionState.offline }" title="连接状态">{{ connectionState.label }}</span>
    <button id="statsBtn" class="btn tiny" type="button" aria-label="骰子统计" @click="toggleStats">统计</button>
    <button id="helpBtn" class="btn tiny" type="button" aria-label="玩法说明" @click="openHelp">玩法</button>
    <button id="shareBtn" class="btn tiny" type="button" @click="copyCurrentInviteLink()">邀请 ↗</button>
    <a class="text-btn lobby-link" href="/" title="返回大厅">大厅</a>
  </div>
</template>
