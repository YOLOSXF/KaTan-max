<script setup lang="ts">
import { computed } from 'vue'
import type { BuildKind } from '../../state/gameView'
import { BUILD_ART } from './buildArt'

// One footer build action (road / settlement / city / buyDev). The button is a
// plain .btn.abtn.build-btn with the original data-build, aria-pressed (from
// the single selection mode), aria-disabled + data-disabled-reason + title
// (from the single availability table) and the watercolor icon + cost label.
// It remains focusable while unavailable: a blocked activation explains itself
// exactly once through the ActionBar controller and never enters placement.
const props = defineProps<{
  kind: BuildKind
  label: string
  cost: string
  pressed?: boolean
  disabledReason?: string
  /** aria-pressed stays on the three pick modes (and city); buyDev has none. */
  pressable?: boolean
}>()
const emit = defineEmits<{ activate: [] }>()
const art = computed(() => BUILD_ART[props.kind])
</script>

<template>
  <button class="btn abtn build-btn" :class="{ active: !!pressed }" type="button" :data-build="kind"
    :aria-pressed="pressable === false ? undefined : pressed ? 'true' : 'false'"
    :aria-disabled="disabledReason ? 'true' : 'false'" :data-disabled-reason="disabledReason || undefined"
    :title="disabledReason || undefined" @click="emit('activate')">
    <span class="action-name"><img class="build-icon" :src="art.icon" alt="" width="22" height="22" draggable="false">{{ label }}</span>
    <span class="cost">{{ cost }}</span>
  </button>
</template>
