<script setup lang="ts">
import { computed, reactive } from 'vue'
import { createDevelopment } from '../../../state/development'
import { requestCloseDialog } from '../../../state/dialogs'
import { resourceNames, resources } from '../../../state/resources'
import type { Resource } from '../../../types/game'

const { reason, submitMono } = createDevelopment('mono')
const blocked = computed(() => reason('mono'))
const fallback = reactive(new Set<Resource>())
function choose(r: Resource) {
  const message = submitMono(r)
  if (message) window.katanPresentation.toast(message)
  else requestCloseDialog('button')
}
</script>

<template>
  <h3>🏦 垄断之年 — 选一种资源，全场交给你</h3>
  <div class="mrow">
    <button v-for="r in resources" :key="r" type="button" class="btn" :data-res="r" :aria-disabled="!!blocked"
      :data-disabled-reason="blocked || undefined" :title="blocked || undefined" @click="choose(r)">
      <img class="resource-icon" :src="fallback.has(r) ? '/assets/' + r + '.svg' : '/assets/resources/' + r + '.webp'"
        :alt="resourceNames[r]" draggable="false" @error.once="fallback.add(r)"> {{ resourceNames[r] }}
    </button>
  </div>
  <div class="mbtns"><button type="button" class="btn" @click="requestCloseDialog('button')">取消</button></div>
</template>
