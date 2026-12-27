<script setup lang="ts">
import { requestCloseDialog } from '../../../state/dialogs'
</script>

<template>
  <h3>❔ 玩法速览</h3>
  <div class="help-grid">
    <div><b>1. 初始摆放</b><p>每人摆 2 个村庄与相连道路，顺序为正序再倒序。第二个村庄会带来相邻资源。</p></div>
    <div><b>2. 每回合</b><p>掷骰子后产出资源，再建造、交易或购买发展卡。点击高亮处建造；手机先预览，再确认位置。双指可缩放棋盘。</p></div>
    <div><b>3. 强盗与交易</b><p>掷出 7 时，手牌超过 7 张的玩家各弃一半；然后移动强盗并抢夺一张牌。港口能降低银行交易比例。</p></div>
    <div><b>4. 胜利点</b><p>村庄 1 分、城市 2 分；最长路至少 5 段和最大骑士团至少 3 张各加 2 分。胜利点发展卡只对持有者显示。</p></div>
  </div><div class="help-cost">🛣️ 木1 砖1 · 🏠 木1 砖1 羊1 麦1 · 🏛️ 麦2 矿3 · 🃏 羊1 麦1 矿1</div>
  <div class="help-grid">
    <div><b>5. 发展卡</b><p>骑士可移动强盗；筑路工免费修两段路；丰收之年取两张资源；垄断之年收取全场一种资源。购入的卡要等下个自己的回合才能打出，每回合至多打一张。</p></div>
    <div><b>6. 港口</b><p>在港口所连接的任一海岸交点建房，即可使用 3:1 或对应资源 2:1 的银行交易比例。</p></div>
  </div><div class="tip">每人至多 15 条路、5 个村庄、4 座城市；本版本每种资源各 29 张。详细规则：<a href="https://game.hullqin.cn/ktd" target="_blank" rel="noopener">原站</a> · <a href="https://www.catan.com/understand-catan/game-rules" target="_blank" rel="noopener">CATAN 官方</a></div>
  <div class="mbtns"><button class="btn primary" type="button" @click="requestCloseDialog('button')">明白了</button></div>
</template>
