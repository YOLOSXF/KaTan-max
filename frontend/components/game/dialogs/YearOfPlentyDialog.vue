<script setup lang="ts">
import { computed, reactive } from 'vue'
import { createYearSelection } from '../../../state/development'
import { requestCloseDialog } from '../../../state/dialogs'
import { resourceNames, resources } from '../../../state/resources'
import type { Resource } from '../../../types/game'

const { selected, stock, choiceReason, pick, confirmReason, submitYear, reset } = createYearSelection()
const choices = computed(() => resources.map(r => ({ r, reason: choiceReason(r), stock: stock(r) })))
const blocked = computed(confirmReason)
const fallback = reactive(new Set<Resource>())
function art(r: Resource) { return fallback.has(r) ? '/assets/' + r + '.svg' : '/assets/resources/' + r + '.webp' }
function select(r: Resource) {
  const reason = pick(r)
  if (reason) window.katanPresentation.toast(reason)
}
function confirm() {
  const reason = submitYear()
  if (reason) window.katanPresentation.toast(reason)
  else requestCloseDialog('button')
}
</script>

<template>
  <h3>🌻 丰收之年 — 从银行领 2 张资源</h3>
  <div class="mrow">
    <button v-for="choice in choices" :key="choice.r" type="button" class="btn year-choice" :data-res="choice.r"
      :aria-disabled="!!choice.reason" :data-disabled-reason="choice.reason || undefined" :title="choice.reason || undefined" @click="select(choice.r)">
      <img class="resource-icon" :src="art(choice.r)" :alt="resourceNames[choice.r]" draggable="false" @error.once="fallback.add(choice.r)">
      {{ resourceNames[choice.r] }} <small>剩 {{ choice.stock }}</small>
    </button>
  </div>
  <div class="mrow">已选: <b id="yearSel"><template v-if="!selected.length">无</template><template v-for="(r, i) in selected" :key="i">
    <template v-if="i"> + </template><img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)">{{ resourceNames[r] }}</template></b>
    <button type="button" class="text-btn" @click="reset">重新选择</button>
  </div>
  <div class="mbtns"><button type="button" class="btn" @click="requestCloseDialog('button')">取消</button>
    <button id="yearConfirm" type="button" class="btn primary" :aria-disabled="!!blocked"
      :data-disabled-reason="blocked || undefined" :title="blocked || undefined" @click="confirm">确认</button>
  </div>
</template>
