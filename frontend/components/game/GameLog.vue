<script setup lang="ts">
import { computed, onUpdated, ref, watch } from 'vue'
import { playerColor, snapshot } from '../../state/game'
import { createLogKeyTracker, thoughtToolLabels, type KeyedLogRow } from '../../state/hud'
import BotProgress from './BotProgress.vue'

// Mounted on the .logbox host: this component owns the log title (with the
// #deckLeft counter), the #botProgress status box (BotProgress child) and the
// #log scroll container. The three IDs, their classes and accessibility
// attributes are generated here exactly once; #side/#playerCards are never
// touched. Rows are keyed by the pure tracker (overlap reuse, duplicate-ms
// distinct, game-unique keys, 80-window slide, reset on a new game). All dynamic
// text is interpolated — never v-html — so markup-looking content stays literal.
const tracker = createLogKeyTracker()
const gameId = computed(() => snapshot.value?.id ?? null)
// Key assignment happens in a pre-flush watcher (once per log change), never
// inside the render computed: the tracker is stateful and the template reads
// `rows` more than once per patch.
const rows = ref<KeyedLogRow[]>([])
watch(() => snapshot.value, state => {
  rows.value = state ? tracker.assign(state.id, state.log) : (tracker.reset(), [])
}, { immediate: true, flush: 'pre' })
const deckLeft = computed(() => snapshot.value ? `发展卡余 ${snapshot.value.deckLeft}` : '')

// Scroll anchoring over the stable #log element. The pre-flush watcher runs
// before Vue patches the keyed rows: it captures whether the reader was near
// the top (<45px) and, when browsing history, the first visible record's key
// plus its offset inside the viewport. After the commit, near-top stays at top
// and history restores the same key/offset; a trimmed anchor falls back to the
// nearest retained record or a valid boundary. A new game resets to the top,
// and the captured game id keeps a late callback from an older game from
// scrolling the new list.
const logEl = ref<HTMLElement | null>(null)
interface Anchor { gameId: string | null; nearTop: boolean; key: string | null; viewportOffset: number; index: number }

// Capture runs synchronously in the pre-flush watcher (before Vue patches the
// keyed rows); restore runs after the DOM commit. Both steps are guarded by the
// captured game id so a late callback from an older game never scrolls the new
// list, and a superseded capture is dropped.
let pending: Anchor | null = null

// Game id of the last captured/restored list; a change means "new game" even
// when the row arrays happen to be empty on both sides.
let lastGameId: string | null = null

function captureAnchor(box: HTMLElement, previousRows: KeyedLogRow[] | undefined) {
  const currentGame = gameId.value
  const newGame = currentGame !== lastGameId
  lastGameId = currentGame
  if (newGame || !previousRows || previousRows.length === 0) {
    // First render or a new game: reset to the top after the commit.
    pending = { gameId: currentGame, nearTop: true, key: null, viewportOffset: 0, index: 0 }
    return
  }
  const top = box.scrollTop
  const boxTop = box.getBoundingClientRect().top
  const children = [...box.children]
  let index = children.findIndex(node => node.getBoundingClientRect().bottom > boxTop + 1)
  if (index < 0) index = Math.max(0, children.length - 1)
  const node = children[index] as HTMLElement | undefined
  pending = {
    gameId: currentGame,
    nearTop: top < 45,
    key: node?.dataset.logKey ?? null,
    // Distance from the top of the scroll viewport. Layout offsets (offsetTop)
    // are used on restore because the browser may already have clamped
    // scrollTop when rows above were removed.
    viewportOffset: node ? node.getBoundingClientRect().top - boxTop : 0,
    index,
  }
}

function restoreAnchor(box: HTMLElement) {
  const saved = pending
  pending = null
  if (!saved) return
  // A newer commit (another game or another log update) superseded this one.
  if (gameId.value !== saved.gameId) return
  if (saved.nearTop || !box.children.length) { box.scrollTop = 0; return }
  const patched = [...box.children] as HTMLElement[]
  let anchorIndex = saved.key ? patched.findIndex(el => el.dataset.logKey === saved.key) : -1
  let viewportOffset = saved.viewportOffset
  if (anchorIndex < 0) {
    // Anchor trimmed: nearest retained record by position, shown at the top of
    // the viewport; an empty list falls back to the top boundary.
    anchorIndex = Math.min(saved.index, patched.length - 1)
    viewportOffset = 0
  }
  // Keep the anchored row at the same distance from the top of the viewport:
  // scrollTop = row layout offset - saved viewport distance. offsetTop is
  // measured against the content origin and never depends on scrollTop.
  const target = patched[anchorIndex]!.offsetTop - viewportOffset
  const max = Math.max(0, box.scrollHeight - box.clientHeight)
  box.scrollTop = Math.min(Math.max(0, target), max)
}

watch(rows, (_nextRows, previousRows) => {
  const box = logEl.value
  if (box) captureAnchor(box, previousRows)
}, { flush: 'pre' })
onUpdated(() => {
  const box = logEl.value
  if (box) restoreAnchor(box)
})
</script>

<template>
  <div class="logtitle"><strong>岛上动态</strong><span id="deckLeft">{{ deckLeft }}</span></div>
  <BotProgress />
  <div id="log" ref="logEl" role="log" aria-label="游戏日志">
    <div v-for="row in rows" :key="row.key" class="logline"
      :class="{ 'bot-thought': row.entry.kind === 'bot-thought', 'bot-fallback': row.entry.kind === 'bot-fallback' }"
      :data-log-key="row.key"><span v-if="row.entry.kind === 'bot-thought'" class="thought-tag">AI 决策摘要</span><span v-else-if="row.entry.kind === 'bot-fallback'" class="thought-tag fallback-tag">规则接手</span><b :style="{ color: playerColor(row.entry.color || '#7e8f69') }">{{ row.entry.name }}{{ row.entry.seat ? ` · ${row.entry.seat} 号` : '' }}</b> {{ row.entry.text }}<div v-if="thoughtToolLabels(row.entry).length" class="thought-tools"><span v-for="label in thoughtToolLabels(row.entry)" :key="label">查验 {{ label }}</span></div></div>
  </div>
</template>
