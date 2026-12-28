import { createApp, nextTick, type Component } from 'vue'
import App from './App.vue'
import HandTray from './components/game/HandTray.vue'
import PlayerPanel from './components/game/PlayerPanel.vue'
import SettlementView from './components/game/SettlementView.vue'
import TradeOfferDialog from './components/game/dialogs/TradeOfferDialog.vue'
import TradeOfferBar from './components/game/dialogs/TradeOfferBar.vue'
import { observeOffers } from './state/trade'
import DialogHost from './components/game/dialogs/DialogHost.vue'
import GameHeader from './components/game/GameHeader.vue'
import GameDuration from './components/game/GameDuration.vue'
import GameSidebar from './components/game/GameSidebar.vue'
import GameLog from './components/game/GameLog.vue'
import MobileInfoButton from './components/game/MobileInfoButton.vue'
import ActionBar from './components/game/ActionBar.vue'
import BuildConfirmHost from './components/game/BuildConfirmHost.vue'
import GameHint from './components/game/GameHint.vue'
import { installSettlementBridge } from './state/settlement'
import { installDialogBridge, installLegacyBridge, setRevisionNotifier } from './bridge/legacy'
import { submitGameAction } from './bridge/actions'
import { installBoardBridge } from './bridge/board'
import { releaseGameAction } from './state/actions'
import { disposeActionBridge } from './bridge/legacy'
import { createRevisionNotifier, registerRevisionRefs, startDisplayClock, startRevisionWatch } from './state/clock'
import { game, startupError } from './state/lobby'
import { room, snapshot } from './state/game'
import { boardSelection, selectionSnapshot } from './state/boardSelection'
import { availability } from './state/actionAvailability'
import { createActionBarController } from './state/gameView'
import { hideBuildPreview, isBuildLongPressClick } from './components/game/buildPreview'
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

setRevisionNotifier(createRevisionNotifier({ snapshot, room }))
registerRevisionRefs(snapshot, room)
const session = installLegacyBridge()
// The dialog bridge only proxies classic openers and snapshot hooks to the
// typed controller; it reads no DOM. It must exist before the classic scripts
// load because their thin forwards call window.katanDialogs at click time. The
// typed action bridge is exposed the same way: window.submitGameAction is the
// stable typed entry the classic window.act forward calls; new code never
// calls window.act.
installDialogBridge()
const boardBridge = installBoardBridge()
Object.assign(window, { submitGameAction })
// Startup hook shared with the existing browser regressions: mounts a single
// panel into its placeholder with the same disposer tracking as startup.
installSettlementBridge()

// Register cleanup as panels mount, so failure at any later mount point can
// dispose the earlier panels while retaining the lobby's error presentation.
const panelDisposers: (() => void)[] = []
function disposePanels() {
  while (panelDisposers.length) panelDisposers.pop()?.()
}
// The typed action gate and its once-armed local-roll notification belong to
// this page instance: dispose clears them on app unmount or startup failure.
function disposeSession() {
  session.dispose()
  boardBridge.dispose()
  disposeActionBridge()
  releaseGameAction()
  hideBuildPreview()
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
  app.onUnmount(disposeSession)
  app.onUnmount(disposePanels)
  app.mount('#lobby')
  await loadClassic(gameUrl)
  await loadClassic(boardUrl)
  // Vue owns the header contents (room code, banner, single stable #turnTimer,
  // connection label and controls) and the board caption (#boardSubtitle +
  // #gameDuration). Both mount through the same disposer tracking as the rest.
  mountPanel(GameHeader, 'gameHeader')
  mountPanel(GameDuration, 'boardCaptionHost')
  // The sidebar heading/badges/bank/stats render into their fixed hosts via
  // Teleport; #side itself is never a mount target and #playerCards stays
  // PlayerPanel's independent root. GameSidebar is also the single adapter
  // for #diceStats.hidden and #game.info-open.
  mountPanel(GameSidebar, 'sidebarHeadingHost')
  // GameLog owns the .logbox contents: log title + #deckLeft, the #botProgress
  // status box (BotProgress child) and the keyed #log scroll container. The
  // host keeps its class; #side/#playerCards are never mount targets here.
  mountPanel(GameLog, 'logBox')
  mountPanel(MobileInfoButton, 'mobileInfoBtnHost')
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
  // T8: Vue owns the footer actions (over/setup/spectator/normal branches,
  // build buttons, live selection state and the build cost-card preview
  // events), the touch confirmation bar (reads the single selection instance)
  // and the board hint text. #hint keeps its id/role=status on the host element
  // (Vue only owns its text node), so the classic resource animation keeps
  // measuring the same stable node. ActionBar binds dock hover once for
  // #actionbar; BuildConfirm syncs #buildConfirm.hidden as the single adapter.
  panelDisposers.push(hideBuildPreview)
  mountPanel(ActionBar, 'actionbar')
  mountPanel(BuildConfirmHost, 'buildConfirm')
  mountPanel(GameHint, 'hint')
  installClassicForwards()
  game.value = window.katanGame
  await nextTick()
  // The shared clock ticks the Vue timers through displayTime; no classic
  // callback renders dialog timers any more.
  panelDisposers.push(startDisplayClock())
  panelDisposers.push(startRevisionWatch())
  session.start()
}

// Transitional compatibility forwards for the browser fixtures and classic
// callers (removed in T9): each one only forwards to the typed modules the Vue
// components already use. The action bar itself uses Vue events; no classic
// inline attribute remains.
function installClassicForwards() {
  const compatibility = createActionBarController({
    submit: action => submitGameAction(action),
    toggle: mode => boardSelection.toggle(mode),
    openTrade: () => { window.katanDialogs?.open('trade') },
  })
  const latest = (action: 'roll' | 'road' | 'settlement' | 'city' | 'buyDev' | 'trade' | 'endTurn') =>
    availability(selectionSnapshot.value, action)
  Object.assign(window, {
    // togglePick / explainUnavailable: the same availability table and selection
    // instance as the Vue BuildButtons; a blocked toggle explains once.
    togglePick: (mode: 'road' | 'settlement' | 'city') => {
      const reason = compatibility.togglePick(mode, latest)
      if (reason) window.katanPresentation.toast(reason)
    },
    explainUnavailable: (action: 'roll' | 'road' | 'settlement' | 'city' | 'buyDev' | 'trade' | 'endTurn') => {
      const result = latest(action)
      if (result.enabled) return ''
      window.katanPresentation.toast(result.reason)
      return result.reason
    },
    // Touch confirmation forwards (the Vue BuildConfirm calls the same methods).
    confirmBoardAction: () => boardSelection.confirm(),
    cancelBoardAction: () => boardSelection.cancelPending(),
    // The 700ms same-button synthetic-click window after a long press is owned
    // by the ActionBar preview controller; this is its classic read entry.
    isBuildLongPressClick,
  })
}

start().catch(error => {
  disposePanels()
  disposeSession()
  game.value = undefined
  startupError.value = true
  console.error(error)
})
