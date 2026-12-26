<script setup lang="ts">
import { computed } from 'vue'
import { profile } from '../../state/lobby'

const props = defineProps<{ difficulty: string | null }>()
const bot = computed(() => profile(props.difficulty))
</script>

<template>
  <span class="difficulty-badge" :data-difficulty="bot?.id || 'medium'">{{ bot?.label || '中' }}</span>
</template>
