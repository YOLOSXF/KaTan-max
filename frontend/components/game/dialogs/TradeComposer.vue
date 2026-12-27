<script setup lang="ts">
import { reactive } from 'vue'
import { requestCloseDialog } from '../../../state/dialogs'
import { playerColor } from '../../../state/game'
import { bankSize, createTrade, resourceNames, resources, type TradeAction } from '../../../state/trade'
import type { Resource } from '../../../types/game'
import ActionTimer from '../ActionTimer.vue'

const { draft, view, step, submit } = createTrade()
const sides = ['give', 'want'] as const
const fallback = reactive(new Set<Resource>())
function art(r: Resource) { return fallback.has(r) ? `/assets/${r}.svg` : `/assets/resources/${r}.webp` }

function explain(reason: string) {
  if (reason) window.katanPresentation.toast(reason)
}
function confirm(type: TradeAction) {
  const reason = submit(type)
  if (reason) explain(reason)
  else requestCloseDialog('button')
}
</script>

<template>
  <ActionTimer id="tradeTimer" class="turn-timer--trade" />
  <div class="trade-scroll">
    <span class="eyebrow">A FAIR EXCHANGE</span><h3>让每一张资源，物尽其用</h3>
    <div class="trade-inventory" aria-label="我的资源与银行库存">
      <div v-for="r in resources" :key="r" :class="`res-${r}`">
        <img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)">
        <span>{{ resourceNames[r] }}</span>
        <strong :id="`stock_${r}`">持有 {{ view.held[r] }}</strong>
        <small :id="`bank_stock_${r}`">银行 {{ view.bank[r] }}</small>
      </div>
    </div>
    <div class="trade-title">银行交易 <span>有港口时自动采用最优比例</span></div>
    <div class="mrow">
      出 <select id="bg" v-model="draft.bankGive" aria-label="银行交易给出资源">
        <option v-for="r in resources" :key="r" :value="r">{{ resourceNames[r] }}（持有 {{ view.held[r] }}）</option>
      </select>
      <b id="bn">{{ view.rate }}</b> 张 → 得 1 张
      <select id="bw" v-model="draft.bankWant" aria-label="银行交易获得资源">
        <option v-for="r in resources" :key="r" :value="r">{{ resourceNames[r] }}（银行 {{ view.bank[r] }}）</option>
      </select>
      <button id="bankConfirm" type="button" class="btn tiny primary" :aria-disabled="!!view.bankReason"
        :data-disabled-reason="view.bankReason" :title="view.bankReason" @click="confirm('bankTrade')">成交</button>
    </div>
    <p id="bankPreview" class="trade-preview" aria-live="polite">{{ view.bankPreview }}</p>
    <div class="trade-title">玩家交易 <span>可组合多种资源</span></div>
    <div class="trade-grid">
      <div v-for="side in sides" :key="side">
        <b>{{ side === 'give' ? '我给出' : '我想要' }}</b>
        <div v-for="r in resources" :key="r" class="trade-res-row">
          <span class="trade-res-label">
            <img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)">
            <span>{{ resourceNames[r] }}
              <small v-if="side === 'give'" :id="`give_state_${r}`" :class="{ shortage: draft.give[r] > view.held[r] }">选 {{ draft.give[r] }} · 剩 {{ Math.max(0, view.held[r] - draft.give[r]) }}</small>
              <small v-else :id="`want_state_${r}`">成交后 {{ view.held[r] - draft.give[r] + draft.want[r] }} 张</small>
            </span>
          </span>
          <div class="stepper">
            <button type="button" :aria-label="`减少${resourceNames[r]}`" @click="explain(step(side, r, -1))">−</button>
            <input :aria-label="`${side === 'give' ? '给出' : '想要'}${resourceNames[r]}数量`" :id="`${side}_${r}`"
              type="number" min="0" :max="side === 'give' ? Math.min(bankSize, view.held[r]) : bankSize"
              :value="draft[side][r]" readonly tabindex="-1">
            <button type="button" :aria-label="`增加${resourceNames[r]}`" @click="explain(step(side, r, 1))">＋</button>
          </div>
        </div>
      </div>
    </div>
    <p id="tradePreview" class="trade-preview" aria-live="polite">{{ view.offerPreview }}</p>
    <div class="trade-title">发送给</div>
    <div class="trade-targets">
      <label v-for="{ player, seat } in view.seats" :key="seat" class="trade-person">
        <input v-model="draft.targets" type="checkbox" class="trade-target" :value="seat">
        <span class="dot" :style="{ background: playerColor(player.color) }"></span>{{ player.name }}
      </label>
    </div>
  </div>
  <div class="trade-actions">
    <button type="button" class="btn" @click="requestCloseDialog('button')">关闭</button>
    <button id="offerConfirm" type="button" class="btn primary" :aria-disabled="!!view.offerReason"
      :data-disabled-reason="view.offerReason" :title="view.offerReason" @click="confirm('offerTrade')">发出提案</button>
  </div>
</template>
