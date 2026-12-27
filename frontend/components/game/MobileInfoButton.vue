<script setup lang="ts">
import { infoOpen, toggleInfoPanel } from '../../state/hud'

// Replaces the #mobileInfoBtnHost placeholder with the original button element
// (same id/classes/aria), so the button itself is parent-template-rendered and
// its aria-expanded/label always match the single infoOpen writer.
</script>

<template>
  <button id="mobileInfoBtn" class="mobile-info-btn" type="button"
    :aria-expanded="infoOpen" aria-controls="side" @click="toggleInfoPanel">{{ infoOpen ? '收起信息 ×' : '玩家与动态 ↑' }}</button>
</template>
