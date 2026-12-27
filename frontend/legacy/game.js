/* KatanPro 前端 */
const $ = (s) => document.querySelector(s);
const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
const CN = { wood: '木材', brick: '砖块', sheep: '羊毛', wheat: '小麦', ore: '矿石', desert: '沙漠' };
const IC = { wood: '🌲', brick: '🧱', sheep: '🐑', wheat: '🌾', ore: '🪨', desert: '🏜️' };
const HEXC = { wood: '#33513e', brick: '#96523f', sheep: '#6b8a55', wheat: '#b3934a', ore: '#66707e', desert: '#a89068' };
const DEV = { knight: ['骑士', '🛡️'], vp: ['胜利点', '⭐'], road: ['筑路工', '🛤️'], year: ['丰收之年', '🌻'], mono: ['垄断之年', '🏦'] };
const DICEU = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const BANK_SIZE = 29;
const {
  playerColor, displayTotal, actionTimerDisplay, displayServerNow, gameDurationDisplay, turnActionReason,
} = window.katanBridge;
const botCatalogReady = window.katanLobby.catalogReady;
const EXP = { 2: 2.78, 3: 5.56, 4: 8.33, 5: 11.11, 6: 13.89, 7: 16.67, 8: 13.89, 9: 11.11, 10: 8.33, 11: 5.56, 12: 2.78 };

