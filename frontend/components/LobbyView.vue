<script setup lang="ts">
import { onMounted, ref, useTemplateRef, watch } from 'vue'
import { catalogReady, listStatus, mapNames, refreshRooms, rooms } from '../state/lobby'
import type { GameAdapter } from '../types/protocol'

const { game } = defineProps<{ game: GameAdapter }>()
const query = new URLSearchParams(location.search)
const nickname = ref(localStorage.getItem('catan_name') || '')
const code = ref((query.get('room') || '').toUpperCase())
const password = ref('')
const watching = ref(query.get('watch') === '1')
const invited = ref(!!code.value && !nickname.value)
const passwordInput = useTemplateRef('passwordInput')
const aiMode = useTemplateRef('aiMode')
const statusLabels = { waiting: '准备中', playing: '对局中', finished: '已结束' }

watch(nickname, value => localStorage.setItem('catan_name', value.trim()), { flush: 'sync' })
onMounted(refreshRooms)

async function createRoom() {
  if (!nickname.value.trim()) return game.toast('先输入昵称')
  const available = await catalogReady
  const mode = aiMode.value?.checked ? 'ai-only' : 'multiplayer'
  if (mode === 'ai-only' && !available) return game.toast('当前服务版本不支持纯 AI 观战，请重启服务后重试')
  game.create(nickname.value.trim(), mode)
}

function join() {
  const roomCode = code.value.trim().toUpperCase()
  if (!/^[A-HJ-NP-Z2-9]{4}$/.test(roomCode)) return game.toast('请输入有效的 4 位房间码')
  if (!nickname.value.trim()) return game.toast('先输入昵称')
  game.join(nickname.value.trim(), roomCode, password.value.trim(), watching.value)
}

function focusPassword() {
  passwordInput.value?.focus()
}

function quickJoin(roomCode: string, locked: boolean, watch = false) {
  code.value = roomCode
  watching.value = watch
  invited.value = false
  if (locked) focusPassword()
  else join()
}

function editCode() {
  watching.value = false
  invited.value = false
}

defineExpose({ quickJoin, focusPassword })
</script>

<template>
  <div id="lobbyMain">
    <div>
      <span class="eyebrow">LET’S PLAY</span><h2>准备好登岛了吗？</h2>
      <p class="section-desc">创建一张新牌桌，或加入朋友的房间。</p>
    </div>
    <label class="fld">
      <span>你的昵称</span>
      <input id="nameInput" v-model="nickname" maxlength="12" autocomplete="nickname" placeholder="让大家认识你" />
    </label>
    <fieldset class="mode-picker">
      <legend>选择牌桌模式</legend>
      <label>
        <input type="radio" name="createMode" value="multiplayer" checked />
        <span><b>一起开拓</b><small>真人对战 · 可加入 AI</small></span>
      </label>
      <label>
        <input ref="aiMode" type="radio" name="createMode" value="ai-only" />
        <span><b>AI 观战</b><small>全部 AI 对战 · 你来观战</small></span>
      </label>
    </fieldset>
    <button id="createBtn" class="btn primary big" @click="createRoom">创建新房间 <span>↗</span></button>
    <div class="section-divider"><span>或者加入朋友</span></div>
    <div class="joinline">
      <label class="fld">
        <span>房间码</span>
        <input id="codeInput" v-model="code" maxlength="4" autocomplete="off" placeholder="4 位房间码" @input="editCode" />
      </label>
      <label class="fld">
        <span>房间密码</span>
        <input id="passwordInput" ref="passwordInput" v-model="password" maxlength="24" type="password" autocomplete="off" placeholder="如有" />
      </label>
      <button id="joinBtn" class="btn" @click="join">{{ invited ? '进入房间' : watching ? '观战' : '加入' }}</button>
    </div>
    <section class="room-browser">
      <div class="section-title">
        <span>公开牌桌 <b id="roomCount">{{ listStatus === 'ready' ? rooms.length + ' 个' : '' }}</b></span>
        <button id="refreshRooms" class="text-btn" @click="refreshRooms">刷新 ↻</button>
      </div>
      <div id="roomList" class="room-list">
        <div v-if="listStatus === 'loading'" class="empty-state">正在寻找牌桌…</div>
        <div v-else-if="listStatus === 'error'" class="empty-state">大厅暂时不可用</div>
        <div v-else-if="!rooms.length" class="empty-state">暂无公开房间，创建一个吧</div>
        <template v-else>
          <div v-for="item in rooms" :key="item.code" class="room-item">
            <div>
              <b>{{ item.locked ? '🔒' : '🌐' }} {{ item.code }}</b>
              <span>{{ item.players }}/{{ item.maxPlayers }} 席 · {{ item.bots ?? item.settings.botCount ?? 0 }} 位 AI · {{ item.spectators || 0 }} 人观战</span>
              <span>{{ statusLabels[item.status] || '准备中' }} · {{ mapNames[item.settings.mapSize] || '小地图' }}{{ item.settings.actionSeconds ? ' · 限时 ' + item.settings.actionSeconds + ' 秒' : '' }}</span>
            </div>
            <div class="room-join-actions">
              <button v-if="(item.canJoin ?? item.mode !== 'ai-only') || game.canResume(item.code)"
                class="btn tiny" @click="quickJoin(item.code, item.locked)">
                {{ game.canResume(item.code) ? '返回' : '加入' }}
              </button>
              <button class="btn tiny" @click="quickJoin(item.code, item.locked, true)">观战</button>
            </div>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>
