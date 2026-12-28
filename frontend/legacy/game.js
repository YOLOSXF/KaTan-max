/* KatanPro 前端 */
const $ = (s) => document.querySelector(s);
const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
const CN = { wood: '木材', brick: '砖块', sheep: '羊毛', wheat: '小麦', ore: '矿石', desert: '沙漠' };
const IC = { wood: '🌲', brick: '🧱', sheep: '🐑', wheat: '🌾', ore: '🪨', desert: '🏜️' };
const HEXC = { wood: '#33513e', brick: '#96523f', sheep: '#6b8a55', wheat: '#b3934a', ore: '#66707e', desert: '#a89068' };
const DEV = { knight: ['骑士', '🛡️'], vp: ['胜利点', '⭐'], road: ['筑路工', '🛤️'], year: ['丰收之年', '🌻'], mono: ['垄断之年', '🏦'] };
const DICEU = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const {
  playerColor, displayTotal,
} = window.katanBridge;
// Always read the latest canonical snapshot through the typed state module.
function availabilityOf(action) { return window.katanBridge.availability(action); }
function boardMode() { return window.katanBoard?.mode ?? null; }
const botCatalogReady = window.katanLobby.catalogReady;

const ICON_PATHS = {
  settlement: '<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/>',
  city: '<path d="M3 21V9h7v12M10 21V3h10v18M1 21h22M6 12v2m0 3v1M14 7h2m-2 4h2m-2 4h2"/>',
  cards: '<rect x="7" y="3" width="13" height="17" rx="2"/><path d="M7 6H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11M13.5 7l3 4-3 4-3-4Z"/>',
  trade: '<path d="M3 7h17l-4-4m5 14H4l4 4M20 7l-4 4M4 17l4-4"/>',
  end: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  wheat: '<path d="M12 21V3M12 9c-5 0-7-3-6-6 4 0 6 3 6 6Zm0 5c5 0 7-3 6-6-4 0-6 3-6 6Zm0 5c-5 0-7-3-6-6 4 0 6 3 6 6Z"/>',
  mono: '<path d="m3 8 9-5 9 5H3Zm0 13h18M5 10v8m7-8v8m7-8v8"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>'
};
function icon(type) { return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[type] || ICON_PATHS.cards}</svg>`; }
// 底部建设选项的水彩成本卡：icon 用于按钮，card 用于悬停/长按预览。
let lastDiceStamp = null;
const DICE_MIN_ROLL_MS = 700, DICE_REMOTE_ROLL_MS = 650, DICE_SETTLE_MS = 480,
  DICE_RESULT_HOLD_MS = 350, DICE_RETURN_MS = 320, DICE_WAIT_TIMEOUT_MS = 8000,
  DICE_FACE_INTERVAL_MS = 80;
const PRODUCTION_HOLD_MS = 460, PRODUCTION_FLIGHT_MS = 720, PRODUCTION_MAX_CONCURRENT = 4,
  PRODUCTION_STAGGER_MS = 120;
let diceMotion = null, productionFx = null, productionRail = null, productionRailHideTimer = 0;
const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let hoverTarget = null;
function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function toast(msg, ok) {
  const d = document.createElement('div');
  d.className = 'toast' + (ok ? ' ok' : '');
  d.textContent = msg;
  $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), 3400);
}
// Keep unavailable actions focusable and explain them on mouse, touch or
// keyboard activation. The lobbies and the Vue dialog cards explain their own
// controls; the remaining classic scope (board zoom tools, hand entries and the
// footer fallback) still shares this capture handler.
document.addEventListener('click', e => {
  if (e.target.closest('#lobby, [role="dialog"][data-vue-owned]')) return;
  const button = e.target.closest('[aria-disabled="true"][data-disabled-reason]');
  if (!button) return;
  e.preventDefault(); e.stopImmediatePropagation(); toast(button.dataset.disabledReason);
}, true);
document.addEventListener('pointerdown', e => {
  if (e.target.closest('#lobby')) return;
  const field = e.target.closest('.fld,.checkline')?.querySelector(':disabled');
  if (field) toast(field.title || '只有房主可以修改此设置');
}, true);
// Presentation hooks run on either side of the canonical snapshot update.
function beforeSnapshot(previous, next) {
  const keepProduction = !!(productionFx && previous && previous.id === next.id && previous.viewer === next.viewer
    && productionFx.gameId === next.id && productionFx.diceWhen === next.dice?.when && next.winner == null);
  if (!keepProduction) cancelResourceMotion();
  // A new state for the current session releases the pending action through the
  // typed gate; an accepted roll's optimistic dice motion is consumed once here.
  if (window.katanActions?.takeLocalRoll()) startDiceMotion({ local: true, rollMs: DICE_MIN_ROLL_MS });
  // Selection validity is reconciled from the same next snapshot before it is
  // published and before the board is drawn; the controller keeps no pending copy.
  window.katanBoard?.reconcile(previous, next);
  const dialogs = window.katanDialogs;
  dialogs?.sync(previous, next);
  syncRobberMotion(previous, next);
}
function afterSnapshot(previous, next) {
  showGame();
  syncDiceMotion(previous, next);
  queueProductionMotion(previous, next);
  render();
}
function resetGamePresentation() {
  window.katanBoard?.clear();
  resetDicePresentation();
  cancelResourceMotion();
  window.katanDialogs?.reset();
  window.katanSettlement.reset();
}
function presentRoom(r) {
  if (!r.started) {
    $('#lobby').hidden = false;
    $('#game').hidden = true;
  }
}
function presentError(message) {
  window.katanActions?.release();
  window.katanSettlement.restartFailed();
  stopDiceMotion(true);
  cancelResourceMotion();
  toast(message);
}
function disconnected() {
  window.katanDialogs.suspendForced();
  window.katanBoard?.cancelPending();
  stopDiceMotion(true);
  cancelResourceMotion();
  window.katanActions?.release();
  window.katanSettlement.restartFailed();
}

function send(obj) { return window.katanBridge.send(obj); }
// Classic local-roll legality (no reduction of ambient motion) is decided here,
// at the game layer; the typed gate only notifies an accepted roll.
function localRollMotion(armed) {
  if (armed !== true) return;
  if (availabilityOf('roll').enabled && !prefersReducedMotion()) startDiceMotion({ local: true, rollMs: DICE_MIN_ROLL_MS });
}
// The legacy entry only forwards to the typed action gate; there is no second
// pending flag here. A refused or failed action returns false unchanged.
function act(a) {
  if (typeof window.submitGameAction !== 'function') return false;
  return window.submitGameAction(a) === true;
}
// explainUnavailable/togglePick/confirmBoardAction/cancelBoardAction are
// transitional compatibility forwards installed by main.ts (they share the
// single availability table and the one board selection instance the Vue
// components read); this classic script no longer owns them.
// Classic game-layer hooks consumed by the typed gate's session adapter: it
// notifies an accepted roll, and beforeSnapshot consumes the armed motion once.
window.katanActions = {
  release() { window.katanBridge.releaseAction(); },
  localRoll(armed) { localRollMotion(armed); },
  takeLocalRoll() { return window.katanBridge.takeLocalRoll() === true; },
};

/* ---------- 对局 ---------- */
function showGame() {
  $('#lobby').hidden = true;
  $('#game').hidden = false;
}
function me() { return S && S.viewer >= 0 ? S.players[S.viewer] : null; }

// T1/T2/T3: the header, banner, single #turnTimer, #boardSubtitle, #gameDuration,
// sidebar heading, badges, bank, dice statistics, game log, deck counter and bot
// progress are Vue-owned and read the shared state. The classic page keeps only
// the static dice refresh below (reconnect must restore faces without breaking
// animation).
function syncDiceStatic() {
  const stamp = S.dice?.when ?? null;
  if (!diceMotion && (stamp !== lastDiceStamp || !$('#diceView').innerHTML)) {
    renderDiceStatic(S.dice ?? null);
    lastDiceStamp = stamp;
  }
}
function render() {
  syncDiceStatic();
  renderModals();
  const spectating = !me();
  if ($('#game').classList.contains('spectating') !== spectating) needResizeFit = true;
  $('#game').classList.toggle('spectating', spectating);
  // The footer action bar, the touch confirmation bar and the board hint are
  // Vue-owned since T8 (they subscribe to the shared snapshot / selection
  // state); render() no longer writes them.
  window.katanSettlement.sync(); drawBoard();
}

function activePlayer() { return S.phase === 'setup' ? S.legal?.setupPlayer ?? S.current : S.current; }
/* ---------- 骰子动效 ---------- */
const DICE_POSITIONS = {1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
function dicePipMarkup(n) {
  const positions = DICE_POSITIONS[n] || [];
  return Array.from({length:9},(_,i)=>`<i${positions.includes(i) ? ' class="dice-pip"' : ''}></i>`).join('');
}
function dieMarkup(n) {
  return `<span class="dice-tile" aria-hidden="true">${dicePipMarkup(n)}</span>`;
}
function diceAnnouncement(dice) {
  return `骰子落定，${dice.a} 点加 ${dice.b} 点，共 ${dice.a + dice.b} 点`;
}
function setDicePhase(phase) {
  const view = $('#diceView'), stage = $('#diceStage'), card = $('#diceStageCard');
  view.dataset.phase = phase;
  if (phase === 'rolling') view.setAttribute('aria-busy', 'true');
  else view.removeAttribute('aria-busy');
  view.classList.toggle('rolled', phase === 'idle' && !!S?.dice);
  stage.hidden = phase === 'idle';
  if (phase === 'idle') delete stage.dataset.phase;
  else stage.dataset.phase = phase;
  if (phase !== 'idle') card.dataset.phase = phase;
}
function renderDiceStatic(dice) {
  const view = $('#diceView'), stage = $('#diceStage');
  view.innerHTML = dice
    ? `<span class="dice-caption">本轮骰点</span>${dieMarkup(dice.a)}${dieMarkup(dice.b)}<strong class="dice-total" aria-hidden="true">${dice.a + dice.b}</strong><span class="sr-only">${esc(diceAnnouncement(dice))}</span>`
    : '<span class="dice-caption">资源产出</span><span class="dice-pending">等待掷骰</span>';
  view.classList.toggle('rolled', !!dice);
  view.dataset.phase = 'idle';
  view.removeAttribute('aria-busy');
  stage.hidden = true;
  delete stage.dataset.phase;
}
function paintDiceStage(phase, a, b, total, caption) {
  const card = $('#diceStageCard');
  card.dataset.phase = phase;
  card.innerHTML = `<span class="dice-caption">${caption}</span><div class="dice-stage-dice">${dieMarkup(a)}${dieMarkup(b)}</div><strong class="dice-total dice-stage-total">${total}</strong>`;
}
function randomDiceFace() { return Math.floor(Math.random() * 6) + 1; }
function refreshDiceStageFaces(faces) {
  const tiles = $('#diceStageCard').querySelectorAll('.dice-tile');
  if (tiles.length !== 2) return;
  tiles[0].innerHTML = dicePipMarkup(faces[0]);
  tiles[1].innerHTML = dicePipMarkup(faces[1]);
}
function scheduleDiceTimer(ms, fn) {
  const motion = diceMotion;
  if (!motion) return;
  clearTimeout(motion.timer);
  motion.timer = setTimeout(() => {
    if (diceMotion !== motion) return;
    motion.timer = 0;
    fn();
  }, Math.max(0, ms));
}
function diceAnimationFrame(now) {
  const motion = diceMotion;
  if (!motion || motion.phase !== 'rolling') { if (motion) motion.frame = 0; return; }
  if (now - motion.lastFaceAt >= DICE_FACE_INTERVAL_MS) {
    motion.faces = [randomDiceFace(), randomDiceFace()];
    refreshDiceStageFaces(motion.faces);
    motion.lastFaceAt = now;
  }
  motion.frame = requestAnimationFrame(diceAnimationFrame);
}
function startDiceMotion({ local = false, result = null, rollMs = DICE_REMOTE_ROLL_MS } = {}) {
  if (!S || prefersReducedMotion()) return false;
  stopDiceMotion(false);
  const now = performance.now();
  const motion = diceMotion = {
    phase: 'rolling', local, result: local ? null : result, stamp: result?.when ?? null,
    start: now, minRollUntil: now + rollMs, faces: [randomDiceFace(), randomDiceFace()],
    lastFaceAt: now, gameId: S.id, frame: 0, timer: 0, watchdog: 0, animation: null,
  };
  setDicePhase('rolling');
  $('#diceView').innerHTML = '<span class="sr-only">骰子摇动中</span>';
  paintDiceStage('rolling', motion.faces[0], motion.faces[1], '…', '摇骰中');
  motion.frame = requestAnimationFrame(diceAnimationFrame);
  if (!local && result) scheduleDiceTimer(motion.minRollUntil - now, beginDiceSettle);
  else if (local) motion.watchdog = setTimeout(() => {
    if (diceMotion === motion && motion.phase === 'rolling' && !motion.result) stopDiceMotion(true);
  }, DICE_WAIT_TIMEOUT_MS);
  return true;
}
function receiveDiceResult(dice) {
  const motion = diceMotion;
  if (!motion || motion.phase !== 'rolling' || motion.result) return false;
  motion.result = dice;
  motion.stamp = dice.when;
  clearTimeout(motion.watchdog); motion.watchdog = 0;
  scheduleDiceTimer(motion.minRollUntil - performance.now(), beginDiceSettle);
  return true;
}
function beginDiceSettle() {
  const motion = diceMotion;
  if (!motion || motion.phase !== 'rolling' || !motion.result) return;
  motion.phase = 'settling';
  cancelAnimationFrame(motion.frame); motion.frame = 0;
  clearTimeout(motion.watchdog); motion.watchdog = 0;
  const dice = motion.result;
  setDicePhase('settling');
  paintDiceStage('settling', dice.a, dice.b, dice.a + dice.b, '本轮骰点');
  $('#diceView').innerHTML = `<span class="sr-only">${esc(diceAnnouncement(dice))}</span>`;
  scheduleDiceTimer(DICE_SETTLE_MS + DICE_RESULT_HOLD_MS, beginDiceReturn);
}
function beginDiceReturn() {
  const motion = diceMotion;
  if (!motion || motion.phase !== 'settling') return;
  motion.phase = 'returning';
  setDicePhase('returning');
  const card = $('#diceStageCard'), view = $('#diceView');
  const from = card.getBoundingClientRect(), to = view.getBoundingClientRect();
  if (!prefersReducedMotion() && from.width && from.height && typeof card.animate === 'function') {
    const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    const scale = Math.min(to.width / from.width, to.height / from.height);
    motion.animation = card.animate([
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: .25 }
    ], { duration: DICE_RETURN_MS, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'forwards' });
  }
  scheduleDiceTimer(DICE_RETURN_MS, () => {
    if (diceMotion !== motion) return;
    stopDiceMotion(true);
    startProductionMotion();
  });
}
function stopDiceMotion(restore = true) {
  const motion = diceMotion;
  if (!motion) return;
  diceMotion = null;
  cancelAnimationFrame(motion.frame);
  clearTimeout(motion.timer);
  clearTimeout(motion.watchdog);
  try { motion.animation?.cancel(); } catch {}
  const stage = $('#diceStage'), card = $('#diceStageCard');
  stage.hidden = true;
  delete stage.dataset.phase;
  card.removeAttribute('style');
  card.innerHTML = '';
  if (restore) {
    renderDiceStatic(S?.dice ?? null);
    lastDiceStamp = S?.dice?.when ?? null;
  } else {
    $('#diceView').dataset.phase = 'idle';
    $('#diceView').removeAttribute('aria-busy');
    $('#diceView').innerHTML = '';
  }
}
function resetDicePresentation() {
  stopDiceMotion(false);
  lastDiceStamp = null;
  $('#diceStage').hidden = true;
  delete $('#diceStage').dataset.phase;
  $('#diceStageCard').removeAttribute('style');
  $('#diceStageCard').innerHTML = '';
  $('#diceView').dataset.phase = 'idle';
  $('#diceView').removeAttribute('aria-busy');
  $('#diceView').innerHTML = '';
}
function syncDiceMotion(previous, next) {
  if (!previous || previous.id !== next.id) {
    resetDicePresentation();
    return;
  }
  const prevStamp = previous.dice?.when ?? null;
  const nextStamp = next.dice?.when ?? null;
  if (diceMotion) {
    if (diceMotion.phase === 'rolling' && diceMotion.local && !diceMotion.result) {
      if (next.dice && nextStamp !== prevStamp) receiveDiceResult(next.dice);
      return;
    }
    if (next.dice && nextStamp !== prevStamp) startDiceMotion({ local: false, result: next.dice });
    return;
  }
  if (next.dice && nextStamp !== prevStamp) startDiceMotion({ local: false, result: next.dice });
}
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', event => {
  if (!event.matches) return;
  if (diceMotion) stopDiceMotion(true);
  cancelResourceMotion();
});

/* ---------- 掷骰产出动效 ---------- */
function queueProductionMotion(previous, next) {
  if (!previous || previous.id !== next.id || !next.dice || !next.production) return;
  if (next.production.when !== next.dice.when || previous.dice?.when === next.dice.when) return;
  if (prefersReducedMotion() || !diceMotion) return;
  const hexIds = new Set(next.map.hexes.map(h => h.id));
  const grants = (Array.isArray(next.production.grants) ? next.production.grants : [])
    .filter(g => g && Number.isInteger(g.player) && next.players[g.player] && Number.isInteger(g.amount) && g.amount > 0
      && RES.includes(g.resource) && hexIds.has(g.hexId))
    .map(g => ({ player: g.player, hexId: g.hexId, resource: g.resource, amount: g.amount }));
  if (!grants.length) return;
  const hexOrder = new Map(next.map.hexes.map((h, i) => [h.id, i]));
  grants.sort((a, b) => (hexOrder.get(a.hexId) - hexOrder.get(b.hexId)) || a.player - b.player);
  window.katanBridge.beginProduction(grants);
  productionFx = {
    gameId: next.id, diceWhen: next.dice.when, grants,
    queue: [], active: 0, started: false, tokens: new Set(), layer: null, usesRail: false,
  };
}
function productionSideVisible() {
  const side = $('#side');
  if (!side) return false;
  const r = side.getBoundingClientRect();
  return r.width > 0 && r.left < innerWidth - 36 && r.right > 24;
}
function removeProductionRail(immediate = true) {
  clearTimeout(productionRailHideTimer);
  productionRailHideTimer = 0;
  const rail = productionRail;
  productionRail = null;
  if (!rail) return;
  if (immediate || prefersReducedMotion() || typeof rail.animate !== 'function') {
    rail.remove();
    return;
  }
  const anim = rail.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
  anim.finished.catch(() => {}).finally(() => rail.remove());
}
function cancelResourceMotion() {
  const fx = productionFx;
  productionFx = null;
  window.katanBridge.clearProduction();
  if (fx) {
    for (const node of fx.tokens || []) {
      try { node.getAnimations?.().forEach(animation => animation.cancel()); } catch {}
      node.remove();
    }
    fx.tokens?.clear();
    fx.layer?.remove();
  }
  removeProductionRail(true);
}
function buildProductionRail(fx) {
  const railPlayers = new Set();
  if (!productionSideVisible()) {
    for (const g of fx.grants) if (g.player !== S.viewer) railPlayers.add(g.player);
  }
  fx.usesRail = railPlayers.size > 0;
  if (!fx.usesRail) return;
  removeProductionRail(true);
  const rail = document.createElement('div');
  rail.id = 'productionRail';
  rail.className = 'production-rail';
  rail.setAttribute('aria-hidden', 'true');
  const hintRect = $('#hint')?.getBoundingClientRect?.();
  const top = hintRect && hintRect.height > 0 ? hintRect.bottom + 8 : (innerWidth < 900 ? 86 : 62);
  rail.style.top = `${Math.round(Math.max(64, top))}px`;
  rail.innerHTML = `<span class="production-rail-title">本轮产出</span>` + [...railPlayers].sort((a, b) => a - b).map(i => {
    const p = S.players[i];
    return `<span class="prod-chip" data-player-index="${i}" style="--seat-color:${playerColor(p.color)}"><i class="prod-seat">${i + 1}</i><span class="prod-chip-name">${esc(p.name)}</span><b data-prod-total>手 ${displayTotal(i)}</b></span>`;
  }).join('');
  document.body.appendChild(rail);
  productionRail = rail;
}
function announceProduction(fx) {
  const el = $('#productionAnnounce');
  if (!el) return;
  const byPlayer = new Map();
  for (const g of fx.grants) {
    if (!byPlayer.has(g.player)) byPlayer.set(g.player, new Map());
    const byRes = byPlayer.get(g.player);
    byRes.set(g.resource, (byRes.get(g.resource) || 0) + g.amount);
  }
  const parts = [...byPlayer.entries()].sort((a, b) => a[0] - b[0]).map(([i, byRes]) => {
    const p = S.players[i];
    return `${i + 1} 号 ${p.name} 获得 ${[...byRes.entries()].map(([r, n]) => `${CN[r]} ${n} 张`).join('、')}`;
  });
  el.textContent = `资源产出：${parts.join('；')}`;
}
function startProductionMotion() {
  const fx = productionFx;
  if (!fx || fx.started || prefersReducedMotion() || !S || fx.gameId !== S.id || fx.diceWhen !== S.dice?.when) return;
  fx.started = true;
  fx.queue = fx.grants.slice();
  fx.layer = document.createElement('div');
  fx.layer.className = 'resource-fx-layer';
  fx.layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(fx.layer);
  buildProductionRail(fx);
  announceProduction(fx);
  launchNextProductionTokens(fx);
}
function resolveProductionTarget(fx, grant) {
  if (grant.player === S.viewer) {
    const card = document.querySelector(`#handTray .hand-card.res-${grant.resource}`);
    if (card) {
      const icon = card.querySelector('.resource-icon') || card;
      return { rect: icon.getBoundingClientRect(), kind: 'hand' };
    }
  }
  if (!fx.usesRail) {
    const card = document.querySelector(`#playerCards .pcard[data-player-index="${grant.player}"]`);
    if (card) {
      const avatar = card.querySelector('.avatar') || card;
      const rect = avatar.getBoundingClientRect();
      if (rect.width && rect.height) return { rect, kind: 'player' };
    }
  }
  const chip = productionRail?.querySelector(`.prod-chip[data-player-index="${grant.player}"]`);
  if (chip) {
    const totalEl = chip.querySelector('[data-prod-total]') || chip;
    return { rect: totalEl.getBoundingClientRect(), kind: 'rail' };
  }
  const fallback = document.querySelector(`#playerCards .pcard[data-player-index="${grant.player}"] .avatar`)
    || $('#handTray') || $('#boardwrap');
  if (fallback) {
    const rect = fallback.getBoundingClientRect();
    if (rect.width && rect.height) return { rect, kind: 'fallback' };
  }
  return { rect: { left: innerWidth / 2 - 10, top: innerHeight / 2 - 10, width: 20, height: 20 }, kind: 'fallback' };
}
function pulseResourceTarget(el) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(1.22)', offset: .45 },
    { transform: 'scale(1)' }
  ], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function updateProductionArrivalDOM(grant) {
  if (!S) return;
  const i = grant.player, total = displayTotal(i);
  const pcard = document.querySelector(`#playerCards .pcard[data-player-index="${i}"]`);
  pulseResourceTarget(pcard?.querySelector('.avatar'));
  if (i === S.viewer) {
    pulseResourceTarget(document.querySelector(`#handTray .hand-card.res-${grant.resource} .hand-count`));
  }
  const chip = productionRail?.querySelector(`.prod-chip[data-player-index="${i}"]`);
  if (chip) {
    const totalEl = chip.querySelector('[data-prod-total]');
    if (totalEl) totalEl.textContent = `手 ${total}`;
    pulseResourceTarget(chip);
  }
}
function applyProductionArrival(fx, grant) {
  if (productionFx !== fx) return;
  window.katanBridge.arriveProduction(grant);
  updateProductionArrivalDOM(grant);
}
async function runProductionToken(fx, grant, delay = 0) {
  if (productionFx !== fx) return;
  const hex = S.map.hexes.find(h => h.id === grant.hexId);
  if (!hex) { applyProductionArrival(fx, grant); return; }
  const canvasRect = cv.getBoundingClientRect(), boardRect = $('#boardwrap').getBoundingClientRect();
  const [px, py] = W2S(hex.x, hex.y);
  const startX = Math.min(Math.max(canvasRect.left + px, boardRect.left + 18), boardRect.right - 18);
  const startY = Math.min(Math.max(canvasRect.top + py, boardRect.top + 18), boardRect.bottom - 18);
  const same = fx.grants.filter(g => g.hexId === grant.hexId);
  const fanStep = innerWidth <= 600 ? 58 : 64;
  const fan = same.length > 1 ? (same.indexOf(grant) - (same.length - 1) / 2) * fanStep : 0;
  const x0 = Math.min(Math.max(startX + fan, boardRect.left + 18), boardRect.right - 18);
  const target = resolveProductionTarget(fx, grant).rect;
  const dx = target.left + target.width / 2 - x0;
  const dy = target.top + target.height / 2 - startY;
  const arc = Math.min(96, Math.max(30, Math.hypot(dx, dy) * .16));
  const total = PRODUCTION_HOLD_MS + PRODUCTION_FLIGHT_MS, fly = PRODUCTION_HOLD_MS / total;
  const node = document.createElement('div');
  node.className = 'resource-token';
  node.dataset.player = String(grant.player);
  node.dataset.resource = grant.resource;
  node.dataset.amount = String(grant.amount);
  node.dataset.hex = grant.hexId;
  node.style.left = `${x0}px`; node.style.top = `${startY}px`;
  node.style.setProperty('--seat-color', playerColor(S.players[grant.player].color));
  node.innerHTML = `<img src="/assets/resources/${grant.resource}.webp" alt="" draggable="false"/><b>×${grant.amount}</b><i>${grant.player + 1}</i>`;
  fx.layer.appendChild(node);
  fx.tokens.add(node);
  if (typeof node.animate === 'function' && !prefersReducedMotion()) {
    const anim = node.animate([
      { offset: 0, transform: 'translate(-50%,-50%) translate(0px,0px) scale(.3)', opacity: 0 },
      { offset: .12, transform: 'translate(-50%,-50%) translate(0px,-4px) scale(1.08)', opacity: 1 },
      { offset: .28, transform: 'translate(-50%,-50%) translate(0px,0px) scale(1)', opacity: 1 },
      { offset: fly, transform: 'translate(-50%,-50%) translate(0px,0px) scale(1)', opacity: 1, easing: 'cubic-bezier(.25,.7,.3,1)' },
      { offset: fly + (1 - fly) * .42, transform: `translate(-50%,-50%) translate(${dx * .62}px, ${dy * .62 - arc}px) scale(.74)`, opacity: 1 },
      { offset: 1, transform: `translate(-50%,-50%) translate(${dx}px, ${dy}px) scale(.35)`, opacity: .15 }
    ], { duration: total, delay, easing: 'linear', fill: 'forwards' });
    await anim.finished.catch(() => {});
  } else {
    await new Promise(resolve => setTimeout(resolve, total + delay));
  }
  if (productionFx !== fx) return;
  node.remove(); fx.tokens.delete(node);
  applyProductionArrival(fx, grant);
}
function finishProductionMotion(fx) {
  if (productionFx !== fx) return;
  productionFx = null;
  window.katanBridge.clearProduction();
  fx.layer?.remove();
  fx.layer = null;
  fx.tokens.clear();
  if (productionRail) {
    clearTimeout(productionRailHideTimer);
    productionRailHideTimer = setTimeout(() => {
      productionRailHideTimer = 0;
      if (productionRail) removeProductionRail(false);
    }, 900);
  }
}
function launchNextProductionTokens(fx) {
  if (productionFx !== fx || !fx.started) return;
  let stagger = 0;
  while (fx.active < PRODUCTION_MAX_CONCURRENT && fx.queue.length) {
    const grant = fx.queue.shift();
    const delay = stagger++ * PRODUCTION_STAGGER_MS;
    fx.active += 1;
    runProductionToken(fx, grant, delay).finally(() => {
      if (productionFx !== fx) return;
      fx.active -= 1;
      if (fx.queue.length) launchNextProductionTokens(fx);
      else if (fx.active === 0) finishProductionMotion(fx);
    });
  }
  if (!fx.queue.length && fx.active === 0) finishProductionMotion(fx);
}

