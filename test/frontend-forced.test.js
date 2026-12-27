import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadFrontend } from './load-frontend.js'

const game = await loadFrontend('../test/forced-entry.js')
const res = (wood, wheat = 0) => ({wood, brick: 0, sheep: 0, wheat, ore: 0})
const opponent = {name: 'Guest', color: 'blue', total: 8, needDiscard: true, get res() { throw Error('read opponent hand') }}
function setup(t) {
  const calls = [], shown = []
  const original = globalThis.window
  if (!globalThis.window) globalThis.window = {}
  const gate = game.installActionGate(action => { calls.push(structuredClone(action)); game.releaseGameAction(); return true }, () => {})
  const bridge = game.installDialogBridge()
  const detach = game.attachDialogHost({show(kind) { shown.push(kind) }})
  const initial = {id: 'G', turn: 3, phase: 'play', viewer: 0, current: 0, stealFrom: [],
    players: [{needDiscard: true, res: res(4, 4), total: 8}, opponent], offer: null}
  function patch(next) {
    const prev = game.snapshot.value
    bridge.sync(prev, next)
    game.setSnapshot(next)
    bridge.renderForced(next)
  }
  t.after(() => { bridge.reset(); detach(); game.setSnapshot(null); gate(); globalThis.window = original })
  return {bridge, calls, shown, initial, patch}
}

test('forced: one Vue host, same render keeps the card, mandatory priority survives steal collapse', t => {
  const {bridge, initial, patch, shown} = setup(t)
  assert.deepEqual(Object.keys(bridge).sort(), ['close','dismissForSettlement','open','renderForced','reset','settlementClosed','state','suspendForced','sync','vueKind','vueOwnsTop'], 'the classic dialog bridge is a thin forwarder with no legacy ownership routes')
  bridge.open('help')
  patch(initial)
  assert.equal(bridge.vueKind, 'discard')
  const count = shown.length
  patch({...initial})
  assert.equal(shown.length, count)
  patch({...initial, stealFrom:[1]})
  assert.equal(bridge.vueKind, 'steal')
  assert.equal(bridge.close('escape'), false)
  assert.equal(bridge.close('backdrop'), true)
  assert.equal(bridge.open('help'), false)
  bridge.renderForced(game.snapshot.value)
  assert.equal(bridge.vueKind, 'steal')
})

test('forced: reconcile private keys, changed quota, exact payload and stale selection after episode ends', t => {
  const {initial, patch, calls} = setup(t)
  patch(initial)
  const model = game.createDiscardSelection()
  for (const key of ['wood-0','wood-1','wheat-0','wheat-3']) assert.equal(model.toggle(key), '')
  assert.ok(model.toggle('wood-2'))
  patch({...initial, players:[{needDiscard:true, res:res(3,2), total:5},opponent]})
  assert.deepEqual([...model.selected].sort(), ['wheat-0','wood-0','wood-1'])
  assert.match(model.submit(), /取消 1 张/)
  model.toggle('wood-1')
  assert.equal(model.submit(), '')
  assert.deepEqual(calls, [{type:'action',action:{type:'discard',res:res(1,1)}}])
  patch({...initial, players:[{...initial.players[0], needDiscard:false},opponent]})
  patch(initial)
  assert.ok(model.submit())
  assert.equal(game.createDiscardSelection().selected.size, 0)
})

test('forced: only server targets, stale target/seat/game, disconnect, recovery and settlement', t => {
  const {bridge, initial, patch, calls} = setup(t)
  const steal = {...initial, stealFrom:[1]}
  patch(steal)
  const choose = game.createStealSelection()
  assert.deepEqual(choose.targets.value, [{seat:1,name:'Guest',color:'blue',total:8}])
  steal.stealFrom = []
  assert.equal(choose.steal(1), false)
  steal.stealFrom = [1]
  bridge.suspendForced()
  bridge.renderForced(steal)
  assert.equal(bridge.vueKind, null)
  assert.equal(choose.steal(1), false)
  patch(steal)
  assert.equal(bridge.vueKind, 'steal')
  assert.deepEqual(calls, [])
  const recovered = game.createStealSelection()
  assert.equal(recovered.steal(1), true)
  assert.equal(bridge.vueKind, null)
  assert.deepEqual(calls, [{type:'action',action:{type:'steal',from:1}}])
  patch({...initial,viewer:-1})
  assert.equal(bridge.vueKind, null)
  patch({...initial,id:'B'})
  assert.equal(bridge.vueKind, 'discard')
  assert.equal(recovered.steal(1), false)
  patch({...initial,phase:'over'})
  assert.equal(bridge.vueKind, null)
})

test('forced: spectators and other players waiting on a discard cannot explicitly open an invented task', t => {
  const {initial, patch, bridge} = setup(t)
  patch({...initial, players:[{...initial.players[0],needDiscard:false},opponent]})
  assert.equal(bridge.open('discard'), false)
  patch({...initial, viewer:-1})
  assert.equal(bridge.open('steal'), false)
  assert.equal(bridge.vueKind, null)
})
