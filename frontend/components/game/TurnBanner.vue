<script setup lang="ts">
import { computed } from 'vue'
import { snapshot } from '../../state/game'
import { turnBannerView } from '../../state/hud'
import ActionTimer from './ActionTimer.vue'

// The banner is a stable Vue subtree: the pill/name text patches in place and
// the ActionTimer plaque is the same single #turnTimer node across every
// snapshot update, selection toggle and reconnect.
const view = computed(() => turnBannerView(snapshot.value))
</script>

<template>
  <div id="turnBanner" class="turn">
    <template v-if="view">
      <span class="turn-pill">{{ view.pill }}</span>
      <span><b :style="{ color: view.color }">{{ view.name }}{{ view.seatSuffix }}</b>{{ view.suffix }}</span>
    </template>
    <ActionTimer id="turnTimer" />
  </div>
</template>
