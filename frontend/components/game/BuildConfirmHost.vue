<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { boardSelection } from '../../state/boardSelection'

// Phase 4 T8 BuildConfirm: Vue owns the touch confirmation bar. It reads the
// single reactive board selection module directly and keeps no target copy:
// `pending` is {target,label} derived from the selection truth, so invalidation
// (reconcile) or a desktop/cancel clear hides the bar without any classic DOM
// writer. Mounted on the existing #buildConfirm host element; `hidden` on that
// host is synced here as the single adapter (hidden whenever `pending` is null).
// Confirm re-checks the latest snapshot inside boardSelection.confirm(); cancel
// only drops the pending target.
const pending = computed(() => boardSelection.pending)
const host = document.getElementById('buildConfirm')
watchEffect(() => { if (host) host.hidden = pending.value === null })
function confirm() { boardSelection.confirm() }
function cancel() { boardSelection.cancelPending() }
</script>

<template>
  <template v-if="pending">
    <span>{{ pending.label }}</span>
    <button class="btn primary" type="button" @click="confirm">确认</button>
    <button class="text-btn" type="button" @click="cancel">取消</button>
  </template>
</template>
