import { createApp, nextTick } from 'vue'
import App from './App.vue'
import HandTray from './components/game/HandTray.vue'
import PlayerPanel from './components/game/PlayerPanel.vue'
import SettlementView from './components/game/SettlementView.vue'
import { bindDockHover } from './components/game/dockHover'
import { installSettlementBridge } from './state/settlement'
import { installLegacyBridge } from './bridge/legacy'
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
installSettlementBridge()

async function start() {
  const app = createApp(App)
  app.onUnmount(session.dispose)
  app.mount('#lobby')
  await loadClassic(gameUrl)
  await loadClassic(boardUrl)
  const players = createApp(PlayerPanel)
  const hand = createApp(HandTray)
  const result = createApp(SettlementView)
  players.mount('#playerCards')
  hand.mount('#handTray')
  result.mount('#result')
  app.onUnmount(bindDockHover(document.getElementById('actionbar')!, '.abtn'))
  app.onUnmount(() => {
    players.unmount()
    hand.unmount()
    result.unmount()
  })
  game.value = window.katanGame
  await nextTick()
  session.start()
}

start().catch(error => {
  session.dispose()
  startupError.value = true
  console.error(error)
})
