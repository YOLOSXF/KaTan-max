import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { receiveHostMessage } from './setup-touch.mjs'

test('touch setup: host sees joined even when me, joined and room arrive synchronously', async () => {
  const host = new EventEmitter()
  const joined = receiveHostMessage(host, 'joined')
  // A single socket read can deliver all three frames before the next microtask.
  for (const type of ['me', 'joined', 'room']) {
    host.emit('message', Buffer.from(JSON.stringify({ type })))
  }
  assert.deepEqual(await joined, { type: 'joined' })
  assert.equal(host.listenerCount('message'), 0)
  assert.equal(host.listenerCount('error'), 0)
})
