import { createApp, nextTick } from 'vue'
import App from './App.vue'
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

async function start() {
  const app = createApp(App)
  app.onUnmount(session.dispose)
  app.mount('#lobby')
  await loadClassic(gameUrl)
  await loadClassic(boardUrl)
  game.value = window.katanGame
  await nextTick()
  session.start()
}

start().catch(error => {
  session.dispose()
  startupError.value = true
  console.error(error)
})
