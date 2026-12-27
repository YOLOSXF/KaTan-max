// Phase 4 public snapshot fixtures: schema, privacy, viewer semantics, frozen
// clocks/timestamps, bank edges, dice tally and log ordering guarantees.
// The fixtures are produced by test/fixtures/phase4/generate.mjs with the real
// engine (createGame/playerAct/serialize); this test never regenerates them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'phase4');
const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
const FILES = ['setup-human.json', 'play-human.json', 'play-spectator.json', 'over-human.json'];

const load = name => JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8'));
const fixtures = Object.fromEntries(FILES.map(name => [name, load(name)]));

// Every id/timestamp in the fixtures is normalized to a fixed epoch base so the
// snapshots are byte-stable across regeneration runs.
const EPOCH_BASE = 1767225600000; // 2026-01-01T00:00:00.000Z
const isFrozenTime = value => Number.isInteger(value) && value >= EPOCH_BASE && value < EPOCH_BASE + 3600_000;

const REQUIRED_KEYS = [
  'id', 'settings', 'phase', 'turn', 'winner', 'result', 'startedAt', 'endedAt', 'serverNow',
  'timers', 'bank', 'devPlayed', 'map', 'players', 'viewer', 'current', 'rolled', 'eventPending',
  'dice', 'tally', 'deckLeft', 'production', 'offer', 'lastOffer', 'longest', 'army',
  'roadBuildLeft', 'discardCount', 'robberPending', 'stealPending', 'needMoveRobber',
  'stealFrom', 'log', 'history', 'cards', 'legal',
];

function assertSchema(snap, label) {
  for (const key of REQUIRED_KEYS) assert.ok(key in snap, `${label}: missing key ${key}`);
  assert.equal(typeof snap.id, 'string', `${label}: id`);
  assert.ok(['setup', 'play', 'over'].includes(snap.phase), `${label}: phase`);
  assert.ok(Number.isInteger(snap.turn) && snap.turn >= 1, `${label}: turn`);
  assert.ok(isFrozenTime(snap.startedAt), `${label}: startedAt frozen (${snap.startedAt})`);
  assert.ok(isFrozenTime(snap.serverNow), `${label}: serverNow frozen (${snap.serverNow})`);
  assert.ok(snap.serverNow >= snap.startedAt, `${label}: serverNow >= startedAt`);
  if (snap.endedAt != null) assert.ok(isFrozenTime(snap.endedAt), `${label}: endedAt frozen`);
  assert.ok(Array.isArray(snap.timers), `${label}: timers array`);
  for (const timer of snap.timers) {
    assert.ok(['setup', 'turn', 'discard', 'offer'].includes(timer.kind), `${label}: timer kind`);
    assert.ok(Number.isInteger(timer.actor), `${label}: timer actor`);
    assert.ok(isFrozenTime(timer.deadline), `${label}: timer deadline frozen (${timer.deadline})`);
  }
  for (const r of RES) {
    assert.ok(Number.isInteger(snap.bank[r]) && snap.bank[r] >= 0 && snap.bank[r] <= 29, `${label}: bank ${r} in [0,29]`);
  }
  assert.ok(Array.isArray(snap.map.hexes) && snap.map.hexes.length > 0, `${label}: map hexes`);
  assert.ok(Array.isArray(snap.map.vertices) && snap.map.vertices.length > 0, `${label}: map vertices`);
  assert.ok(Array.isArray(snap.map.edges) && snap.map.edges.length > 0, `${label}: map edges`);
  assert.ok(Array.isArray(snap.map.ports), `${label}: map ports`);
  assert.ok(snap.map.hexes.some(h => h.id === snap.map.robber), `${label}: robber on a hex`);
  const vertexIds = new Set(snap.map.vertices.map(v => v.id));
  for (const e of snap.map.edges) {
    assert.ok(vertexIds.has(e.a) && vertexIds.has(e.b), `${label}: edge endpoints exist`);
    assert.ok(e.owner === null || typeof e.owner === 'string', `${label}: edge owner`);
  }
  assert.ok(Array.isArray(snap.players) && snap.players.length >= 2, `${label}: players`);
  for (const p of snap.players) {
    assert.equal(typeof p.id, 'string', `${label}: player id`);
    assert.equal(typeof p.name, 'string', `${label}: player name`);
    assert.ok(['human', 'bot'].includes(p.kind), `${label}: player kind`);
    assert.ok(Number.isInteger(p.total) && p.total >= 0, `${label}: player total`);
    assert.ok(Number.isInteger(p.devCount) && p.devCount >= 0, `${label}: devCount`);
    assert.ok(Array.isArray(p.settleVerts), `${label}: settleVerts`);
    assert.ok(Array.isArray(p.cityVerts), `${label}: cityVerts`);
    assert.ok(Array.isArray(p.roadEdges), `${label}: roadEdges`);
  }
  assert.ok(Array.isArray(snap.log), `${label}: log array`);
  for (const entry of snap.log) {
    assert.ok(isFrozenTime(entry.t), `${label}: log timestamp frozen (${entry.t})`);
    assert.equal(typeof entry.text, 'string', `${label}: log text`);
    assert.ok(entry.seat === null || Number.isInteger(entry.seat), `${label}: log seat`);
  }
  assert.ok(Array.isArray(snap.history), `${label}: history array`);
  for (let i = 1; i < snap.history.length; i++) {
    assert.ok(snap.history[i].seq > snap.history[i - 1].seq, `${label}: history seq increases`);
  }
}

