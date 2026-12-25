<script setup lang="ts">
import { useTemplateRef } from 'vue'
import LobbyView from './components/LobbyView.vue'
import RoomView from './components/RoomView.vue'
import { catalogReady, game, mapNames, profile, room, startupError } from './state/lobby'

const lobby = useTemplateRef('lobbyView')
window.katanLobby = {
  showRoom(snapshot) { room.value = snapshot },
  focusPassword() { lobby.value?.focusPassword() },
  catalogReady,
  profile,
  mapNames,
}
window.quickJoin = (code, locked, watching) => lobby.value?.quickJoin(code, locked, watching)
</script>

<template>
  <div class="lobby-card">
    <div class="lobby-intro">
      <div class="brand"><span class="brand-mark">⬡</span><span>KatanPro <small>OPEN SOURCE / ONLINE</small></span></div>
      <div class="hero-copy"><span class="eyebrow">A LITTLE ISLAND. ENDLESS POSSIBILITIES.</span><h1>一座岛屿，<br>无限可能。</h1><p>从第一座村庄出发。<br>收集、交易、建造，与朋友一起开拓这座岛。</p></div>
      <div class="island-art" aria-hidden="true"><div class="art-hex forest"><img src="/assets/resources/wood.webp" alt=""/></div><div class="art-hex field"><img src="/assets/resources/wheat.webp" alt=""/></div><div class="art-hex mountain"><img src="/assets/resources/ore.webp" alt=""/></div><div class="art-hex pasture"><img src="/assets/resources/sheep.webp" alt=""/></div><div class="art-hex clay"><img src="/assets/resources/brick.webp" alt=""/></div><span class="island-ring ring-one"></span><span class="island-ring ring-two"></span></div>
      <div class="intro-facts"><span>02–08 <small>位开拓者</small></span><span>29 × 5 <small>张资源卡</small></span><span>ONLINE <small>朋友与 AI 同桌</small></span></div>
    </div>
    <div class="lobby-content">
      <p v-if="startupError" role="alert">游戏加载失败，请刷新页面重试。</p>
      <template v-else-if="game">
        <LobbyView ref="lobbyView" :hidden="!!room" :game="game" />
        <div id="roomView" :hidden="!room">
          <RoomView v-if="room" :room="room" :game="game" />
        </div>
      </template>
    </div>
  </div>
  <div class="lobby-footer">一段道路，一次交换，一场新的冒险。 <a href="https://github.com/xhd0728/KatanPro" target="_blank" rel="noopener noreferrer" aria-label="在 GitHub 查看 KatanPro 开源项目">GitHub · KatanPro</a></div>
</template>
