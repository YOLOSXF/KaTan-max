import type { ClientMessage, ConnectionStatus, Mode, ServerMessage } from '../types/protocol'
import { parseMessage } from './messages'

interface SessionEvents {
  onMessage(message: ServerMessage): void
  onConnection(status: ConnectionStatus): void
  onDisconnect(): void
  onNotice(message: string): void
}

interface Platform {
  location: Pick<Location, 'protocol' | 'host' | 'search'>
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  open(url: string): WebSocket
  schedule(fn: () => void, delay: number): number
  cancel(id: number): void
  listen(event: 'online' | 'visible', fn: () => void): () => void
  navigate(url: string): void
  replace(url: string): void
}

function browserPlatform(): Platform {
  return {
    location, storage: localStorage,
    open: url => new WebSocket(url),
    schedule: (fn, delay) => window.setTimeout(fn, delay),
    cancel: id => window.clearTimeout(id),
    listen(event, fn) {
      if (event === 'online') {
        window.addEventListener('online', fn)
        return () => window.removeEventListener('online', fn)
      }
      const visible = () => { if (!document.hidden) fn() }
      document.addEventListener('visibilitychange', visible)
      return () => document.removeEventListener('visibilitychange', visible)
    },
    navigate: url => location.assign(url),
    replace: url => history.replaceState(null, '', url),
  }
}

const tokenKey = (code: string, watching: boolean) => (watching ? 'catan_watch_tk_' : 'catan_tk_') + code

export function createSession(events: SessionEvents, platform: Platform = browserPlatform()) {
  const { location, storage } = platform
  let started = false, disposed = false
  let socket: WebSocket | null = null
  let code = '', name = '', password = '', watching = false
  let token: string | null = null
  let retryAllowed = false, attempts = 0
  let timer: number | undefined
  const unsubscribe: (() => void)[] = []

  function detach() {
    if (timer !== undefined) platform.cancel(timer)
    timer = undefined
    const old = socket
    socket = null
    if (old) {
      old.onopen = old.onmessage = old.onclose = null
      old.close()
    }
  }

  function receive(message: ServerMessage, admitted: boolean) {
    switch (message.type) {
      case 'created':
        retryAllowed = false
        platform.navigate('/?room=' + encodeURIComponent(message.code))
        break
      case 'left': {
        retryAllowed = false
        const key = tokenKey(code, watching)
        if (storage.getItem(key) === token) storage.removeItem(key)
        token = null
        platform.navigate('/')
        break
      }
      case 'me': {
        token = message.token
        watching = !!message.spectator
        if (code) {
          storage.setItem(tokenKey(code, watching), token)
          // Role changes reuse the same credential. A different token is an
          // independent seat (e.g. spectating a match you are also playing).
          const other = tokenKey(code, !watching)
          if (storage.getItem(other) === token) storage.removeItem(other)
        }
        break
      }
      case 'joined':
      case 'room': {
        watching = message.room.viewerKind === 'spectator' || message.room.mode === 'ai-only'
        const query = '?room=' + encodeURIComponent(message.room.code) + (watching ? '&watch=1' : '')
        if (location.search !== query) platform.replace('/' + query)
        break
      }
      case 'error':
        if (!admitted && /密码|不存在|已满/.test(message.msg)) {
          retryAllowed = false
          events.onConnection('rejected')
        }
        break
    }
    events.onMessage(message)
  }

  function open(mode: Mode = 'multiplayer') {
    if (!started || disposed) return
    detach()
    events.onConnection('connecting')
    const params = new URLSearchParams({ name })
    if (code) {
      params.set('room', code)
      if (password) params.set('password', password)
      if (watching) params.set('spectate', '1')
      if (token) params.set('token', token)
    } else params.set('mode', mode)
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const active = platform.open(`${protocol}//${location.host}/ws?${params}`)
    socket = active
    let admitted = false
    active.onopen = () => {
      if (socket !== active) return
      attempts = 0
      events.onConnection('connected')
    }
    active.onmessage = event => {
      if (socket !== active) return
      const message = parseMessage(event.data)
      if (!message) {
        events.onNotice('收到无效服务器消息')
        return
      }
      if (message.type === 'me' || message.type === 'joined') admitted = true
      receive(message, admitted)
    }
    active.onclose = event => {
      if (socket !== active) return
      socket = null
      events.onDisconnect()
      events.onConnection('disconnected')
      if (event.code === 4001) {
        retryAllowed = false
        events.onNotice('此席位已在另一个页面打开')
      }
      if (!retryAllowed || !code) return
      events.onNotice('连接断开，正在重连…')
      const delay = 1500 * 2 ** Math.min(attempts++, 3)
      const id = platform.schedule(() => {
        if (timer !== id) return
        timer = undefined
        reconnect()
      }, delay)
      timer = id
    }
  }

  function reconnect() {
    if (retryAllowed && code && name && timer === undefined && !socket) open()
  }

  function join(nickname: string, roomCode: string, secret: string, watch: boolean) {
    if (!started || disposed) return
    name = nickname
    code = roomCode
    watching = watch
    password = secret
    token = storage.getItem(tokenKey(code, watching))
    retryAllowed = true
    attempts = 0
    open()
  }

  function start() {
    if (started || disposed) return
    started = true
    const query = new URLSearchParams(location.search)
    const roomCode = query.get('room')?.toUpperCase()
    const nickname = storage.getItem('catan_name')?.trim()
    if (roomCode && nickname) join(nickname, roomCode, '', query.get('watch') === '1')
    unsubscribe.push(platform.listen('online', reconnect), platform.listen('visible', reconnect))
  }

  function dispose() {
    if (disposed) return
    disposed = true
    retryAllowed = false
    detach()
    for (const stop of unsubscribe) stop()
    token = null
    password = ''
    events.onConnection('idle')
  }

  return {
    start, dispose, join,
    create(nickname: string, mode: Mode) {
      if (!started || disposed) return
      name = nickname
      code = password = ''
      watching = retryAllowed = false
      token = null
      open(mode)
    },
    canResume: (roomCode: string) => !!storage.getItem(tokenKey(roomCode, false)),
    send(command: ClientMessage) {
      if (socket?.readyState !== 1) {
        events.onNotice('连接尚未恢复，请稍后重试')
        return false
      }
      socket.send(JSON.stringify(command))
      return true
    },
    get socket() { return socket },
    get token() { return token },
  }
}