function assertNoSecrets(text, label) {
  // Fictional names only; no credentials or private communication may leak into
  // the committed fixtures.
  for (const pattern of [/password/i, /passwd/i, /secret/i, /api[_-]?key/i, /\btoken\b/i, /Bearer\s+/i, /BEGIN [A-Z ]*PRIVATE KEY/]) {
    assert.ok(!pattern.test(text), `${label}: secret-like content matched ${pattern}`);
  }
}

test('all four fixtures exist, parse, and match the serialize schema', () => {
  for (const [name, snap] of Object.entries(fixtures)) {
    assertSchema(snap, name);
    assertNoSecrets(fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8'), name);
  }
});

test('setup-human: viewer 0 in setup phase with legal.setupPlayer targets', () => {
  const snap = fixtures['setup-human.json'];
  assert.equal(snap.viewer, 0);
  assert.equal(snap.phase, 'setup');
  assert.equal(snap.winner, null);
  assert.equal(snap.endedAt, null);
  assert.ok(snap.legal, 'setup snapshot carries legal moves');
  assert.ok(['settlement', 'road'].includes(snap.legal.kind));
  assert.equal(snap.legal.setupPlayer, snap.current);
  assert.ok(Array.isArray(snap.legal.setup) && snap.legal.setup.length > 0, 'legal.setup non-empty');
  const ids = new Set(snap.legal.kind === 'settlement'
    ? snap.map.vertices.map(v => v.id)
    : snap.map.edges.map(e => e.id));
  for (const id of snap.legal.setup) assert.ok(ids.has(id), `legal target ${id} exists on the map`);
  const setupTimer = snap.timers.find(t => t.kind === 'setup');
  assert.ok(setupTimer, 'setup countdown present');
  assert.equal(setupTimer.actor, snap.legal.setupPlayer);
  assert.equal(setupTimer.deadline - snap.serverNow, snap.settings.actionSeconds * 1000,
    'deadline anchored exactly one action window after serverNow');
});

test('play-human: rolled state, dice, bank edges 0 and 29, tally {6:1,7:2,8:1}', () => {
  const snap = fixtures['play-human.json'];
  assert.equal(snap.viewer, 0);
  assert.equal(snap.phase, 'play');
  assert.equal(snap.current, 0);
  assert.equal(snap.rolled, true);
  assert.ok(snap.dice && Number.isInteger(snap.dice.a) && Number.isInteger(snap.dice.b));
  assert.ok(snap.dice.a >= 1 && snap.dice.a <= 6 && snap.dice.b >= 1 && snap.dice.b <= 6);
  assert.ok(isFrozenTime(snap.dice.when), 'dice timestamp frozen');
  assert.deepEqual(snap.tally, { 6: 1, 7: 2, 8: 1 });
  const bankValues = RES.map(r => snap.bank[r]);
  assert.ok(bankValues.includes(0), `bank contains a 0 edge (${JSON.stringify(snap.bank)})`);
  assert.ok(bankValues.includes(29), `bank contains a 29 edge (${JSON.stringify(snap.bank)})`);
  // Bank conservation: every resource is either in the bank or in a hand.
  const heldTotal = snap.players.reduce((sum, p) => sum + p.total, 0);
  const bankTotal = bankValues.reduce((a, b) => a + b, 0);
  assert.equal(bankTotal + heldTotal, 29 * RES.length, 'bank + hands conserve all 145 cards');
  const me = snap.players[snap.viewer];
  assert.ok(me.res && typeof me.res === 'object', 'own resources visible');
  assert.ok(me.dev && typeof me.dev === 'object', 'own dev counts visible');
  assert.ok(me.ports && typeof me.ports === 'object', 'own port rates visible');
  assert.ok(snap.cards && typeof snap.cards === 'object', 'own dev cards visible');
  assert.ok(snap.legal, 'current player has legal build data');
  const turnTimer = snap.timers.find(t => t.kind === 'turn');
  assert.ok(turnTimer, 'turn countdown present');
  assert.equal(turnTimer.actor, snap.current);
});

test('play-human log: newest last, special characters, duplicate millisecond timestamps', () => {
  const snap = fixtures['play-human.json'];
  const log = snap.log;
  assert.ok(log.length >= 8, 'log has enough entries to exercise ordering');
  for (let i = 1; i < log.length; i++) {
    assert.ok(log[i].t >= log[i - 1].t, 'log timestamps are non-decreasing (append order)');
  }
  const counts = new Map();
  for (const entry of log) counts.set(entry.t, (counts.get(entry.t) || 0) + 1);
  assert.ok([...counts.values()].some(n => n >= 2), 'at least two entries share one millisecond timestamp');
  const joined = log.map(e => e.text).join('\n');
  assert.ok(/[▶⇄→]/.test(joined), 'log keeps special characters verbatim');
  assert.ok(log.some(e => /["\\<>]/.test(e.text)), 'log includes quote/backslash/angle-bracket characters');
  assert.ok(log.some(e => e.seat === null), 'system entries have null seat');
  assert.ok(log.some(e => Number.isInteger(e.seat)), 'player entries carry a seat number');
});

test('play-spectator: viewer -1, no private res/dev/ports/cards, legal null', () => {
  const snap = fixtures['play-spectator.json'];
  assert.equal(snap.viewer, -1);
  assert.equal(snap.phase, 'play');
  assert.equal(snap.legal, null);
  assert.equal(snap.cards, null);
  assert.deepEqual(snap.stealFrom, []);
  assert.equal(snap.needMoveRobber, false);
  for (const p of snap.players) {
    assert.equal(p.res, null, `${p.name}: spectator must not see resources`);
    assert.equal(p.dev, null, `${p.name}: spectator must not see dev breakdown`);
    assert.equal(p.ports, null, `${p.name}: spectator must not see port rates`);
    assert.ok(Number.isInteger(p.devCount), 'aggregate devCount stays public');
    assert.ok(Number.isInteger(p.total), 'aggregate hand size stays public');
  }
  // Public state remains complete for rendering.
  assert.ok(snap.dice, 'spectator sees the dice');
  assert.deepEqual(snap.tally, { 6: 1, 7: 2, 8: 1 });
  assert.ok(snap.log.length > 0, 'spectator sees the public log');
});

test('play-human and play-spectator describe the same public game state', () => {
  const human = fixtures['play-human.json'];
  const spec = fixtures['play-spectator.json'];
  assert.equal(human.id, spec.id);
  assert.equal(human.startedAt, spec.startedAt);
  assert.equal(human.serverNow, spec.serverNow);
  assert.equal(human.turn, spec.turn);
  assert.deepEqual(human.bank, spec.bank);
  assert.deepEqual(human.tally, spec.tally);
  assert.deepEqual(human.dice, spec.dice);
  assert.deepEqual(human.timers, spec.timers);
  assert.deepEqual(human.map, spec.map);
  assert.deepEqual(human.log, spec.log);
  assert.deepEqual(human.players.map(p => [p.id, p.name, p.total, p.devCount]),
    spec.players.map(p => [p.id, p.name, p.total, p.devCount]));
});

test('over-human: phase over, frozen endedAt, winner and final result', () => {
  const snap = fixtures['over-human.json'];
  assert.equal(snap.viewer, 0);
  assert.equal(snap.phase, 'over');
  assert.ok(Number.isInteger(snap.winner), 'winner seat recorded');
  assert.ok(isFrozenTime(snap.endedAt), 'endedAt frozen');
  assert.ok(snap.endedAt >= snap.startedAt);
  assert.deepEqual(snap.timers, [], 'no countdowns after the game ends');
  assert.equal(snap.legal, null);
  assert.ok(snap.result, 'final result present');
  assert.equal(snap.result.winner, snap.winner);
  assert.equal(snap.result.ranking[0].rank, 1);
  assert.equal(snap.result.ranking[0].player, snap.winner);
  assert.ok(snap.result.ranking[0].vp >= snap.settings.targetVP, 'winner reached the target');
  for (let i = 1; i < snap.result.ranking.length; i++) {
    assert.ok(snap.result.ranking[i].rank >= snap.result.ranking[i - 1].rank, 'ranking ordered');
    assert.ok(snap.result.ranking[i].vp <= snap.result.ranking[i - 1].vp, 'VP non-increasing');
  }
  // At game over every player's hidden VP cards become public.
  for (const p of snap.players) assert.ok(Number.isInteger(p.vp), 'final VP public for everyone');
});

test('timer re-anchoring contract: deadlines stay absolute against frozen serverNow', () => {
  // Receivers re-anchor at receive time: displayNow = serverNow + (localNow - receivedAt).
  // The JSON freezes both serverNow and every deadline, so a receiver applying the
  // formula at any later local time must reproduce the same remaining window.
  for (const name of ['setup-human.json', 'play-human.json']) {
    const snap = fixtures[name];
    assert.ok(snap.settings.actionSeconds > 0, `${name}: timed game`);
    assert.ok(snap.timers.length > 0, `${name}: has a countdown`);
    for (const timer of snap.timers) {
      const remainingAtReceive = timer.deadline - snap.serverNow;
      assert.ok(remainingAtReceive > 0 && remainingAtReceive <= snap.settings.actionSeconds * 1000,
        `${name}: remaining window inside (0, actionSeconds]`);
      const receivedAt = 1000, localNow = 6250; // arbitrary receive-time anchor
      const displayNow = snap.serverNow + (localNow - receivedAt);
      assert.equal(timer.deadline - displayNow, remainingAtReceive - (localNow - receivedAt),
        `${name}: re-anchored countdown decreases exactly by local elapsed time`);
    }
  }
  const over = fixtures['over-human.json'];
  assert.equal(over.timers.length, 0, 'over snapshot has nothing to re-anchor');
});

test('fixtures use fictional names and normalized deterministic ids', () => {
  const names = new Set();
  for (const snap of Object.values(fixtures)) for (const p of snap.players) names.add(p.name);
  assert.deepEqual([...names].sort(), ['艾拉', '博恩', '卡珊'].sort(), 'only the documented fictional cast appears');
  for (const snap of Object.values(fixtures)) {
    assert.match(snap.id, /^[0-9a-f]{8}-0000-4000-8000-[0-9a-f]{12}$/, 'game id normalized');
    for (const p of snap.players) assert.match(p.id, /^[0-9a-f]{8}$/, 'player id normalized to 8 hex chars');
  }
  // Same cast across every scenario keeps cross-fixture comparisons stable.
  const ids = Object.values(fixtures).map(s => s.players.map(p => p.id).join(','));
  assert.equal(new Set(ids).size, 1, 'player ids identical in every fixture');
});

test('README documents scenarios, generation, re-anchoring and privacy', () => {
  const readme = fs.readFileSync(path.join(FIXTURE_DIR, 'README.md'), 'utf8');
  for (const name of FILES) assert.ok(readme.includes(name), `README mentions ${name}`);
  assert.ok(readme.includes('generate.mjs'), 'README documents the generator');
  assert.ok(/serverNow/.test(readme) && /重定位|re-anchor/i.test(readme), 'README explains receive-time re-anchoring');
  assert.ok(/虚构|fictional/i.test(readme), 'README states names are fictional');
  assert.ok(/令牌|token/i.test(readme) && /密码|password/i.test(readme), 'README states the privacy policy');
});
