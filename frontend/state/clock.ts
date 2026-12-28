import { shallowRef, triggerRef, watch } from 'vue'
import type { ActionTimer, GameSnapshot } from '../types/game'

interface ClockPlatform {
  now(): number
  schedule(tick: () => void, delay: number): number
  cancel(id: number): void
  listenVisible(tick: () => void): () => void
}

function browserPlatform(): ClockPlatform {
  return {
    now: () => performance.now(),
    schedule: (tick, delay) => window.setInterval(tick, delay),
    cancel: id => window.clearInterval(id),
    listenVisible(tick) {
      const onVisibilityChange = () => { if (!document.hidden) tick() }
      document.addEventListener('visibilitychange', onVisibilityChange)
      return () => document.removeEventListener('visibilitychange', onVisibilityChange)
    },
  }
}

let anchor: { serverNow: number; receivedAt: number } | undefined
const displayTime = shallowRef(0)
const subscribers = new Set<() => void>()
let stopClock: (() => void) | undefined

export function recordClockSnapshot(state: GameSnapshot, receivedAt: number) {
  anchor = { serverNow: state.serverNow ?? state.startedAt, receivedAt }
  displayTime.value = anchor.serverNow
}

export function serverNowAt(now: number) {
  return anchor ? anchor.serverNow + (now - anchor.receivedAt) : 0
}

export function displayServerNow() {
  return displayTime.value
}

export function subscribeDisplayClock(tick: () => void) {
  subscribers.add(tick)
  return () => { subscribers.delete(tick) }
}

export function startDisplayClock(platform: ClockPlatform = browserPlatform()): () => void {
  if (stopClock) return stopClock

  const tick = () => {
    if (stopClock !== stop) return
    displayTime.value = serverNowAt(platform.now())
    for (const subscriber of subscribers) subscriber()
  }
  const interval = platform.schedule(tick, 250)
  const unlisten = platform.listenVisible(tick)
  const stop = () => {
    if (stopClock !== stop) return
    stopClock = undefined
    platform.cancel(interval)
    unlisten()
  }
  stopClock = stop
  tick()
  return stop
}

/**
 * Vue subscribers of the shared snapshot/room refs must follow plain classic
 * assignments (window.S = ..., window.currentRoom = ... in browser fixtures).
 * Those assignments bypass Vue's proxies; they only bump the revision, and
 * this microtask re-notifies the same refs once so the subscribers re-run.
 */
let revisionRefs: { snapshot: { readonly value: unknown }; room: { readonly value: unknown } } | null = null
/** The shared refs the classic-assignment notifier re-notifies (set by main.ts). */
export function registerRevisionRefs(snapshotRef: unknown, roomRef: unknown) {
  revisionRefs = { snapshot: snapshotRef as { readonly value: unknown }, room: roomRef as { readonly value: unknown } }
}
export function createRevisionNotifier(_refs?: unknown) {
  return () => {
    // Classic fixtures assign window.S / window.currentRoom in plain synchronous
    // code. Bump the shared shallow refs right away; the same-tick notifications
    // coalesce to one flush on a microtask so subscribers (settlement sync,
    // components) re-run exactly like the classic render() loop after a change.
    if (!revisionRefs) return
    // Shallow refs: triggerRef synchronously re-runs every subscriber, the same
    // way the classic render() loop followed a fixture assignment. A burst of
    // assignments in one synchronous script therefore updates the Vue views on
    // every assignment instead of only the final state.
    triggerRef(revisionRefs.snapshot as never)
    triggerRef(revisionRefs.room as never)
  }
}
// The notifier re-notifies on a microtask; these plain watchers keep the
// subscribers (settlement sync, components) in step even when the classic
// fixture assigns window.S / window.currentRoom in a tight synchronous loop.
export function startRevisionWatch(): () => void {
  if (!revisionRefs) return () => {}
  const stopA = watch(() => revisionRefs!.snapshot.value, () => {})
  const stopB = watch(() => revisionRefs!.room.value, () => {})
  return () => { stopA(); stopB() }
}

export function selectViewerTimer(state: GameSnapshot): ActionTimer | null {
  if (state.phase === 'over' || state.winner != null || !Array.isArray(state.timers) || !state.timers.length) return null
  const sorted = state.timers.slice().sort((a, b) => a.deadline - b.deadline || a.actor - b.actor)
  const own = state.viewer >= 0 ? sorted.find(timer => timer.actor === state.viewer) : undefined
  const main = sorted.find(timer => timer.kind === 'turn' || timer.kind === 'setup')
  return own ?? main ?? (state.viewer < 0 ? sorted[0] ?? null : null)
}

function timerLabel(state: GameSnapshot, timer: ActionTimer) {
  const actor = state.players?.[timer.actor]
  const own = timer.actor === state.viewer
  const name = actor ? `${actor.name}${actor.kind === 'bot' ? ` · ${timer.actor + 1} 号` : ''}` : '玩家'
  switch (timer.kind) {
    case 'turn': return own ? '你的回合' : `${name} 的回合`
    case 'setup': return own ? '你的摆放' : `${name} 的摆放`
    case 'discard': return own ? '你的弃牌' : `${name} 的弃牌`
    case 'offer': return own ? '回应交易' : `${name} 回应交易`
    default: return own ? '你的行动' : `${name} 的行动`
  }
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

export function actionTimerDisplay(state: GameSnapshot | null, now = displayServerNow()) {
  if (state === null) return null
  const timer = selectViewerTimer(state)
  if (!timer) return null
  const remaining = Math.max(0, timer.deadline - now)
  const seconds = Math.ceil(remaining / 1000)
  const label = timerLabel(state, timer)
  const total = Math.max(0, (state.settings?.actionSeconds || 0) * 1000)
  const expired = remaining === 0
  const waiting = '时间已到，正在等待系统处理'
  return {
    kind: timer.kind,
    label,
    text: `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(seconds % 60)}`,
    progress: (total > 0 ? Math.min(1, remaining / total) : 0).toFixed(4),
    urgent: !expired && remaining <= 10000,
    expired,
    aria: `${label}，${expired ? waiting : `剩余 ${seconds} 秒`}`,
    title: expired ? waiting : '行动超时后由系统自动继续',
  }
}

export function gameDurationDisplay(state: GameSnapshot | null, now = displayServerNow()) {
  if (!state?.startedAt) return null
  const seconds = Math.max(0, Math.floor(((state.endedAt ?? now) - state.startedAt) / 1000))
  return `${twoDigits(Math.floor(seconds / 3600))}:${twoDigits(Math.floor(seconds / 60) % 60)}:${twoDigits(seconds % 60)}`
}
