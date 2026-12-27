<script setup lang="ts">
import { computed } from 'vue'
import { actionTimerDisplay } from '../../state/clock'
import { snapshot } from '../../state/game'

const display = computed(() => actionTimerDisplay(snapshot.value))
</script>

<template>
  <div class="turn-timer" data-turn-timer data-vue-owned role="timer" aria-live="off"
    :hidden="!display" :data-kind="display?.kind"
    :class="{ 'is-urgent': display?.urgent, 'is-expired': display?.expired }"
    :aria-label="display?.aria" :title="display?.title"
    :style="{ '--timer-progress': display?.progress }">
    <template v-if="display">
      <span class="timer-label">{{ display.label }}</span>
      <b class="timer-value">{{ display.text }}</b>
      <span class="timer-progress" aria-hidden="true"><i></i></span>
    </template>
  </div>
</template>
