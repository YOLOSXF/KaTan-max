<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { difficulty, mapDescriptions, profile, profiles } from '../state/lobby'
import type { GameAdapter, LobbyCommand, MapSize, PublicRoom, StartBonus } from '../types/protocol'

const { room, game } = defineProps<{ room: PublicRoom; game: GameAdapter }>()
const difficultyInput = useTemplateRef('difficultyInput')
const aiOnly = computed(() => room.mode === 'ai-only')
const watching = computed(() => room.viewerKind === 'spectator' || aiOnly.value)
const editable = computed(() => room.isHost && !room.started)
const upgrade = '请重启服务以使用逐个 AI 席位'
const startReason = computed(() => {
  if (!room.rosterVersion) return upgrade
  if (!room.isHost) return '只有房主可以开始游戏'
  if (room.started) return '游戏已开始'
  if (room.players.length < 2) return '至少需要 2 个席位，可以添加 AI 或邀请朋友'
  if (room.players.some(p => !p.connected)) return '请等待离线玩家重连，45 秒后会释放席位'
  return ''
})
const botReason = computed(() => {
  if (!room.rosterVersion) return upgrade
  if (!room.isHost) return '只有房主可以管理 AI'
  if (room.started) return '游戏已开始'
  if (room.players.length >= 8) return '8 个席位已满，可移除 AI 或退到观众席'
  return ''
})
const roleReason = computed(() => watching.value && room.players.length >= 8 ? '席位已满，请等待空位或由房主移除 AI' : '')

// Keep these buttons focusable so mouse, touch and keyboard users all get
// the same explanation when attempting an unavailable action.
function unavailable(reason: string) {
  return { 'aria-disabled': !!reason, 'data-disabled-reason': reason, title: reason }
}

function attempt(reason: string, command: LobbyCommand) {
  if (reason) game.toast(reason)
  else game.send(command)
}

function explainField(event: PointerEvent) {
  if (!(event.target instanceof Element)) return
  const disabled = event.target.closest('.fld')?.querySelector<HTMLElement>(':disabled')
  if (disabled) game.toast(disabled.title || '只有房主可以修改此设置')
}

function fieldValue(event: Event) {
  return (event.currentTarget as HTMLInputElement | HTMLSelectElement).value
}

function addBot() {
  difficulty.value = difficultyInput.value?.value || difficulty.value
  attempt(botReason.value, { type: 'addBot', difficulty: difficulty.value })
}

function leave() {
  if (!room.rosterVersion || !game.send({ type: 'leaveRoom' })) location.href = '/'
}
</script>