/* T8: the footer action bar is Vue-owned (ActionBar.vue) and reads the shared
   snapshot, the single availability table and the board selection instance. */
window.act = act; window.send = send;

/* T8: the build cost-card preview (delays, long-press, cancellation and the
   same-button 700ms click suppression) and the board hint text are Vue-owned
   (ActionBar/BuildPreview/GameHint). The classic Escape handler below stays as
   the board-level bubble fallback that clears a pending pick when no dialog or
   settlement consumed the key. */

// The classic page owns no modal keyboard handling any more (dialog Tab/Escape/
// focus belong to DialogHost, settlement's keys to settlement, the offer overlay
// to TradeOfferDialog). One keyboard behaviour stays with the classic board: with
// no dialog and no settlement on top, Escape cancels the pending board pick and
// build confirmation. This is a bubble listener, so it only runs when no higher
// layer cancelled the event (a dialog's Escape marks it defaultPrevented).
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (window.katanDialogs?.vueKind || window.katanDialogs?.state?.settlementOpen) return;
  if (window.katanBoard?.pending == null && window.katanBoard?.mode == null) return;
  window.katanBoard?.clear();
});

/* ---------- 弹窗（仅薄转发） ---------- */
// Every ordinary dialog (trade, development cards, resource choices, discard,
// steal, help) is a Vue template under #vueModalHost. The classic page only
// forwards its action-bar / hand / test-compatibility entries to the typed
// controller; it never writes #modal or #modalCard.
function focusOperationEntry() {
  for (const selector of ['#handTray .hand-dev', '#actionbar .abtn', '#actionbar button', '#helpBtn', '#statsBtn', '#board']) {
    const target = [...document.querySelectorAll(selector)].find(node =>
      node instanceof HTMLElement && node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden');
    if (target) { target.focus({ preventScroll: true }); return target; }
  }
  return null;
}
// Compatibility openers for classic inline handlers and the existing browser
// regression fixtures; each one only forwards to the typed controller.
window.openCards = () => { if (S?.cards && me()) window.katanDialogs.open('cards'); };
window.openYear = () => window.katanDialogs.open('year');
window.openMono = () => window.katanDialogs.open('mono');
window.openTrade = () => {
  if (window.explainUnavailable('trade')) return;
  window.katanDialogs.open('trade');
};
window.closeModal = reason => window.katanDialogs.close(reason || 'button');

// Forced discard/steal tasks are reconciled with every snapshot publication and
// explicit render by the typed controller; this thin entry remains for the
// existing callers (render() and the browser regression fixtures).
function renderModals() {
  window.katanBridge.notifySnapshot();
  window.katanDialogs.renderForced(S);
}

window.katanPresentation = {
  beforeSnapshot, afterSnapshot, resetGame: resetGamePresentation, showRoom: presentRoom,
  disconnected, error: presentError, toast,
  focusOperationEntry,
};
