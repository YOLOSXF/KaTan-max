<script setup lang="ts">
import { computed, reactive } from 'vue'
import { snapshot } from '../../state/game'
import { BANK_SIZE, bankRows } from '../../state/hud'
import { resourceNames, resources } from '../../state/resources'
import type { Resource } from '../../types/game'

// Mounted inside the fixed #bankBar host. Actual 0 stays 0; only a missing
// bank falls back to the 29-card stock (nullish default in bankRows).
const fallback = reactive(new Set<Resource>())
const rows = computed(() => {
  const state = snapshot.value
  if (state) return bankRows(state)
  return resources.map(resource => ({
    resource, label: resourceNames[resource], count: BANK_SIZE,
    title: `${resourceNames[resource]}剩余 ${BANK_SIZE} 张`,
  }))
})
</script>

<template>
  <strong>银行储备 <span> / 每种共 {{ BANK_SIZE }} 张</span></strong>
  <span v-for="{ resource, label, count, title } in rows" :key="resource" :title="title">
    <img class="resource-icon" :src="fallback.has(resource) ? `/assets/${resource}.svg` : `/assets/resources/${resource}.webp`"
      :alt="label" draggable="false" @error.once="fallback.add(resource)" />{{ count }}
  </span>
</template>
