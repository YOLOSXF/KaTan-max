// Deterministic generator for the Phase 4 public snapshot fixtures.
//
//   node test/fixtures/phase4/generate.mjs
//
// Uses the real engine (createGame/playerAct/serialize). The engine snapshots
// its `node:crypto` named imports at link time, so a module resolve hook swaps
// that import for a seeded shim BEFORE game/engine.js is loaded; Date.now and
// Math.random are patched the same way. Repeated runs are byte-identical.
// Fictional names only; serialize() strips private data per viewer.
// See README.md for scenario descriptions and the timer re-anchoring contract.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_URL = new URL('../../../game/engine.js', import.meta.url).href;
const EPOCH_BASE = 1767225600000; // 2026-01-01T00:00:00.000Z — every timestamp derives from this.
const SEED = 20261227;
const NAMES = ['艾拉', '博恩', '卡珊']; // fictional cast, seats 0..2
const KINDS = ['human', 'bot', 'human'];
const SETTINGS = { mapSize: 'small', targetVP: 10, startBonus: 'none', actionSeconds: 30 };
const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];

// Shared deterministic state, reachable from both the shim and the driver.
const det = {
  now: EPOCH_BASE,
  uuidSeq: 0,
  diceQueue: null, // exact die results (0..5) consumed by the next forced roll
  rndState: SEED,
};
// mulberry32: small, well-distributed, fully deterministic across platforms.
function rnd() {
  det.rndState = (det.rndState + 0x6D2B79F5) | 0;
  let t = Math.imul(det.rndState ^ (det.rndState >>> 15), 1 | det.rndState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const advance = ms => { det.now += ms; return det.now; };
// Each scenario is an independent game: restart the clock, PRNG and id counter
// so every fixture derives from the same seed and shares normalized ids.
function resetScenario() {
  det.now = EPOCH_BASE;
  det.uuidSeq = 0;
  det.diceQueue = null;
  det.rndState = SEED;
}
const forceDice = pair => { det.diceQueue = pair.map(v => v - 1); };
const clearForcedDice = () => { det.diceQueue = null; };

// The shim replaces `import { randomInt, randomUUID } from 'crypto'` inside
// game/engine.js only. It reads the shared state through globalThis so the
// driver can steer dice and ids without touching production code.
globalThis.__phase4FixtureDet = det;
const SHIM = `
const det = globalThis.__phase4FixtureDet;
function rnd() {
  det.rndState = (det.rndState + 0x6D2B79F5) | 0;
  let t = Math.imul(det.rndState ^ (det.rndState >>> 15), 1 | det.rndState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randomInt = n => {
  if (det.diceQueue) {
    if (n !== 6) throw new Error('unexpected randomInt(' + n + ') while forcing dice');
    if (!det.diceQueue.length) throw new Error('forced dice queue exhausted');
    return det.diceQueue.shift();
  }
  return Math.floor(rnd() * n);
};
export const randomUUID = () => {
  const h = (++det.uuidSeq).toString(16).padStart(8, '0');
  return h + '-0000-4000-8000-000000000000';
};
export default { randomInt, randomUUID };
`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'crypto' && context.parentURL === ENGINE_URL) {
      return { url: 'data:text/javascript,' + encodeURIComponent(SHIM), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const savedNow = Date.now;
const savedRandom = Math.random;
Date.now = () => det.now;
Math.random = rnd;

const must = (err, what) => { if (err !== null) throw new Error(`${what}: ${err}`); };
const handTotal = p => RES.reduce((sum, r) => sum + p.res[r], 0);

// Play the whole setup phase through playerAct, always taking the first legal
// target so the sequence is a pure function of the seeded map.
function playSetup(g, engine) {
  let guard = 0;
  while (g.phase === 'setup') {
    if (guard++ > 64) throw new Error('setup did not terminate');
    const step = g.setupSteps[g.setupStep];
    const legal = engine.legalSetup(g);
    if (!legal.length) throw new Error('no legal setup target');
    const act = step.kind === 'settlement'
      ? { type: 'placeSettlement', vertex: legal[0] }
      : { type: 'placeRoad', edge: legal[0] };
    must(engine.playerAct(g, g.players[step.p].id, act, advance(1000)), `setup ${step.kind}`);
  }
}

// Resolve mandatory discard/robber/steal events after a roll so the turn can
// end. All choices take the first legal option (deterministic).
function resolveRobberEvents(g, engine) {
  for (const qi of [...g.discardQueue]) {
    const p = g.players[qi];
    const need = Math.floor(handTotal(p) / 2);
    const res = Object.fromEntries(RES.map(r => [r, 0]));
    let left = need;
    for (const r of RES) { const take = Math.min(left, p.res[r]); res[r] = take; left -= take; }
    must(engine.playerAct(g, p.id, { type: 'discard', res }, advance(250)), 'discard');
  }
  if (g.needMoveRobber) {
    const hex = g.map.hexes.find(h => h.id !== g.map.robber);
    must(engine.playerAct(g, g.players[g.current].id, { type: 'moveRobber', hex: hex.id }, advance(250)), 'moveRobber');
  }
  if (g.stealFrom.length) {
    must(engine.playerAct(g, g.players[g.current].id, { type: 'steal', from: g.stealFrom[0] }, advance(250)), 'steal');
  }
}

// One full turn: forced roll, mandatory events resolved, endTurn.
function playTurn(g, engine, pair) {
  forceDice(pair);
  must(engine.playerAct(g, g.players[g.current].id, { type: 'roll' }, advance(1000)), 'roll');
  clearForcedDice();
  resolveRobberEvents(g, engine);
  must(engine.playerAct(g, g.players[g.current].id, { type: 'endTurn' }, advance(1000)), 'endTurn');
}

// Move cards between the bank and a hand keeping conservation intact. Used to
// pin the documented bank edge values (0 and 29) without touching production.
function transfer(g, seat, resource, amount) {
  if (amount > 0 && g.bank[resource] < amount) throw new Error(`bank underflow for ${resource}`);
  if (amount < 0 && g.players[seat].res[resource] < -amount) throw new Error(`hand underflow for ${resource}`);
  g.players[seat].res[resource] += amount;
  g.bank[resource] -= amount;
}

function writeFixture(name, snapshot) {
  fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(snapshot, null, 2) + '\n');
  console.log(`wrote ${name} (phase=${snapshot.phase} viewer=${snapshot.viewer} turn=${snapshot.turn})`);
}

async function main() {
  const engine = await import(ENGINE_URL);
  const { createGame, playerAct, serialize } = engine;
  const settings = { ...SETTINGS, playerNames: NAMES, playerKinds: KINDS };

  // ---- setup-human: fresh game, viewer 0 about to place a settlement. ----
  resetScenario();
  const gSetup = createGame(settings);
  writeFixture('setup-human.json', serialize(gSetup, gSetup.players[0].id));

  // ---- play-human / play-spectator: one game, two views. ----
  // Turns rotate seats 0,1,2. Forced sums 6,7,7 give tally {6:1,7:2}; the
  // fourth turn (seat 0 again) rolls 8 and is snapshotted mid-turn, rolled.
  resetScenario();
  const gPlay = createGame(settings);
  playSetup(gPlay, engine);
  // Seat 1 carries a large hand so the forced 7s exercise the discard path.
  transfer(gPlay, 1, 'wood', Math.min(6, gPlay.bank.wood));
  transfer(gPlay, 1, 'brick', Math.min(5, gPlay.bank.brick));
  playTurn(gPlay, engine, [2, 4]); // seat 0 rolls 6
  playTurn(gPlay, engine, [3, 4]); // seat 1 rolls 7
  playTurn(gPlay, engine, [1, 6]); // seat 2 rolls 7
  if (gPlay.current !== 0) throw new Error(`expected seat 0 to act, got ${gPlay.current}`);
  forceDice([3, 5]);               // seat 0 rolls 8
  must(playerAct(gPlay, gPlay.players[0].id, { type: 'roll' }, advance(1000)), 'final roll');
  clearForcedDice();
  resolveRobberEvents(gPlay, engine);
  // Pin the documented bank edges after production, keeping card
  // conservation: drain ore fully into seat 2's hand (bank.ore = 0) and
  // settle sheep back to exactly 29 by moving the difference between the
  // bank and hands (setup grants / production may have touched it).
  transfer(gPlay, 2, 'ore', gPlay.bank.ore);
  let sheepDelta = gPlay.bank.sheep - 29; // >0: bank too full, <0: bank too empty
  for (let seat = 0; seat < gPlay.players.length && sheepDelta !== 0; seat++) {
    if (sheepDelta > 0) {
      transfer(gPlay, seat, 'sheep', sheepDelta);
      sheepDelta = 0;
    } else {
      const take = Math.min(-sheepDelta, gPlay.players[seat].res.sheep);
      transfer(gPlay, seat, 'sheep', -take);
      sheepDelta += take;
    }
  }
  if (sheepDelta !== 0) throw new Error('cannot pin sheep bank to 29');
  if (gPlay.bank.ore !== 0 || gPlay.bank.sheep !== 29) throw new Error('bank edges not pinned');
  const heldTotal = gPlay.players.reduce((sum, p) => sum + handTotal(p), 0);
  const bankTotal = RES.reduce((sum, r) => sum + gPlay.bank[r], 0);
  if (heldTotal + bankTotal !== 29 * RES.length) throw new Error('card conservation broken');
  // A log line with quote/backslash/angle-bracket characters, appended via
  // the engine's own addLog at the same frozen millisecond as the previous
  // entry so duplicate-timestamp ordering is exercised.
  engine.addLog(gPlay, gPlay.players[0], '测试日志："引号" \\ 反斜杠 <尖括号> & 符号');
  writeFixture('play-human.json', serialize(gPlay, gPlay.players[0].id));
  writeFixture('play-spectator.json', serialize(gPlay, null));

  // ---- over-human: continue the same game until seat 0 wins. ----
  // Seat 0 builds cities/settlements with funded resources (test-only hand
  // top-ups mirror what many production turns would grant) until checkWin
  // fires inside a real playerAct. targetVP is 10.
  let guard = 0;
  while (gPlay.phase !== 'over') {
    if (guard++ > 200) throw new Error('game did not finish');
    const pi = gPlay.current;
    const p = gPlay.players[pi];
    if (!gPlay.rolled) {
      must(playerAct(gPlay, p.id, { type: 'roll' }, advance(1000)), 'over-phase roll');
      resolveRobberEvents(gPlay, engine);
    }
    if (gPlay.phase === 'over') break;
    if (pi === 0) {
      // Fund and execute one real build per turn: city upgrade first (2 VP),
      // then new settlements along the road network.
      const legal = engine.legalBuild(gPlay, p, true);
      const target = legal.city[0] != null ? { type: 'buildCity', vertex: legal.city[0], cost: { wheat: 2, ore: 3 } }
        : legal.settlement[0] != null ? { type: 'buildSettlement', vertex: legal.settlement[0], cost: { wood: 1, brick: 1, sheep: 1, wheat: 1 } }
        : legal.road[0] != null ? { type: 'buildRoad', edge: legal.road[0], cost: { wood: 1, brick: 1 } }
        : null;
      if (target) {
        for (const [r, n] of Object.entries(target.cost)) {
          let missing = n - p.res[r];
          if (missing <= 0) continue;
          const fromBank = Math.min(missing, gPlay.bank[r]);
          transfer(gPlay, pi, r, fromBank);
          missing -= fromBank;
          if (missing > 0) {
            // Bank exhausted: recycle cards from other hands (conservation).
            for (let seat = 0; seat < gPlay.players.length && missing > 0; seat++) {
              if (seat === pi) continue;
              const take = Math.min(missing, gPlay.players[seat].res[r]);
              transfer(gPlay, seat, r, -take);
              transfer(gPlay, pi, r, take);
              missing -= take;
            }
          }
          if (missing > 0) throw new Error(`cannot fund ${r} for ${target.type}`);
        }
        const { cost, ...act } = target;
        must(playerAct(gPlay, p.id, act, advance(1000)), `over-phase ${act.type}`);
      }
    }
    if (gPlay.phase === 'over') break;
    must(playerAct(gPlay, p.id, { type: 'endTurn' }, advance(1000)), 'over-phase endTurn');
  }
  if (gPlay.winner !== 0) throw new Error(`expected seat 0 to win, got ${gPlay.winner}`);
  writeFixture('over-human.json', serialize(gPlay, gPlay.players[0].id));
}

try {
  await main();
} finally {
  Date.now = savedNow;
  Math.random = savedRandom;
  delete globalThis.__phase4FixtureDet;
}
