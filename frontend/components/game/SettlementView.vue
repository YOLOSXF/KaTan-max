<script setup lang="ts">
import { computed } from 'vue'
import { playerColor, room } from '../../state/game'
import { mapNames } from '../../state/lobby'
import { finalGame, hideResultScreen, onSettlementKeydown, restartFromResult, settlement, toggleResultRow } from '../../state/settlement'
import type { RankingEntry } from '../../types/game'
import DifficultyBadge from './DifficultyBadge.vue'
import ResultTrophy from './ResultTrophy.vue'

const parts = [
  ['buildings', '建筑'], ['longestRoad', '最长路'], ['largestArmy', '最大骑士团'], ['victoryPointCards', '胜利点卡'],
] as const satisfies readonly [keyof RankingEntry['breakdown'], string][]
const stats = [
  ['cities', '城市', '座'], ['settlements', '村庄', '座'], ['roads', '道路', '条'],
  ['longestRoadLength', '最长道路', '段'], ['knightsPlayed', '已出骑士', '张'], ['robberMoves', '强盗行动', '次'],
] as const satisfies readonly [keyof RankingEntry['stats'], string, string][]

const result = computed(() => {
  const game = finalGame.value
  if (!game) return null
  const { state, ranking } = game
  const counts = new Map<number, number>()
  for (const entry of ranking) counts.set(entry.rank, (counts.get(entry.rank) ?? 0) + 1)
  const rows = ranking.flatMap(entry => {
    const player = state.players[entry.player]
    if (!player) return []
    const tag = entry.rank === 1 ? '冠军' : (counts.get(entry.rank) ?? 0) > 1 ? '并列' : ''
    return [{ entry, player, tag, me: entry.player === state.viewer }]
  })
  const mine = rows.find(row => row.me)
  const rankLabel = mine && (mine.tag === '冠军' ? mine.tag : `${mine.tag}第 ${mine.entry.rank} 名`)
  const seconds = Math.max(0, Math.floor(((state.endedAt ?? state.startedAt) - state.startedAt) / 1000))
  const duration = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
  const meta = `${mapNames[state.settings.mapSize] || '自定义地图'} · ${state.players.length} 位玩家 · ${duration} · 共 ${state.turn} 回合`
  return { ...game, rows, mine, rankLabel, meta }
})
const pendingReason = computed(() => settlement.restartPending ? '正在开始下一局，请稍候' : undefined)
</script>

<template>
  <div v-if="result" id="resultSheet" class="result-sheet" role="dialog" aria-modal="true" aria-labelledby="resultScreenTitle" tabindex="-1"
    @keydown="onSettlementKeydown">
    <div class="result-stage">
      <div class="result-panel">
        <img class="result-panel-art" src="/assets/ui/settlement-panel.webp" width="1122" height="1402" alt="" draggable="false" decoding="async" />
        <header class="result-heading"><h1 id="resultScreenTitle">本局结算</h1></header>
        <section id="resultHero" class="result-hero" aria-label="本局冠军">
          <div class="result-crest" aria-hidden="true"><ResultTrophy /></div>
          <div class="result-champion" :class="{ 'is-long': result.champion.name.length > 6 }">
            <span class="result-champion-label">本局冠军</span>
            <strong id="resultChampion" class="result-champion-name" :title="result.champion.name">{{ result.champion.name }}</strong>
            <span class="result-champion-score"><strong>{{ result.winningScore }}</strong><small>/ {{ result.state.settings.targetVP }} 分</small></span>
          </div>
        </section>
        <section id="resultPersonal" class="result-personal" aria-label="你的成绩或观战状态">
          <template v-if="result.mine">
            <span class="result-personal-label">你的成绩</span>
            <strong class="result-personal-value">{{ result.rankLabel }} · {{ result.mine.entry.vp }} 分</strong>
            <span class="result-personal-note">本局目标 {{ result.state.settings.targetVP }} 分</span>
          </template>
          <template v-else>
            <span class="result-personal-label">观战席</span>
            <strong class="result-personal-value">观战中</strong>
            <span class="result-personal-note">本局共 {{ result.state.players.length }} 位玩家</span>
          </template>
        </section>
        <section class="result-rank-section" aria-labelledby="resultRankTitle">
          <div class="result-rank-head">
            <h2 id="resultRankTitle">本局排行榜</h2>
            <span class="result-rank-help">点击玩家查看得分明细</span>
          </div>
          <p class="result-rank-note">冠军按获胜规则确定；其余玩家按最终分数排列，同分并列。</p>
          <div id="resultRanking" class="result-ranking">
            <article v-for="{ entry, player, tag, me } in result.rows" :key="entry.player"
              class="result-row" :class="{ 'is-champion': entry.player === result.state.winner, 'is-me': me }"
              :data-result-player="entry.player" :style="{ '--player-color': playerColor(player.color) }">
              <button type="button" class="result-row-toggle" :aria-expanded="settlement.expandedPlayer === entry.player"
                :aria-controls="`resultDetail${entry.player}`" @click="toggleResultRow(entry.player)">
                <span class="result-rank">
                  <span class="result-rank-no">{{ String(entry.rank).padStart(2, '0') }}</span>
                  <span class="result-rank-tag">{{ tag }}</span>
                </span>
                <span class="result-who">
                  <span class="result-player-dot" aria-hidden="true"></span>
                  <span class="result-name">{{ player.name }}</span>
                  <span v-if="me" class="you-tag">你</span>
                  <template v-if="player.kind === 'bot'">
                    <span class="result-ai">AI</span><DifficultyBadge :difficulty="player.difficulty" />
                  </template>
                </span>
                <span class="result-formula" title="建筑 = 城市×2 + 村庄；最长路、最大骑士团各 +2；胜利点卡每张 +1">
                  <template v-for="([key, label], index) in parts" :key="key">
                    <span v-if="index" class="result-plus" aria-hidden="true">+</span>
                    <span class="result-formula-item">{{ label }} <b>{{ entry.breakdown[key] }}</b></span>
                  </template>
                </span>
                <span class="result-total"><span class="result-eq" aria-hidden="true">=</span><b>{{ entry.vp }}</b><small>分</small></span>
                <span class="result-chevron" aria-hidden="true"></span>
              </button>
              <div :id="`resultDetail${entry.player}`" class="result-detail" :hidden="settlement.expandedPlayer !== entry.player">
                <div class="result-detail-grid">
                  <div v-for="[key, label, unit] in stats" :key="key" class="result-stat">
                    <span>{{ label }}</span><strong>{{ entry.stats[key] }}</strong><small>{{ unit }}</small>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>
      </div>
    </div>
    <footer class="result-actions">
      <div class="result-actions-inner">
        <div class="result-actions-start">
          <a class="result-lobby" href="/">返回大厅</a>
          <span id="resultMeta" class="result-meta">{{ result.meta }}</span>
        </div>
        <div id="resultActions" class="result-action-buttons">
          <button id="resultViewBoard" type="button" class="btn" @click="hideResultScreen()">查看棋盘</button>
          <button v-if="room?.isHost" id="resultRestart" type="button" class="btn primary" :aria-disabled="settlement.restartPending"
            :data-disabled-reason="pendingReason" :title="pendingReason" @click="restartFromResult">
            {{ settlement.restartPending ? '正在开始…' : '再来一局 →' }}
          </button>
          <span v-else class="result-wait">等待房主开始下一局</span>
        </div>
      </div>
    </footer>
  </div>
</template>
