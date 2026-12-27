<script setup lang="ts">
import { computed, reactive } from 'vue'
import { offerView, reopenOffer, resourceNames, resources, submitOffer } from '../../../state/trade'
import type { Resource, Resources } from '../../../types/game'

// Empty status region after resolution, one live proposal while collapsed.
const entries = computed(() => offerView.value?.collapsed ? [offerView.value] : [])
const fallback = reactive(new Set<Resource>())
function art(r: Resource) { return fallback.has(r) ? `/assets/${r}.svg` : `/assets/resources/${r}.webp` }
function rows(bundle: Resources) { return resources.filter(r => bundle[r] > 0) }
</script>

<template>
  <div id="offerBar" :hidden="!entries.length" role="status">
    <template v-for="view in entries" :key="view.signature">
      <span v-if="view.kind === 'outgoing'">📜 你的交易提案 · 等待 {{ view.waiting }} 人回复</span>
      <span v-else>📜 {{ view.fromName }} 的交易提案<template v-for="(bundle, label) in { 你获得: view.receive, 你付出: view.pay }" :key="label"> · {{ label }} <template v-for="(r, i) in rows(bundle)" :key="r">{{ i ? ' + ' : '' }}<img class="resource-icon" :src="art(r)" :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)"> {{ bundle[r] }}</template></template></span>
      <button type="button" class="btn tiny primary" @click="reopenOffer">查看提案</button>
      <button v-if="view.kind === 'outgoing'" type="button" class="btn tiny" @click="submitOffer('cancelOffer', view)">取消</button>
    </template>
  </div>
</template>