const ICON_PATHS = {
  road: '<path d="m5 20 4-16m6 0 4 16M12 5v3m0 3v3m0 3v3"/>',
  settlement: '<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/>',
  city: '<path d="M3 21V9h7v12M10 21V3h10v18M1 21h22M6 12v2m0 3v1M14 7h2m-2 4h2m-2 4h2"/>',
  cards: '<rect x="7" y="3" width="13" height="17" rx="2"/><path d="M7 6H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11M13.5 7l3 4-3 4-3-4Z"/>',
  trade: '<path d="M3 7h17l-4-4m5 14H4l4 4M20 7l-4 4M4 17l4-4"/>',
  end: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  knight: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6ZM12 7v9M8 11h8"/>',
  wheat: '<path d="M12 21V3M12 9c-5 0-7-3-6-6 4 0 6 3 6 6Zm0 5c5 0 7-3 6-6-4 0-6 3-6 6Zm0 5c-5 0-7-3-6-6 4 0 6 3 6 6Z"/>',
  mono: '<path d="m3 8 9-5 9 5H3Zm0 13h18M5 10v8m7-8v8m7-8v8"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>'
};
function icon(type) { return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[type] || ICON_PATHS.cards}</svg>`; }
function resourceIcon(r) { return `<img class="resource-icon" src="/assets/resources/${r}.webp" alt="${CN[r]}" draggable="false" onerror="this.onerror=null;this.src='/assets/${r}.svg'"/>`; }
// 底部建设选项的水彩成本卡：icon 用于按钮，card 用于悬停/长按预览。
const BUILD_ART = {
  road: { icon:'/assets/ui/build-road-icon.webp', card:'/assets/ui/build-road.webp', alt:'道路建造成本：木材 1、砖块 1' },
  settlement: { icon:'/assets/ui/build-settlement-icon.webp', card:'/assets/ui/build-settlement.webp', alt:'村庄建造成本：木材 1、砖块 1、羊毛 1、小麦 1' },
  city: { icon:'/assets/ui/build-city-icon.webp', card:'/assets/ui/build-city.webp', alt:'城市建造成本：小麦 2、矿石 3' },
  buyDev: { icon:'/assets/ui/build-dev-icon.webp', card:'/assets/ui/build-dev.webp', alt:'发展卡建造成本：羊毛 1、小麦 1、矿石 1' },
};
const buildIcon = mode => `<img class="build-icon" src="${BUILD_ART[mode]?.icon || ''}" alt="" width="22" height="22" draggable="false">`;
let actionPending = false, lastDiceStamp = null, pendingBuild = null;
let buildPreviewTimer = 0, buildPreviewFor = null, buildPress = null, buildLongPress = null;
const DICE_MIN_ROLL_MS = 700, DICE_REMOTE_ROLL_MS = 650, DICE_SETTLE_MS = 480,
  DICE_RESULT_HOLD_MS = 350, DICE_RETURN_MS = 320, DICE_WAIT_TIMEOUT_MS = 8000,
  DICE_FACE_INTERVAL_MS = 80;
const PRODUCTION_HOLD_MS = 460, PRODUCTION_FLIGHT_MS = 720, PRODUCTION_MAX_CONCURRENT = 4,
  PRODUCTION_STAGGER_MS = 120;
let diceMotion = null, productionFx = null, productionRail = null, productionRailHideTimer = 0;
const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let pickMode = null, hoverTarget = null;
const BOT_TOOL_LABELS = Object.freeze({ inspectBuilds:'建造位置', inspectResources:'资源缺口',
  evaluateTrade:'交易收益', inspectRobber:'强盗落点', inspectHistory:'近期局势' });
const BOT_PHASE_LABELS = Object.freeze({ thinking:'分析当前局面', continue:'继续决策', tool:'读取只读工具结果',
  repair:'校正不合法的建议', review:'复核关键动作', formatFallback:'切换兼容输出格式' });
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
function unavailable(reason = '') {
  return `aria-disabled="${!!reason}"${reason ? ` data-disabled-reason="${esc(reason)}" title="${esc(reason)}"` : ''}`;
}
function setUnavailable(button, reason = '') {
  button.disabled = false;
  button.setAttribute('aria-disabled', String(!!reason));
  button.dataset.disabledReason = reason;
  button.title = reason;
}
// Keep unavailable actions focusable and explain them on mouse, touch or keyboard activation.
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
function resourceShortage(cost) {
  const missing = RES.filter(r => (me()?.res?.[r] || 0) < (cost[r] || 0));
  return missing.length ? '资源不足：还缺 ' + missing.map(r => `${CN[r]} ${cost[r] - (me()?.res?.[r] || 0)} 张`).join('、') : '';
}
function actionReason(action) {
  const m = me();
  const reason = turnActionReason(action);
  if (reason || action === 'roll') return reason;
  if (action === 'endTurn' && S.offer) return '请先等待交易回复，或取消当前提案';
  const costs = {road:{wood:1,brick:1},settlement:{wood:1,brick:1,sheep:1,wheat:1},city:{wheat:2,ore:3},buyDev:{sheep:1,wheat:1,ore:1}};
  if (!costs[action]) return '';
  const limit = {road:[m.roads,15,'道路'],settlement:[m.settlements,5,'村庄'],city:[m.cities,4,'城市']}[action];
  if (limit && limit[0] >= limit[1]) return `${limit[2]}已达到 ${limit[1]} 个的上限`;
  if (action === 'buyDev' && !S.deckLeft) return '发展卡牌堆已空';
  const missing = action === 'road' && S.roadBuildLeft ? '' : resourceShortage(costs[action]);
  if (missing) return missing;
  if (action === 'buyDev') return '';
  if (S.legal?.[action]?.length) return '';
  return {road:'没有可连接的空路段；道路不能穿过对手的建筑',settlement:'没有合法交点：需要连接自己的道路，且与其他建筑至少隔一条边',city:'没有可升级的村庄'}[action];
}
function connectionStatus(text, offline = false) {
  $('#connectionStatus').textContent = text;
  $('#connectionStatus').classList.toggle('offline', offline);
}
// Presentation hooks run on either side of the canonical snapshot update.
function beforeSnapshot(previous, next) {
  const keepProduction = !!(productionFx && previous && previous.id === next.id && previous.viewer === next.viewer
    && productionFx.gameId === next.id && productionFx.diceWhen === next.dice?.when && next.winner == null);
  if (!keepProduction) cancelResourceMotion();
  actionPending = false;
  const dialogs = window.katanDialogs;
  dialogs?.sync(previous, next);
  if (previous && (previous.id !== next.id || previous.current !== next.current || next.eventPending)) {
    pendingBuild = null;
    // Dismissing an ordinary dialog on turn/event/game changes is reconciled
    // by the controller above; the classic side only clears pending board picks.
  }
  syncRobberMotion(previous, next);
}
function afterSnapshot(previous, next) {
  showGame();
  syncDiceMotion(previous, next);
  queueProductionMotion(previous, next);
  if (next.roadBuildLeft && next.viewer === next.current) pickMode = 'road';
  render();
}
function resetGamePresentation() {
  resetDicePresentation();
  cancelResourceMotion();
  window.katanDialogs?.reset();
  window.katanSettlement.reset();
}
function presentRoom(r) {
  $('#endGameBtn').hidden = !(r.started && r.isHost && r.mode === 'ai-only');
  if (!r.started) {
    $('#lobby').hidden = false;
    $('#game').hidden = true;
  }
}
function presentError(message) {
  actionPending = false;
  window.katanSettlement.restartFailed();
  stopDiceMotion(true);
  cancelResourceMotion();
  toast(message);
}
function disconnected() {
  window.katanDialogs.suspendForced();
  if (S) renderBotProgress();
  stopDiceMotion(true);
  cancelResourceMotion();
  actionPending = false;
  window.katanSettlement.restartFailed();
}
$('#endGameBtn').onclick = () => {
  if (confirm('结束当前 AI 对局并返回准备房间？')) send({ type: 'endGame' });
};
$('#shareBtn').onclick = () => copyLink();
function copyLink() {
  const url = location.origin + '/?room=' + roomCode + (watchRoom ? '&watch=1' : '');
  if (!navigator.clipboard?.writeText) { prompt('复制链接发给朋友：', url); return; }
  navigator.clipboard.writeText(url).then(() => toast('邀请链接已复制', true), () => prompt('复制链接发给朋友：', url));
}

function send(obj) { return window.katanBridge.send(obj); }
function act(a) {
  if (actionPending) return false;
  const localRoll = a?.type === 'roll' && !actionReason('roll') && !prefersReducedMotion();
  actionPending = send({ type: 'action', action: a });
  if (actionPending && localRoll) startDiceMotion({ local: true, rollMs: DICE_MIN_ROLL_MS });
  return actionPending;
}

/* ---------- 对局 ---------- */
function showGame() {
  $('#lobby').hidden = true;
  $('#game').hidden = false;
  $('#hRoom').textContent = roomCode;
}
function me() { return S && S.viewer >= 0 ? S.players[S.viewer] : null; }

function renderDuration(now = displayServerNow()) {
  const duration = gameDurationDisplay(S, now);
  if (duration === null) return;
  const el = $('#gameDuration');
  if (el.textContent !== duration) el.textContent = duration;
}
// The shared display clock ticks the Vue ActionTimer instances. No classic
// timer node (dialog, offer or header) is written from here.
function renderTurnTimer() {
  // Compatibility alias for the existing timer regression fixtures: the legacy
  // card timer writer is gone, the Vue ActionTimers read the shared clock themselves.
  renderHeaderTimer();
}
// The header plaque (#turnTimer/#tradeTimer/#offerDialogTimer) is Vue
// (ActionTimer); only the classic duration label is rendered by the clock tick.
function renderHeaderTimer() { renderDuration(displayServerNow()); }
function renderClock() { renderHeaderTimer(); }
function render() {
  renderDuration();
  renderModals();
  const spectating = !me();
  if ($('#game').classList.contains('spectating') !== spectating) needResizeFit = true;
  $('#game').classList.toggle('spectating', spectating);
  if (S.phase !== 'play' || S.viewer !== S.current || (!S.rolled && !S.roadBuildLeft)) pickMode = null;
  else if (pickMode && !S.legal?.[pickMode === 'road' ? 'road' : pickMode]?.length) pickMode = null;
  renderHeader(); renderSidebar(); renderActionBar(); window.katanSettlement.sync(); drawBoard(); renderHint(); renderBuildConfirm();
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

function renderHeader() {
  const stamp = S.dice?.when ?? null;
  if (!diceMotion && (stamp !== lastDiceStamp || !$('#diceView').innerHTML)) {
    renderDiceStatic(S.dice ?? null);
    lastDiceStamp = stamp;
  }
  const cur = S.players[activePlayer()];
  const ph = S.phase === 'setup' ? '摆放' : S.phase === 'over' ? '已结束' : `回合 ${S.turn}`;
  // The banner is rewritten as a whole; #turnTimer is a Vue ActionTimer sibling
  // owned by the host, mounted on first use and kept outside this classic HTML.
  const { turnTimerHost } = window.__katanTurnTimer;
  $('#turnBanner').innerHTML = `<span class="turn-pill">${ph}</span><span><b style="color:${playerColor(cur.color)}">${esc(cur.name)}${cur.kind === 'bot' ? ` · ${S.players.indexOf(cur) + 1} 号` : ''}</b>${S.phase === 'over' ? '' : ' 的回合'}</span>`;
  const host = turnTimerHost(document.querySelector('#turnBanner'));
  $('#turnBanner').appendChild(host);
  $('#gameGoal').textContent = `${S.players.length} 位玩家 · 目标 ${S.settings.targetVP} 分`;
  $('#boardSubtitle').textContent = `${S.map.hexes.length} 块地形 · ${S.map.ports.length} 座港口`;
}
function renderSidebar() {
  $('#badgeBar').innerHTML = `<div class="achievement">${icon('road')} 最长道路 · +2<b>${esc(S.longest.name || '等待 5 段连路')}${S.longest.len ? ' · ' + S.longest.len + ' 段' : ''}</b></div><div class="achievement">${icon('knight')} 最大骑士团 · +2<b>${esc(S.army.name || '等待 3 张骑士')}</b></div>`;
  $('#bankBar').innerHTML = `<strong>银行储备 <span> / 每种共 ${BANK_SIZE} 张</span></strong>${RES.map(r => `<span title="${CN[r]}剩余 ${S.bank?.[r] ?? BANK_SIZE} 张">${resourceIcon(r)}${S.bank?.[r] ?? BANK_SIZE}</span>`).join('')}`;
  $('#deckLeft').textContent = `发展卡余 ${S.deckLeft}`;
  renderBotProgress();
  const log = $('#log'), nearTop = log.scrollTop < 45;
  const oldHeight = log.scrollHeight, oldTop = log.scrollTop;
  log.innerHTML = S.log.slice().reverse().map(l => {
    const thought = l.kind === 'bot-thought';
    const fallback = l.kind === 'bot-fallback';
    const tools = thought && Array.isArray(l.detail?.tools)
      ? l.detail.tools.filter(tool => Object.hasOwn(BOT_TOOL_LABELS, tool)).slice(0, 2) : [];
    return `<div class="logline ${thought ? 'bot-thought' : ''} ${fallback ? 'bot-fallback' : ''}">${thought ? '<span class="thought-tag">AI 决策摘要</span>' : fallback ? '<span class="thought-tag fallback-tag">规则接手</span>' : ''}<b style="color:${playerColor(l.color || '#7e8f69')}">${esc(l.name)}${l.seat ? ` · ${l.seat} 号` : ''}</b> ${esc(l.text)}${tools.length ? `<div class="thought-tools">${tools.map(tool => `<span>查验 ${BOT_TOOL_LABELS[tool]}</span>`).join('')}</div>` : ''}</div>`;
  }).join('');
  log.scrollTop = nearTop ? 0 : oldTop + log.scrollHeight - oldHeight;
  renderStats();
}
function renderBotProgress() {
  const box = $('#botProgress');
  if (!S || !botProgress || !S.players[botProgress.actor]) { box.hidden = true; box.innerHTML = ''; return; }
  const player = S.players[botProgress.actor];
  const phase = BOT_PHASE_LABELS[botProgress.phase] || BOT_PHASE_LABELS.thinking;
  box.hidden = false;
  box.innerHTML = `<div class="bot-progress-head"><span class="bot-progress-dot"></span><b style="color:${playerColor(player.color)}">${esc(player.name)} · ${botProgress.actor + 1} 号</b><span>${phase}…</span></div>${botProgress.tools.length ? `<div class="thought-tools">${botProgress.tools.map(tool => `<span>已查 ${BOT_TOOL_LABELS[tool]}</span>`).join('')}</div>` : '<small>正在整理公开局势和自己的短期目标</small>'}`;
}
$('#mobileInfoBtn').onclick = () => {
  const open = $('#game').classList.toggle('info-open');
  $('#mobileInfoBtn').setAttribute('aria-expanded', String(open));
  $('#mobileInfoBtn').textContent = open ? '收起信息 ×' : '玩家与动态 ↑';
};
function renderStats() {
  const box = $('#diceStats');
  if (box.hidden) return;
  const rolls = Object.values(S.tally || {}).reduce((a, b) => a + b, 0);
  let rows = `<div style="font-size:12px;color:var(--muted);margin-bottom:6px">骰子统计（共 ${rolls} 次 · 白线 = 理论概率）</div>`;
  for (let n = 2; n <= 12; n++) {
    const c = S.tally?.[n] || 0;
    const pct = rolls ? c / rolls * 100 : 0;
    rows += `<div class="srow"><span>${n}${[6, 8].includes(n) ? '🔥' : ''}</span>
      <span class="sbar"><span class="sfill" style="width:${Math.min(100, pct * 5)}%"></span><span class="smark" style="left:${EXP[n] * 5}%"></span></span>
      <span>${pct.toFixed(1)}%</span></div>`;
  }
  box.innerHTML = rows;
}
$('#statsBtn').onclick = () => { $('#diceStats').hidden = !$('#diceStats').hidden; if (!$('#diceStats').hidden && matchMedia('(max-width:900px)').matches && !$('#game').classList.contains('info-open')) $('#mobileInfoBtn').click(); renderStats(); };
$('#helpBtn').onclick = () => window.katanDialogs.open('help');

function renderActionBar() {
  hideBuildPreview();
  const bar = $('#actionbar'), m = me();
  if (S.phase === 'over') {
    const winner = S.players[S.winner];
    const host = !!currentRoom?.isHost;
    bar.innerHTML = `<span class="waitmsg">本局冠军 <b style="color:${esc(playerColor(winner.color))}">${esc(winner.name)}</b> · ${winner.vp} 分</span>
      ${window.katanSettlement.hasFinalResult() ? '<button class="btn" id="resultOpenBtn" type="button" onclick="openResultScreen()">查看本局结算</button>' : ''}
      ${host ? '<button class="btn primary" type="button" onclick="send({type:\'restart\'})">再来一局 →</button>' : '<span class="waitmsg">等待房主开始下一局</span>'}`;
    return;
  }
  if (S.phase === 'setup') {
    bar.innerHTML = `<span class="waitmsg">${activePlayer() === S.viewer ? (S.legal.kind === 'settlement' ? '选择高亮交点，安放你的村庄' : '选择相连的高亮道路，开启你的路网') : `等待 ${esc(S.players[activePlayer()].name)} 完成摆放`}<div class="wait-secondary">先放村庄，再放道路 · 正序与倒序各一轮</div></span>`;
    return;
  }
  if (!m) {
    bar.innerHTML = `<span class="waitmsg">正在观战 · ${currentRoom?.mode === 'ai-only' ? 'AI 会自动掷骰、交易与建造' : '等待各位开拓者行动'}<div class="wait-secondary">可查看玩家、骰子统计与岛上动态</div></span>`;
    return;
  }
  const myTurn = !!m && S.viewer === S.current && !S.eventPending;
  const free = S.roadBuildLeft || 0;
  const build = (mode,label,cost) => `<button class="btn abtn build-btn ${pickMode===mode?'active':''}" data-build="${mode}" ${unavailable(actionReason(mode))} onclick="togglePick('${mode}')" aria-pressed="${pickMode===mode}"><span class="action-name">${buildIcon(mode)}${label}</span><span class="cost">${cost}</span></button>`;
  bar.innerHTML = `<span class="phase-step">${myTurn ? '轮到你了' : '等待对手'}<br>${S.rolled ? '交易与建设' : '掷骰与产出'}</span>
    <button class="btn primary abtn rollbtn" ${unavailable(actionReason('roll'))} onclick="act({type:'roll'})"><span class="action-name">${icon('dice')}${S.rolled ? '已掷骰' : '掷骰子'}</span><span class="cost">${S.rolled && S.dice ? S.dice.a + ' + ' + S.dice.b : '开始你的回合'}</span></button>
    ${build('road','道路',free ? '剩余 ' + free + ' 段免费' : '木 1 · 砖 1')}
    ${build('settlement','村庄','木 · 砖 · 羊 · 麦')}
    ${build('city','城市','麦 2 · 矿 3')}
    <button class="btn abtn build-btn" data-build="buyDev" ${unavailable(actionReason('buyDev'))} onclick="act({type:'buyDev'})"><span class="action-name">${buildIcon('buyDev')}发展卡</span><span class="cost">羊 1 · 麦 1 · 矿 1</span></button>
    <button class="btn abtn" ${unavailable(actionReason('trade'))} onclick="openTrade()"><span class="action-name">${icon('trade')}交易</span><span class="cost">玩家 / 银行</span></button>
    <button class="btn abtn end-btn" ${unavailable(actionReason('endTurn'))} onclick="act({type:'endTurn'})"><span class="action-name">结束回合 ${icon('end')}</span><span class="cost">交给下一位</span></button>`;
}
window.togglePick = (mode) => { pendingBuild = null; pickMode = pickMode === mode ? null : mode; render(); };
window.act = act; window.send = send;

/* ---------- 建设成本卡预览 ---------- */
function buildPreviewEl() { return $('#buildCardPreview'); }
function placeBuildPreview(btn) {
  const preview = buildPreviewEl();
  if (!preview || buildPreviewFor !== btn) return;
  const r = btn.getBoundingClientRect(), w = preview.offsetWidth, h = preview.offsetHeight;
  const margin = 10;
  const left = Math.max(margin, Math.min(innerWidth - w - margin, r.left + r.width / 2 - w / 2));
  const bar = btn.closest('#actionbar');
  const anchorTop = bar ? Math.min(r.top, bar.getBoundingClientRect().top) : r.top;
  let top = anchorTop - h - 12;
  if (top < margin) top = Math.min(innerHeight - h - margin, r.bottom + 12);
  preview.style.left = `${Math.round(left)}px`;
  preview.style.top = `${Math.round(Math.max(margin, top))}px`;
}
function showBuildPreview(btn) {
  if (buildPreviewTimer) { clearTimeout(buildPreviewTimer); buildPreviewTimer = 0; }
  const preview = buildPreviewEl(), art = btn && BUILD_ART[btn.dataset.build];
  if (!preview || !art) return;
  const img = preview.querySelector('img');
  if (img.getAttribute('src') !== art.card) {
    img.src = art.card;
    img.alt = art.alt;
  }
  const cost = btn.querySelector('.cost')?.textContent?.trim() || '';
  const hint = btn.dataset.build === 'buyDev' ? '点击购买一张发展卡' : '点击后选择建造位置';
  preview.querySelector('.build-card-note').textContent = cost ? `${cost} · ${hint}` : hint;
  preview.classList.add('is-visible');
  buildPreviewFor = btn;
  placeBuildPreview(btn);
  requestAnimationFrame(() => placeBuildPreview(btn));
  img.onload = () => placeBuildPreview(btn);
}
function hideBuildPreview() {
  if (buildPreviewTimer) { clearTimeout(buildPreviewTimer); buildPreviewTimer = 0; }
  buildPreviewFor = null;
  buildPreviewEl()?.classList.remove('is-visible');
}
function queueBuildPreview(btn) {
  if (buildPreviewFor === btn) return;
  if (buildPreviewTimer) clearTimeout(buildPreviewTimer);
  buildPreviewTimer = setTimeout(() => {
    buildPreviewTimer = 0;
    if (btn.isConnected) showBuildPreview(btn);
  }, 140);
}
(() => {
  const bar = $('#actionbar');
  if (!bar) return;
  for (const art of Object.values(BUILD_ART)) { const img = new Image(); img.src = art.card; }
  bar.addEventListener('pointerover', e => {
    // A mouse pointer event is already an explicit hover intent. Do not also
    // depend on the primary-pointer media query: hybrid/touch-first devices
    // (and emulation that has switched back to desktop) can report hover:none
    // even while a real mouse is attached.
    if (e.pointerType !== 'mouse') return;
    const btn = e.target.closest?.('.build-btn');
    if (!btn || btn.contains(e.relatedTarget)) return;
    queueBuildPreview(btn);
  });
  bar.addEventListener('pointerout', e => {
    const btn = e.target.closest?.('.build-btn');
    if (!btn || btn.contains(e.relatedTarget)) return;
    if (buildPreviewTimer) { clearTimeout(buildPreviewTimer); buildPreviewTimer = 0; }
    if (buildPreviewFor === btn) hideBuildPreview();
  });
  bar.addEventListener('focusin', e => {
    const btn = e.target.closest?.('.build-btn');
    if (btn && btn.matches(':focus-visible')) queueBuildPreview(btn);
  });
  bar.addEventListener('focusout', e => {
    const btn = e.target.closest?.('.build-btn');
    if (btn && buildPreviewFor === btn) hideBuildPreview();
  });
  document.addEventListener('pointerdown', e => {
    const btn = e.target.closest?.('.build-btn');
    if (buildPreviewFor && e.pointerType !== 'mouse') hideBuildPreview();
    if (!btn || e.pointerType === 'mouse') return;
    if (buildPress) { clearTimeout(buildPress.timer); buildPress = null; }
    const press = { btn, x: e.clientX, y: e.clientY, timer: 0, fired: false };
    press.timer = setTimeout(() => {
      if (buildPress !== press || !btn.isConnected) return;
      press.fired = true;
      showBuildPreview(btn);
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch {} }
    }, 480);
    buildPress = press;
  }, { passive: true });
  document.addEventListener('pointermove', e => {
    if (buildPress && Math.hypot(e.clientX - buildPress.x, e.clientY - buildPress.y) > 10) {
      clearTimeout(buildPress.timer); buildPress = null;
    }
  }, { passive: true });
  document.addEventListener('pointerup', () => {
    if (!buildPress) return;
    clearTimeout(buildPress.timer);
    const press = buildPress; buildPress = null;
    if (!press.fired) return;
    buildLongPress = press;
    setTimeout(() => { if (buildLongPress === press) buildLongPress = null; }, 700);
  }, { passive: true });
  document.addEventListener('pointercancel', () => {
    if (buildPress) { clearTimeout(buildPress.timer); buildPress = null; }
  }, { passive: true });
  document.addEventListener('click', e => {
    if (!buildLongPress) return;
    const press = buildLongPress; buildLongPress = null;
    if (e.target.closest?.('.build-btn') === press.btn) {
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('.build-btn')) e.preventDefault(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideBuildPreview(); });
  window.addEventListener('resize', hideBuildPreview);
})();

function renderHint() {
  const h = $('#hint');
  if (S.phase === 'setup') h.textContent = activePlayer() === S.viewer ? (S.legal.kind === 'settlement' ? '选择一个交点 · 村庄之间至少隔一条边' : '选择与新村庄相连的一条路') : `等待 ${S.players[activePlayer()].name} 摆放`;
  else if (me()?.needDiscard) h.textContent = '请点选要弃掉的资源卡';
  else if (S.discardCount) {
    const waiting=S.players.filter(p=>p.needDiscard);
    h.textContent=waiting.length<=2 ? `等待 ${waiting.map(p=>p.name).join('、')} 弃牌` : `等待 ${waiting.length} 位玩家弃牌`;
  }
  else if (S.robberPending) h.textContent = S.viewer === S.current ? '选择另一块地形，移动强盗' : '等待对手移动强盗';
  else if (S.stealPending) h.textContent = '等待选择抢牌目标';
  else if (S.roadBuildLeft) h.textContent = S.viewer === S.current ? `筑路工 · 还可免费修建 ${S.roadBuildLeft} 段道路` : '对手正在修建免费道路';
  else if (pickMode) h.textContent = `${{road:'选择高亮路段',settlement:'选择高亮交点',city:'选择你的村庄'}[pickMode]} · 再按一次操作按钮可取消`;
  else if (S.phase === 'over') h.textContent = '本局已结束';
  else if (S.viewer === S.current) h.textContent = S.rolled ? '选择下方操作，或直接点击棋盘高亮处' : '掷骰开始回合，也可以先打出发展卡';
  else h.textContent = `等待 ${S.players[S.current].name} 行动`;
  if(S.phase==='setup' && activePlayer()===S.viewer && S.map.hexes.length>37 && innerWidth<=620) h.textContent+=' · 可双指放大';
}
// The classic page owns no modal keyboard handling any more (dialog Tab/Escape/
// focus belong to DialogHost, settlement's keys to settlement, the offer overlay
// to TradeOfferDialog). One keyboard behaviour stays with the classic board: with
// no dialog and no settlement on top, Escape cancels the pending board pick and
// build confirmation. This is a bubble listener, so it only runs when no higher
// layer cancelled the event (a dialog's Escape marks it defaultPrevented).
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (window.katanDialogs?.vueKind || window.katanDialogs?.state?.settlementOpen) return;
  if (pendingBuild === null && pickMode === null) return;
  pendingBuild = null;
  pickMode = null;
  if (S) render();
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
  if (!me()?.res) return toast('观战时不能发起交易');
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
  renderBotProgress, connectionStatus, disconnected, error: presentError, toast, copyLink,
  focusOperationEntry,
};
