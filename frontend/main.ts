import { createApp, nextTick } from 'vue'
import App from './App.vue'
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

async function start() {
  createApp(App).mount('#lobby')
  await loadClassic(gameUrl)
  await loadClassic(boardUrl)
  game.value = window.katanGame
  await nextTick()
  game.value.resume()
}

start().catch(error => {
  startupError.value = true
  console.error(error)
})