<template>
  <span class="eyebrow">YOUR TABLE</span>
  <h2 id="roomTitle">{{ aiOnly ? '让 AI 开拓，你来观战' : '等待伙伴入座' }}</h2>
  <div class="roomcode-line">
    <span>房间码</span><b id="roomCode">{{ room.code }}</b>
    <span id="roomRole" class="role-badge">{{ room.isHost ? '房主 · ' : '' }}{{ watching ? '观战' : '玩家' }}</span>
    <button id="copyLink" class="btn tiny" @click="game.copyLink()">邀请朋友</button>
    <button id="leaveRoom" class="text-btn" @click="leave">离开</button>
  </div>
  <div class="roster-heading">
    <strong>玩家席位 <span id="seatCount">{{ room.players.length }} / 8</span></strong>
    <span id="roomSpectators">{{ room.spectatorCount || 0 }} 人观战</span>
  </div>
  <div id="roomPlayers" class="room-roster">
    <div v-for="(seat, index) in room.players" :key="seat.seatId" class="room-seat" :data-seat-id="seat.seatId">
      <span class="seat-number">{{ index + 1 }}</span>
      <div class="seat-identity">
        <strong>{{ seat.name }}</strong>
        <small>{{ seat.seatId === room.viewerSeatId ? '你 · ' : '' }}{{ seat.isHost ? '房主' : seat.kind === 'bot' ? '机器人' : '玩家' }}{{ seat.connected === false ? ' · 离线' : '' }}</small>
      </div>
      <span v-if="seat.kind !== 'bot'" class="human-tag">真人</span>
      <template v-else-if="editable">
        <select class="seat-difficulty" :aria-label="'席位 ' + (index + 1) + ' AI 难度'" :value="seat.difficulty"
          @change="game.send({ type: 'updateBot', seatId: seat.seatId, difficulty: fieldValue($event) })">
          <option v-for="option in profiles" :key="option.id" :value="option.id">{{ option.label }}</option>
        </select>
        <button class="remove-bot" :aria-label="'移除席位 ' + (index + 1) + ' 的 AI'" title="移除 AI"
          @click="game.send({ type: 'removeBot', seatId: seat.seatId })">×</button>
      </template>
      <span v-else class="difficulty-badge" :data-difficulty="profile(seat.difficulty)?.id || 'medium'">{{ profile(seat.difficulty)?.label || '中' }}</span>
    </div>
    <div v-if="!room.players.length" class="empty-state">席位空着，添加 AI 或邀请朋友入座</div>
  </div>
  <button id="roomRoleBtn" class="text-btn" type="button" :hidden="aiOnly || room.started || !room.rosterVersion"
    v-bind="unavailable(roleReason)" @click="attempt(roleReason, { type: 'setRole', role: watching ? 'player' : 'spectator' })">
    {{ watching ? '入座，参与对局 →' : '退到观众席' }}
  </button>
  <div class="settings" @pointerdown.capture="explainField">
    <label class="fld"><span>地图大小</span>
      <select id="setMap" aria-describedby="mapDescription" :value="room.settings.mapSize" :disabled="!editable"
        @change="game.send({ type: 'settings', settings: { mapSize: fieldValue($event) as MapSize } })">
        <option value="small">小地图 · 19 块 · 建议 2–4 人</option>
        <option value="medium">中地图 · 30 块 · 建议 5–6 人</option>
        <option value="large">大地图 · 37 块 · 建议 7–8 人</option>
        <option value="epic">超大大陆 · 61 块 · 建议 6–8 人</option>
        <option value="twin">双岛地峡 · 73 块 · 建议 6–8 人</option>
      </select>
    </label>
    <label class="fld"><span>胜利目标</span>
      <select id="setVP" :value="room.settings.targetVP" :disabled="!editable"
        @change="game.send({ type: 'settings', settings: { targetVP: Number(fieldValue($event)) } })">
        <option value="7">7 分 · 轻松速局</option>
        <option value="10">10 分 · 经典对局</option>
        <option value="12">12 分 · 进阶挑战</option>
        <option value="15">15 分 · 长线竞争</option>
      </select>
    </label>
    <label class="fld"><span>起始资源</span>
      <select id="setBonus" :value="room.settings.startBonus" :disabled="!editable"
        @change="game.send({ type: 'settings', settings: { startBonus: fieldValue($event) as StartBonus } })">
        <option value="none">标准开局</option>
        <option value="random1">额外随机 2 张</option>
        <option value="random2">额外随机 4 张</option>
      </select>
    </label>
    <label class="fld"><span>行动倒计时</span>
      <select id="setActionSeconds" title="真人玩家每次行动超时后由系统自动继续"
        :value="room.settings.actionSeconds ?? 0" :disabled="!editable"
        @change="game.send({ type: 'settings', settings: { actionSeconds: Number(fieldValue($event)) } })">
        <option value="0">不限时</option>
        <option value="30">30 秒</option>
        <option value="60">60 秒 · 1 分钟</option>
        <option value="90">90 秒</option>
        <option value="120">120 秒 · 2 分钟</option>
        <option value="180">180 秒 · 3 分钟</option>
        <option value="300">300 秒 · 5 分钟</option>
      </select>
    </label>
    <label class="fld"><span>房间密码</span>
      <input id="setPassword" type="password" maxlength="24" autocomplete="off" placeholder="留空为公开牌桌"
        :disabled="!editable" @change="game.send({ type: 'settings', settings: { password: fieldValue($event) } })" />
    </label>
  </div>
  <p id="mapDescription" class="tip">{{ mapDescriptions[room.settings.mapSize] || '' }}</p>
  <div class="solo-settings" @pointerdown.capture="explainField">
    <div class="bot-add">
      <label class="fld"><span>新 AI 的难度</span>
        <select id="botDifficulty" ref="difficultyInput" v-model="difficulty" aria-describedby="botDescription"
          :disabled="!!botReason" :title="botReason">
          <option v-for="option in profiles" :key="option.id" :value="option.id">{{ option.label }}</option>
        </select>
      </label>
      <button id="addBotBtn" class="btn" type="button" v-bind="unavailable(botReason)" @click="addBot">＋ 添加 AI</button>
    </div>
    <p id="botDescription" class="tip">{{ botReason || profile(difficulty)?.description || '' }}</p>
  </div>
  <button id="startBtn" class="btn primary big" v-bind="unavailable(startReason)" @click="attempt(startReason, { type: 'start' })">
    {{ watching ? '开始对局，进入观战 →' : '启程，开始游戏 →' }}
  </button>
  <p id="hostTip" class="tip">{{ startReason || (room.isHost ? '席位已就绪。你可以逐个调整 AI 难度；开局后固定阵容。' : '等待房主开始游戏') }}</p>
</template>
