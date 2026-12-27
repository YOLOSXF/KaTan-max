import { createApp, nextTick, type Component } from 'vue'
import App from './App.vue'
import HandTray from './components/game/HandTray.vue'
import PlayerPanel from './components/game/PlayerPanel.vue'
import SettlementView from './components/game/SettlementView.vue'
import TradeOfferDialog from './components/game/dialogs/TradeOfferDialog.vue'
import TradeOfferBar from './components/game/dialogs/TradeOfferBar.vue'
import { observeOffers } from './state/trade'
import DialogHost from './components/game/dialogs/DialogHost.vue'
import ActionTimer from './components/game/ActionTimer.vue'
import { bindDockHover } from './components/game/dockHover'
import { installSettlementBridge } from './state/settlement'
import { installDialogBridge, installLegacyBridge } from './bridge/legacy'
import { submitGameAction } from './bridge/actions'
import { startDisplayClock } from './state/clock'
import { game, startupError } from './state/lobby'
import gameUrl from './legacy/game.js?url'
import boardUrl from './legacy/board.js?url'
import './style.css'

// Load as classic scripts so inline game actions and the Canvas module share
// one global lexical scope. Never resume a socket before the board is ready.
function loadClassic(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load ' + src))
    document.head.append(script)
  })
}

const session = installLegacyBridge()
// The dialog bridge only proxies classic openers and snapshot hooks to the
// typed controller; it reads no DOM. It must exist before the classic scripts
// load because their thin forwards call window.katanDialogs at click time. The
// typed action bridge is exposed the same way; it only forwards to window.act
// as resolved at call time.
installDialogBridge()
Object.assign(window, { submitGameAction })
// Startup hook shared with the existing browser regressions: mounts a single
// panel into its placeholder with the same disposer tracking as startup.
installSettlementBridge()

// Register cleanup as panels mount, so failure at any later mount point can
// dispose the earlier panels while retaining the lobby's error presentation.
const panelDisposers: (() => void)[] = []
// The header timer plaque. The classic banner is still rewritten as HTML, so
// the Vue ActionTimer is mounted on demand as a sibling of the banner text: one
// plaque per banner element, reused across redraws and disposed with the app.
// The timer node is created by Vue only (the classic page never writes it).
const turnTimers = new WeakMap<Element, HTMLElement>()
window.__katanTurnTimer = {
  turnTimerHost(banner: Element | null) {
    if (!banner) throw new Error('Missing #turnBanner')
    const existing = turnTimers.get(banner)
    if (existing) return existing
    const host = document.createElement('span')
    host.className = 'turn-timer-host'
    host.style.display = 'contents'
    turnTimers.set(banner, host)
    mountPanel(ActionTimer, host)
    const timer = host.querySelector('.turn-timer')
    if (timer) timer.id = 'turnTimer'
    return host
  },
}
function disposePanels() {
  while (panelDisposers.length) panelDisposers.pop()?.()
}
function mountPanel(component: Component, target: HTMLElement | string, props?: Record<string, unknown>) {
  if (typeof target === 'string') {
    const found = document.getElementById(target)
    if (!found) throw new Error(`Missing game mount point: #${target}`)
    target = found
  }
  const panel = createApp(component, props)
  const failure: { error?: unknown; failed: boolean } = { failed: false }
  // Vue catches setup/onMounted errors internally. Convert synchronous mount
  // failures back into startup failures after Vue finishes its partial mount.
  panel.config.errorHandler = error => { failure.error = error; failure.failed = true }
  panelDisposers.push(() => panel.unmount())
  try { panel.mount(target) }
  finally { panel.config.errorHandler = undefined }
  if (failure.failed) throw failure.error
}

async function start() {
  const app = createApp(App)
  app.onUnmount(session.dispose)
  app.onUnmount(disposePanels)
  app.mount('#lobby')
  await loadClassic(gameUrl)
  await loadClassic(boardUrl)
  mountPanel(PlayerPanel, 'playerCards')
  mountPanel(HandTray, 'handTray')
  mountPanel(SettlementView, 'result')
  // DialogHost mounts last among the dialog layers and before the session can
  // deliver a snapshot. It is the sole owner of #modal and #modalCard; a
  // missing placeholder fails startup before any connection is resumed.
  mountPanel(DialogHost, 'vueModalHost')
  panelDisposers.push(observeOffers())
  mountPanel(TradeOfferDialog, 'offerDialogHost')
  mountPanel(TradeOfferBar, 'offerBarHost')
  panelDisposers.push(bindDockHover(document.getElementById('actionbar')!, '.abtn'))
  game.value = window.katanGame
  await nextTick()
  // The shared clock ticks the Vue timers through displayTime; no classic
  // callback renders dialog timers any more.
  panelDisposers.push(startDisplayClock())
  session.start()
}

start().catch(error => {
  disposePanels()
  session.dispose()
  game.value = undefined
  startupError.value = true
  console.error(error)
})
