# KaTan-Max 第四阶段 T0 回归基线

> 版本：2026-12-27（Asia/Shanghai）
> 工作树：`/data01/shenxf/KaTan-Max-dev`，分支 `refactor/phase4`
> 源码起点：`332fa27290791a5ab977e3a56dad30592fe6f10b`（与稳定目录 `refactor/vue-lightweight` 相同）
> 计划提交：`94c28c8`（仅新增 `docs/superpowers/plans/2026-12-27-phase4-worktree.md`）
> T0 测试提交：`86253040e2f014c2fc0ea04c240446eee7139c9e`（`test: add phase 4 baseline fixtures and duration probe`）
> 稳定目录未被开发操作修改；稳定入口 `dist/client/index.html` 的 SHA-256 仍为
> `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`。

## 1. 环境

| 项目 | 值 |
|---|---|
| 主机/平台 | Linux x64（`/data01/shenxf` 开发主机） |
| Node.js | v24.15.0 |
| npm | 11.12.1 |
| 浏览器 | Google Chrome 156.0.8078.79（headless，CDP） |
| 锁文件 SHA-256 | `0eb5b728f5c608bc88f598d1bb220459252b9c80efb5eff3573b7efe5e1b77b0` |
| 浏览器环境变量 | `HOST=127.0.0.1 UI_CHROME_STARTUP_TIMEOUT_MS=45000` |
| 依赖告警 | `npm ci` 报告 1 条 high：`ws` 8.0.0–8.22.2 的自动 pong 内存耗尽 DoS（`npm audit` 建议可升级）。按方案本阶段不自动升级依赖、不修改锁文件，单独记录。 |

## 2. 原始基线 `baseline-original`

- 源码：`332fa27`（工作区干净，仅 `.gitignore` 排除的依赖/构建目录）。
- 测试：原有 196 项 Node 测试与 4 个浏览器回归脚本（主界面+结算、计时、交互）。
- 证据：`artifacts/verification/phase4/baseline-original/20261227T135831Z-b4kUCT/`
- 结果：全部退出码 0，100 张浏览器截图归档。

| 步骤 | 开始 (UTC) | 结束 (UTC) | 退出码 | 关键结果 |
|---|---|---|---|---|
| typecheck | 13:58:31 | 13:58:34 | 0 | `vue-tsc --noEmit` 通过 |
| test | 13:58:34 | 13:59:07 | 0 | 196 tests / 196 pass / 0 fail / 0 skipped |
| test:ui | 13:59:07 | 14:01:17 | 0 | ui-smoke + settlement-ui 通过，无浏览器异常 |
| test:timer-ui | 14:01:18 | 14:02:03 | 0 | 行动计时/页头计时回归通过 |
| test:interaction-ui | 14:02:03 | 14:02:55 | 0 | 12 组交互场景通过，无浏览器异常 |

产物：`logs/<step>.log`、`checks.tsv`、`environment.txt`、`source.sha256`、`screenshots/<step>/...`。

## 3. 专项基线 `baseline-extended`

- 测试提交：`8625304`（仅新增/修改测试与夹具；产品文件与 `332fa27` 仍无差异）。
- 新增：`test/fixtures/phase4/`（4 个由真实引擎序列化、冻结时间的公开快照 + 生成器 + 说明）、`test/phase4-fixtures.test.js`（10 项）、`test/action-timer-ui.mjs` 的 H02 静止时长探针（环境变量门控）。
- 证据：`artifacts/verification/phase4/baseline-extended/20261227T141328Z-0REg7H/`
- 结果：常规矩阵全部通过；H02 探针按预期失败。

| 步骤 | 开始 (UTC) | 结束 (UTC) | 退出码 | 关键结果 |
|---|---|---|---|---|
| typecheck | 14:13:28 | 14:13:31 | 0 | 通过 |
| test | 14:13:31 | 14:14:03 | 0 | 206 tests / 206 pass / 0 fail / 0 skipped |
| test:ui | 14:14:03 | 14:16:14 | 0 | 通过 |
| test:timer-ui | 14:16:14 | 14:17:00 | 0 | 常规回归通过（探针未启用） |
| test:interaction-ui | 14:17:00 | 14:17:52 | 0 | 通过 |
| **timer-ui-probe** | 14:17:56 | 14:18:22 | **1** | `PHASE4_PROBE_DURATION=1 npm run test:timer-ui`，仅总时长增长断言失败 |

### 3.1 H02 已知缺陷复现记录

- 预期：前台可见、快照未变化、约 3.25 秒无手动重绘后，行动倒计时与总时长都应增长约 3 秒（容差 1.25 秒，见方案 5.2）。
- 实测（`logs/timer-ui-probe.log`）：
  - `same: true`，`visible: true`，`elapsed: 3.2503s`（采样有效）；
  - 行动倒计时从 `00:30` 到 `00:27`（`counted: 3`，与耗时匹配）；
  - 总时长保持 `00:00:00`（`advanced: 0`）。
- 失败位置：`test/action-timer-ui.mjs:154` 的 `assert.ok(advanced >= 2 && Math.abs(advanced - elapsed) <= 1.25)`。失败原因与已知缺陷完全一致，不是测试脚本/浏览器启动/快照变化问题。
- 结论：`H02 = KNOWN_FAILURE`。T1 将总时长改为共享时钟驱动的 Vue 组件，并删除 `PHASE4_PROBE_DURATION` 门控、保留该成长断言，使其成为常规必过项。
- 复现命令（在干净开发树）：
  ```bash
  cd /data01/shenxf/KaTan-Max-dev
  PHASE4_PROBE_DURATION=1 npm run test:timer-ui
  # 预期退出码 1，仅上述总时长成长断言失败
  ```
- 常规回归复现：
  ```bash
  cd /data01/shenxf/KaTan-Max-dev
  npm run typecheck
  npm test
  npm run test:ui
  npm run test:timer-ui
  npm run test:interaction-ui
  ```

## 4. 场景覆盖矩阵（T0 时点）

说明：方案要求的结论标记为 `PASS / KNOWN_FAILURE / UNVERIFIED / REGRESSION`。T0 静态核对显示原测试存在“部分覆盖”但尚未逐子项闭环的场景，因此整体结论不放宽为 `PASS`：
**H02 = KNOWN_FAILURE；其余 19 项 = UNVERIFIED（其中 15 项已有部分断言、4 项暂无渲染层断言）**。
缺口在对应任务中先补测试再迁移，最终验收以实际运行结果为准。

## Table 1 — Scenario coverage (plan §5.2)

| ID | Status | Concrete evidence (file · test/scenario · lines) | Gap / note |
|---|---|---|---|
| H01 | PARTIAL | `test/ui-smoke.mjs` — real room create/start/backend (`#createBtn` L66, `#startBtn` L118, setup→play L130–140); setup actor pinned first (`activePlayer()` L127); 8-seat roster + bot difficulty (`#botDifficulty` L94–96, `#roomPlayers .seat-difficulty` L84); layout fixtures for 5 map sizes (hex/port counts L484–487). `test/action-timer-ui.mjs` creates a 2-player room + rule bot and starts (L104–120). | No assertion for **room number slot `#hRoom`**, **player color text in the turn banner**, or **target-score text `#gameGoal`** (「N 位玩家 · 目标 X 分」); end-of-game covered only for a synthetic `over` snapshot in settlement fixtures, not an actual finished room. |
| H02 | PARTIAL | `test/frontend-interactions.test.js` clock tests L418–522: absolute deadlines survive reconnect (L423–429), total duration from receive anchor (L430–431), endedAt freeze `00:01:05` (L431), shared clock ticks and visibility resume (L496–506); `test/frontend-session.test.js` reconnect keeps deadline / counts down; `test/action-timer-ui.mjs` refresh keeps deadline (L220–223), same-page socket reconnect keeps deadline (L265–270), `S.serverNow` in-place mutation does not shift displayed duration/timer (L235–255), hides no-clock via smoke L158–172. `test/ui-smoke.mjs` L625 (`startedAt=1000, endedAt=66000` → `00:01:05` only after explicit `renderDuration()`). `test/action-timer-network.test.js` L102–108 server-side reconnect keeps deadline. | **Known defect not asserted**: the plan's static foreground sample (duration and countdown must each advance ~3.25 s with no manual redraw) is **not present** in `test/action-timer-ui.mjs` — only L213–215 checks countdown via `pause(1300)`; duration is read only after explicit `render()`/`renderDuration()` calls. T0.4 requires a separate failing case. Also no real browser sleep on **不限时隐藏/结束后冻结算率** except the smoke fixture's timer-hide at a fixed instant. |
| H03 | PARTIAL | `test/interaction-ui.mjs` L1263: `#turnTimer` stays the same single node across repeated `renderHeader()` rewrites; L1612 `keyListeners()` no extra document keydown listeners after repeated open/switch/close; L1312/1361/1376 focus returns to original opener (`activeInfo().id === 'statsBtn'`/`'helpBtn'`) across multiple close paths; header fit vs controls at 1024/768/640 in `test/action-timer-ui.mjs` L130–149 (inside header, no overlap with `.hright`). | No assertion that **same-game updates** keep `#turnTimer` stable (only header rewrites); no assertion for **repeated help/statistics open with no duplicate `#turnTimer`** aside from static single-node checks; no Chrome UI check for `#statsBtn` toggling statistics data in a **same-game update** beyond smoke L613. |
| H04 | PARTIAL | `test/phase4-fixtures.test.js` bank boundaries `0` and `29` and 145-card conservation (L128–134); `test/ui-smoke.mjs` `.resource-icon` imgs in player/bank/trade when images load (`length >= 10` L126; every `naturalWidth===256` L125); `test/settlement-ui.mjs` L337 resource image `onerror` fallback of the Vue hand (`/assets/wood.svg` only — `handTray`, not `#bankBar`). | **No DOM assertion of `#bankBar`** values (0/29, "每种共 29 张", title "剩余 N 张"), no assertion of `#badgeBar` longest-road/largest-army/length text, no `deckLeft === 0` ("发展卡余 0") assertion, no bank `onerror` fallback to `/assets/<res>.svg` assertion (`game.js` L29, L653). |
| H05 | UNVERIFIED | `test/phase4-fixtures.test.js` only asserts the fixture's `tally` is `{6:1,7:2,8:1}` at the **data layer** (L127, L180), not the rendered statistics panel. `test/ui-smoke.mjs` L613 calls `renderStats()` on the crowded fixture but has **no assertion** on `#diceStats` content. | No assertion for empty tally ("总数 0 时没有无效数字"), no assertion of **25.0% / 50.0% / 25.0%** rows or total 4, no assertion that the theoretical line (`smark` left = `EXP[n] * 5%`) is independent of tally. |
| H06 | PARTIAL | `test/ui-smoke.mjs` L619 `.bot-thought` style in log, L624 `#log` first child is newest, L618 last log visible; `test/phase4-fixtures.test.js` L146–161 log ordering non-decreasing, at least two entries share one millisecond (duplicate-ms fixture), special characters preserved. | No assertion for **insert-record while scrolled up keeping the anchor** (`scrollHeight` delta logic L656–665), no 80-entry rolling window, no "no duplicate-key warning / no dropped rows" assertion on render, and the duplicate-ms fixture is only data-level (not rendered in `#log`). |
| H07 | PARTIAL | `test/frontend-session.test.js` L294–306 `updateBotProgress`: different game and completed earlier run (`phase:'done'` only clears when `runId` matches) cannot replace active run, tool list `['inspectBuilds']`, cleared on `setSnapshot(null)`. `test/ui-smoke.mjs` L620–629 live `bot-progress` via `ws.onmessage`: tool label visible, seat name `… · 2 号`, `done` hides progress. | No DOM assertion for **old run done message leaving the new run's progress intact** (only store-level), no **disconnect** (`clearBotProgress()`) + **new game** + **rule takeover** DOM path in a browser, no assertion that progress/log never discloses private fields. |
| H08 | PARTIAL | `test/frontend-session.test.js` L54–69 watcher/player URL (`?room=&watch=1`→`spectate=1`); L180–199 role switch token moves; `test/ui-smoke.mjs` L659–678 AI-only room host stays `viewer:-1`, bot `res === null`, reload keeps host, `#handTray` display none; L684–690 watching does not replace player token and spectator `openCards()` cannot open; L693–697 normal room link resumes player seat. `test/settlement-ui.mjs` L311–324 spectator result "观战席·观战中" and no private hand nodes. `test/phase4-fixtures.test.js` L163–182 spectator has `res/dev/ports/cards === null`. | No assertion of **connection label text** (`连接中/已连接/连接断开/未连接`, from `bridge/legacy.ts` L125–131) or **end permissions** (`#endGameBtn` visibility rule `r.started && r.isHost && r.mode === 'ai-only'`, `game.js` L137) in browser; no non-host end-game button assertion. |
| H09 | PARTIAL | `test/action-timer-ui.mjs` L130–149 (1024/768/640 header no overflow/timer avoids info button), L272–281 (320/390 phone timer fits, no overflow, label hides at 320); `test/ui-smoke.mjs` L431 (320/768 no overflow), L444–446 (320/768 timer fits), L450–454 (320 trade stepper ≥39×43, no overflow), L456 (closed info drawer does not cover landscape controls), L617–618 (8-player sidebar/handTray/actionbar no overlap); `test/settlement-ui.mjs` L286–307 (390/320/landscape settlement no overflow). | No assertion of **`#mobileInfoBtn` click → `info-open` → `aria-expanded` true/false matches visibility**, no assertion that **statistics toggle auto-expands the mobile drawer** (`statsBtn` handler L695), no **rotate** (`orientationchange`) DOM assertion beyond `frontend-startup-ui` reload, no assertion that **board canvas node stays stable** across expand/collapse/rotate. |
| A01 | PARTIAL | `test/interaction-ui.mjs` scenario 4 L450–471: real CDP double click on `#offerConfirm` with `__hold` gate → `actAttempts` exactly `[[offerTrade,true]]`, one session command, second click hits closed overlay or refused gate; repeated `act()` refused (L402–405 for bankTrade, L465–466 offerTrade); scenario 5b `year` double-click forward once (L833–836). | **No scenario that holds the first `roll` response and double-clicks `#actionbar .rollbtn`, asserting one `roll` and no second local dice animation** (dice stage local motion is only exercised via `startDiceMotion` directly and reduced-motion; `test/ui-smoke.mjs` L191 single `act({type:'roll'})`). The double-click gate is proven on other action types only. |
| A02 | PARTIAL | `test/interaction-ui.mjs`: bankTrade payload close + single send L398–405; offerTrade payload (4 variants) and close behavior L453–472, L534–538; playKnight/playRoad/playYear/playMono/config payloads L788, L835, L844, L853, L868–869; discard count payload L985–986 + no replay L991–992/1000; steal `{type:'steal',from:1}` L1065 + no replay L1073; development focus/keys/actions guarded; offer overlay stays visible behind ordinary dialog but cannot take focus/keys/clicks (layer probe z 38 vs 40, `ownTop:null`, L1400–1412; collapsed bar under modal L1455–1456). `test/frontend-offers.test.js` L214–260; `test/frontend-trade.test.js` L23–47; `test/frontend-development.test.js` L32–96. | The "逐条核对" (payload target/resource) for each of bank/trade/development/discard/steal is scattered across cases; **no browser scenario re-checking a `proposal` snapshot with an eventPending/offer still enabled while an ordinary dialog is open** beyond store test (frontend-offers L237–260). Otherwise adequate; remaining gap is only the lack of a single direct DOM assertion for offer actions being disabled under an ordinary dialog (store-level only). |
| A03 | UNVERIFIED | `test/ui-smoke.mjs` L297–298: clicking disabled `#actionbar .rollbtn` toasts "已经掷过" and sends nothing (`actAttempts === []` in interaction-ui L246–247). `test/action-timer.test.js` L76–93, L135–182: server-side endTurn on timeout (engine level only). | **No test asserts clicking `#actionbar .end-btn` sends exactly one `{type:'endTurn'}` when legal, nor zero messages with readable reason for open proposal / insufficient resources / not your turn / spectator** (no `endTurn` click in any browser test; `endTurn` appears only in `submitGameAction` false-path `test/interaction-ui.mjs` L1625–1627). |
| A04 | PARTIAL | `test/frontend-interactions.test.js` L355–404: `submitGameAction` forwards exact action once to the current `window.act`, refuses/false return, throwing gate, non-boolean, no auto-retry. `test/interaction-ui.mjs`: held command refused by gate twice (bankTrade L402–405; offer L465–466; discard L985–990 with dialog kept and selection kept; steal L1067–1075), disconnect frees gate and snapshots never replay (discard L997–1001, steal L1073), manual retry succeeds (acceptOffer L651, discard L995, steal L1076), error frees gate (discard L991–992, steal L1073). `test/frontend-session.test.js` L86–105 superseded callbacks cannot change status/retry; L153–160 stale onmessage ignored. | No single test asserting **"old connection callback cannot clear the new session's pending state" at the `actionPending`/store level** — session test covers credentials/messages/status only; `actionPending` release is only asserted for `error` and `disconnected()` paths, not for a late callback from a superseded socket. `send` returning false is covered in `submitGameAction` test (returns false) but not via a real `window.act` failing `session.send`. |
| A05 | PARTIAL | `test/ui-smoke.mjs`: hover city build button shows cost preview with note `麦 2 · 矿 3`, in screen, above bar (L179–186); touch long-press shows preview and does **not** enter placement, short tap sets `pickMode='road'` (L336–344); mobile canvas tap in setup sets `pendingBuild` confirmation then confirm sends (L133–140); `cancelBoardAction()` clears `pendingBuild` (L429); dev-card long press / `pointercancel` cancels (interaction-ui L723–733). `test/interaction-ui.mjs` L1331–1336: `pendingBuild` set → `#buildConfirm` visible, Escape clears both; L861–863 pickMode `'road'` snapshot continuation; L273–279 dialog Escape preserves `pickMode`. | **No assertion counting messages on mode switch / cancel / preview** (e.g. `togglePick` twice → zero WS sends; `#buildConfirm` 取消 zero sends; hover preview zero sends); no **desktop direct-build click** test asserting one `buildRoad`/`buildSettlement`/`buildCity` action from a canvas click; no **`#buildConfirm` confirm click → exactly one action** assertion beyond count-free `canvasClicks` setup taps (smoke L135–140 has no WS recording for those taps). |
| A06 | UNVERIFIED | `game/engine.js` + `test/action-timer.test.js` L14–22 use `placeSettlement`/`placeRoad`; `test/ui-smoke.mjs` L131–140 issues real touch taps for setup placement (count only, no payload); `test/interaction-ui.mjs` L228 sends raw `ws.send({type:'action',action:{type:'placeSettlement',vertex}})` (bypasses UI gate), L234 `act({type:'moveRobber',hex})` (no `msg` assertion). | **No test asserts both the action type and target field for `buildSettlement / buildRoad / buildCity / moveRobber`** sent from the UI (`actAttempts` never contains those types; `test/interaction-ui.mjs` L1336 asserts Escape sends no action). Initial village/road client path uses raw socket seed or unasserted canvas taps. |
| A07 | UNVERIFIED | `test/ui-smoke.mjs` L304–335: blocked settlement site (wood+brick affordable, sheep+wheat missing) click → toast "资源不足：还缺 羊毛 1 张、小麦 1 张", `pendingBuild === null`, player roads unchanged (no auto road); L336–344 short tap builds selection; `test/ui-smoke.mjs` L411–429 pinch zoom, finger-midpoint following, drag pan, drag/pinch cannot place pieces. | No test for the **adjacent road-dot still buildable when clicking a resource-short settlement vertex** (only asserts no auto-build). No **gesture on the build-submit path** asserting zero WS sends beyond `pendingBuild === null` (drag/pinch only clears `pendingBuild`); no **long-press on a board target then release → no submit** assertion (long-press tested only for dev-card artwork and build-button preview). |
| A08 | PARTIAL | `test/interaction-ui.mjs` L1263 `renderHeader` stable node; L1310–1312 Escape on dialog preserves `pickMode='road'` and returns focus; L1335 Escape with no dialog clears `pendingBuild`; L1338–1340 Escape while settlement owns top layer does not clear classic pick/pending; L1294–1311 dialog Tab trap/Escape; L1336 board Escape sends no protocol action. `test/frontend-interactions.test.js` L133–153 `syncDialogs` closes on new game, viewer change, ended game, eventPending; `test/frontend-offers.test.js` L141–180 stale offer buttons cannot respond after replaced/cancelled/targetless/viewer change/new game; `test/frontend-development.test.js` L81–95 invalidated identity/new snapshot/closed dialog never replay. `board.js` L665–671 `renderBuildConfirm` invalidates target not in current `targets()` — no test. | No test of **`#buildConfirm` pending target becoming invalid before confirm** (`confirmBoardAction` sends nothing and button hides) via DOM; no **turn-change/forced-event re-render clears `pendingBuild` before confirm** assertion (only `beforeSnapshot` clearing is code-level; `interaction-ui` covers snapshot invalidation of dev picker/offer, not board pendingBuild); no assertion that a **forced event** clears board selection. |
| A09 | PARTIAL | `test/settlement-ui.mjs` L246–258 restart click sends one `{type:'restart'}`; second click while pending refused; `error` toast + retry enabled + retry sends once; L259–267 disconnect enables retry and retry click sends second `restart`; L272–278 non-host has no `#resultRestart` and sees wait text; L194–238 settlement inert/tab/Escape/`查看本局结算` path. `game.js` L704–707 `actionbar` over-state `再来一局` button has no test. | No test that the **page-bottom (`#actionbar`) restart entry** follows the same pending rule; no test that **switching entry (关闭结算 → 查看本局结算 / actionbar 再来一局) during the same pending period** sends only one `restart`; disconnect retry is covered only with the synthetic `w.atanPresentation.disconnected()` call, not a real socket drop. |
| A10 | PARTIAL | `test/frontend-startup-ui.mjs` checkMissingDialogHostStartup (L56–95): missing `#vueModalHost` → 0 WS connections, no `__vue_app__` on already mounted panels, lobby alert `游戏加载失败`, no reconnect on visibility/online; checkDialogHostMountErrorStartup (L101–130): injected `onMounted` exception → 0 connections, partial mounts disposed, `katanDialogs.open('help')` false, no stale overlay/`ws === null`, no reconnect; delayed board script (L24–53): `ws === null` before token restore, no classic reads of dialog nodes at module init, exactly 1 socket resumes. | Missing-mount case tested only for `#vueModalHost`; no test for **missing T1 hosts (`#turnBanner`, `#actionBar`, etc.)** or for **disposed timers/clock stopping** after dispose (the display clock's `startDisplayClock()` disposer is covered in Node test `test/frontend-interactions.test.js` L471–522, not in the browser failure path). |

> 状态说明：上表“PARTIAL”在方案口径下归入 `UNVERIFIED`（未全量验证）；“UNVERIFIED”表示尚无渲染层实测断言。H02 的已知缺陷另见第 3.1 节，结论为 `KNOWN_FAILURE`。

## 5. 页面节点与监听器迁移表（T0 时点）

## Table 2 — Page-node / listener writers (migration ownership)

Sources: `frontend/legacy/game.js` (J), `frontend/legacy/board.js` (B), `frontend/main.ts` (M), `frontend/bridge/legacy.ts` (L), `frontend/bridge/actions.ts` (A), `index.html` (H) — all inspected aside from plan §4.3 T1–T8 target table.

| Region | Current writer(s) and lines | Current listeners / side effects | Plan owner (per §4.3) |
|---|---|---|---|
| Header / room number / connection label | J `showGame` `#hRoom.textContent = roomCode` (L181); J `connectionStatus()` `#connectionStatus.textContent` + `.offline` toggle (L105–106); J `presentRoom` `#endGameBtn.hidden` (L137); J `.onclick` on `#endGameBtn` (L158), `#shareBtn` (L161) | `.onclick` assignments J L158/L161; L `onConnection` → `connectionStatus` (L129–131) | `C/GameHeader.vue` (T1); fixed `header.game-header` host owns header buttons (`index.html` H13–18) |
| Turn banner (`#turnBanner`) | J `renderHeader` rewrites `#turnBanner.innerHTML` (L645) then `turnTimerHost(document.querySelector('#turnBanner'))` appendChild (L646–647) → M `window.__katanTurnTimer.turnTimerHost` creates `<span class=turn-timer-host>` + `mountPanel(ActionTimer)` + sets `#turnTimer` id (M L52–67) | M WeakMap `turnTimers` caches one host per banner element; every J `render()` → `renderHeader()` re-appends host | `C/TurnBanner.vue` (T1) + `C/GameHeader.vue`; remove WeakMap host in M |
| Header turn timer (`#turnTimer`) | Vue `C/ActionTimer.vue` (only Vue writes children); J `renderTurnTimer()` alias (L193–196) → `renderHeaderTimer` → `renderDuration` (L200–201) — no timer-node writes | M `startDisplayClock()` (M L110); shared clock subscribers (state/clock.ts) | `C/ActionTimer.vue` (T1); banner stable subcomponent |
| Game duration (`#gameDuration`) | J `renderDuration` writes `#gameDuration.textContent` (L185–190); called from `render()` (L203) and clock tick `renderClock → renderHeaderTimer → renderDuration` (L200–201) | clock subscription via J `renderClock`; `#gameDuration` in `index.html` H21 | `C/GameDuration.vue` (T1) reading shared clock, no periodic task |
| Board subtitle / map counts | J `renderHeader` `#boardSubtitle.textContent = "${hexes} 块地形 · ${ports} 座港口"` (L649) | none | T1 separate `#boardSubtitle` in board caption (preserve `#boardwrap`, `index.html` H20–21) |
| Game goal / target VP | J `renderHeader` `#gameGoal.textContent = "${players.length} 位玩家 · 目标 ${targetVP} 分"` (L648) | none | `C/GameSidebar.vue` (`#side` heading; H28) |
| Sidebar achievement badges (`#badgeBar`) | J `renderSidebar` `#badgeBar.innerHTML` with longest/army name+len (L652) | none | `C/AchievementBar.vue` (T1–T2) |
| Sidebar bank reserves (`#bankBar`) | J `renderSidebar` `#bankBar.innerHTML` resource icons + counts (L653) | `resourceIcon()` `onerror` fallback to `/assets/<res>.svg` (J L29); icons load check smoke L125–126 | `C/BankBar.vue` (T1–T2); keep `#bankBar` target or Teleport, never mount over whole `#side` |
| Sidebar deck left (`#deckLeft`) | J `renderSidebar` `#deckLeft.textContent` (L654) | none | `C/GameLog.vue` (T3) |
| Bot progress (`#botProgress`) | J `renderBotProgress` sets `box.hidden/html` (L668–674); called from `renderSidebar` (L655) and J `disconnected()` (L152) and L `onMessage` bot-progress → `view.renderBotProgress()` (L113–116) | L onMessage `bot-progress` → `state/game.updateBotProgress` + J render (L113–116) | `C/BotProgress.vue` (T3); keep live region + `#botProgress` inside `.logbox` |
| Log (`#log`) | J `renderSidebar` `log.innerHTML = reverse log` + anchor-preserving `scrollTop` (L656–665) | none (J `scrollTop` writes) | `C/GameLog.vue` (T3); preserve scroll container and live region |
| Dice statistics (`#diceStats`) | J `renderStats` `box.innerHTML` rows + theoretical mark (L681–693); `renderSidebar` calls `renderStats` only if visible (L666) | J `#statsBtn.onclick` toggles `#diceStats.hidden` and auto-calls `#mobileInfoBtn.click()` on ≤900px (L695) | `C/DiceStats.vue` (T1–T2); stats toggle in `S/hud.ts` / GameSidebar |
| Sidebar player cards (`#playerCards`) | `C/PlayerPanel.vue` mounted on `#playerCards` (M L95) | M mount order; no J writes | keep `#playerCards` independent mount (T1–T2) |
| Mobile info toggle | J `$('#mobileInfoBtn').onclick` toggles `#game.info-open`, `aria-expanded`, button text (L676–680); called by stats handler (L695) | `.onclick` on `#mobileInfoBtn` (H33) | `S/hud.ts` + `C/GameSidebar.vue`/`GameHeader.vue` host adapter (sync `aria-expanded`, `info-open`) |
| Action bar (`#actionbar`) | J `renderActionBar` `bar.innerHTML` for over/setup/spectator/play incl. play buttons + `onclick="act({type:'roll'})"`, build buttons via `togglePick`, `openTrade()`, `act({type:'endTurn'})`, over-state `send({type:'restart'})` (L698–728); `window.togglePick` (L729) | inline `onclick` attributes; J `renderActionBar` called in `render()` (L210) | `C/ActionBar.vue` + `C/BuildButton.vue` (T8); keep `footer#actionbar` |
| Action bar build preview (`#buildCardPreview`) | J `renderActionBar` starts with `hideBuildPreview()` (L699); `placeBuildPreview`/`showBuildPreview`/`hideBuildPreview`/`queueBuildPreview` write `left/top`, img src/alt, `.build-card-note`, `is-visible` (L733–777) | J IIFE (L778–846): `#actionbar` pointerover/pointerout/focusin/focusout, `document` pointerdown/pointermove/pointerup/pointercancel/click(capture)/contextmenu/keydown/resize; `window` resize; timers `buildPreviewTimer`, `buildPress`, `buildLongPress` | `C/BuildPreview.vue` (T8); keep outer positioning, board size and measurable targets; preserve timers/cleanup |
| Build confirm (`#buildConfirm`) | B `renderBuildConfirm` `el.hidden` + `el.innerHTML` with `onclick="confirmBoardAction()"` / `cancelBoardAction()` (L665–674); B `window.confirmBoardAction/cancelBoardAction` (L675–676) | inline onclick; B `cv.click` sets `pendingBuild` on coarse pointer (L741–742), B `contextmenu` clears `pendingBuild/pickMode` + `render()` (L723) | `C/BuildConfirm.vue` (T8); selection state in `S/boardSelection.ts`, bridge `frontend/bridge/board.ts` |
| Hint (`#hint`) | J `renderHint` sets `h.textContent` (L848–864) | J `render()` call (L210) | `C/GameHint.vue` (T8); keep `#hint` role=status |
| Action pending state | J `let actionPending=false` (L38); J `act(a)` gate: `if (actionPending) return false; actionPending = send(...); if localRoll startDiceMotion` (L169–175); cleared in J `beforeSnapshot` (L113), J `presentError` (L144), J `disconnected()` (L155) | `window.act = act` (L730); A `submitGameAction` forwards to `window.act` at call time (A L9–13); L `sendCommand` → `window.send` (L81–83, L162); J `send(obj)` → `window.katanBridge.send` (L168) | `S/actions.ts` + `S/actionAvailability.ts` + `frontend/bridge/actions.ts` (T5–T6): single pending truth, bridge no second variable |
| Board selection (pick mode, pending target) | J globals `pickMode`, `pendingBuild`, `hoverTarget`, `buildPreviewFor/buildPress/buildLongPress` (L38–39, L47, L729, L208–209); J `beforeSnapshot` clears `pendingBuild` on new game/current/eventPending (L116–120); J `afterSnapshot` sets `pickMode='road'` when `roadBuildLeft` (L127); J `render()` drops invalid `pickMode` (L208–209) | J document keydown Escape clears pending/pick unless dialog/settlement (L871–878); B `cv` mousemove/pointerdown/pointermove/pointerup/pointercancel/contextmenu/click (B L682–743); B wheel on `cv` (L405), `$('#zoomIn/Out/Fit').onclick` (L402–404); B `window resize`/`orientationchange` (L610–611), `ResizeObserver` on `#boardwrap` (L612), 66ms pulse `setInterval` (L615–619) | `S/boardSelection.ts` + `frontend/bridge/board.ts` (T7); classic keeps viewport, hover, touch, hit-test; `confirmBoardAction` from latest snapshot |
| Board canvas / animations | B `cv = $('#board')`, `drawBoard`, `boardLayer`, `robberPose`, `syncRobberMotion` (B L2–36, L424); J dice stage `#diceStage/#diceStageCard/#diceView` (L226–375), production rail/tokens `#productionRail`, `.resource-token` (`buildProductionRail` L450, `runProductionToken` L557, `#productionAnnounce` L485) | J `document` click capture for `[aria-disabled]` + toast (L73–78), pointerdown for disabled field toast (L79–83), `matchMedia(prefers-reduced-motion)` change listener (L392) | keep classic files (全阶段保留 per §4.3); animations may measure Vue nodes, not own text/subtree |
| Dialogs / settlement shell | J `renderModals` → `window.katanBridge.notifySnapshot()` + `window.katanDialogs.renderForced(S)` (L907–910); J compatibility openers `window.openCards/openYear/openMono/openTrade/closeModal` (L895–902); J `focusOperationEntry` (L885–891) | DialogHost/SettlementView/Offer components own `#modal/#modalCard/#result` (M L97–104); J document keydown Escape board branch (L871–878); L `onMessage` ordering `beforeSnapshot → recordClockSnapshot → setSnapshot → afterSnapshot` (L101–112) | already migrated (T1/T7); keep bridge one-way forwards; retirement of J modal hooks already asserted in interaction-ui L1224–1239 |
| Startup / mount / dispose | M `mountPanel` (M L71–86), `panelDisposers` (L47), `start()` mounts PlayerPanel `#playerCards`, HandTray `#handTray`, SettlementView `#result`, DialogHost `#vueModalHost`, TradeOfferDialog/BAR hosts, `bindDockHover('#actionbar')`, `startDisplayClock()`, `session.start()` (L88–112); failure catch `disposePanels(); session.dispose(); startupError=true` (L114–120) | M `loadClassic(game.js)` then `loadClassic(board.js)` (L93–94); `observeOffers()` disposer (L102); `app.onUnmount(session.dispose / disposePanels)` (L89–91) | keep `mountPanel` + reverse dispose queue; all required mount points must succeed before `session.start()`; no classic module-init query of Vue-created buttons |
| Bridge globals | L `installLegacyBridge` defines `window.S`, `currentRoom`, `roomCode`, `watchRoom`, `botProgress`, `ws`, `myToken`, `window.katanBridge`, `window.katanGame` (L141–166); L `installDialogBridge` defines `window.katanDialogs` (L175–190); M `Object.assign(window, { submitGameAction })` (M L40) | call-time resolution for `window.act`/`window.send`; no DOM in install | keep as compatibility surface until T9; do not add DOM writes into bridge files |

## 6. T0 遗留缺口与后续任务映射

## Gaps list (short)

1. **H02 static-duration defect is unasserted.** `test/action-timer-ui.mjs` has no 3.25 s foreground sample with no manual redraw; duration is only read after explicit `render()`/`renderDuration()`. Add the plan's sample as a separate `KNOWN_FAILURE` case (T0.4) before T1 fixes it.
2. **H05** has no rendered-statistics assertions at all (only fixture tally data); needs a `#diceStats` test for empty tally, `{6:1,7:2,8:1}` → 25.0/50.0/25.0 %, total 4, and independent theoretical line.
3. **H04** DOM checks for `#bankBar` (0/29 edges, "每种共 29 张", title text), `#badgeBar` text, `deckLeft === 0`, and bank-icon `onerror` fallback are missing.
4. **H06** log-anchor-on-insert and 80-entry window, duplicate-ms render (no key warning / no dropped rows) are not covered; fixture ms-duplicate is data-only.
5. **H07** old-run `done` message leaving new progress intact, disconnect clearing, new-game and rule-takeover DOM paths are not covered in Chrome (store-level only).
6. **H08** connection-label text and end-game permission visibility (`#endGameBtn` only for ai-only host) are not asserted; **H09** `#mobileInfoBtn` `aria-expanded`/visibility, stats-driven mobile expand, rotate and canvas-node stability are not asserted.
7. **H03** same-game `#turnTimer` node stability (not only header rewrites) is missing.
8. **A01** the roll-specific held-response double-click + "no second local dice animation" scenario is missing (only offerTrade/bankTrade/year double-click coverage).
9. **A03** is entirely unverified: no browser test clicks `#actionbar .end-btn` or asserts zero-message + readable reason for blocked cases.
10. **A06** has no positive UI assertion of action type+target for `buildSettlement / buildRoad / buildCity / moveRobber`; setup placement taps are count-only and `placeSettlement/placeRoad` seed bypasses the gate.
11. **A07** road-dot-after-blocked-vertex, gesture-path zero-submit, and board long-press-release are missing.
12. **A08** no DOM test for `#buildConfirm` target invalidation before confirm, or pending pick cleared by turn change / forced event before confirm.
13. **A09** no test for the page-bottom `#actionbar` restart entry / cross-entry single-send, and disconnect retry is only synthetic.
14. **A10** missing mount test exists only for `#vueModalHost` (not T1 hosts); clock/timer cleanup on browser dispose is not asserted (only Node `startDisplayClock` disposer test).
15. **A05** zero-message assertions for mode switch/cancel/preview and a desktop direct canvas build click are missing; **A04** lacks an `actionPending` test with a superseded-socket late callback and a `session.send` returning false via the real `window.act`.

## 7. 夹具说明与隐私边界

目录：`test/fixtures/phase4/`

| 文件 | 视角/局面 | 关键冻结值 |
|---|---|---|
| `setup-human.json` | viewer 0，摆放阶段 | `legal.setupPlayer=0`，行动时钟 actor 0、`deadline=serverNow+30000` |
| `play-human.json` | viewer 0，正常回合 | rolled、骰子 3+5=8、银行含 0/29 边界、tally `{6:1,7:2,8:1}`、特殊字符日志、同毫秒重复时间戳 |
| `play-spectator.json` | viewer -1，观众 | 所有玩家 `res/dev/ports` 为 null，`cards=null`，`legal=null`；无私有字段 |
| `over-human.json` | viewer 0，已结束 | 真实引擎 `checkWin` 产生的 winner 0、冻结 `endedAt`、空 timers、完整 ranking |

- 角色使用虚构名称，所有 ID/时间戳归一化；生成器不写令牌、密码、密钥或未过滤通信记录。
- 快照由 `createGame` / `playerAct` / `serialize` 产生；为保证银行 0/29 等显示边界，生成器在保持总卡数 145 不变的前提下做了等量转移（README 与生成器已注明，非纯对局可达路径）。
- 倒计时按接收时刻重定位：JSON 中同时固定 `serverNow` 与 `deadline`，浏览器/测试读取时以 `receivedAt` 记录锚点；不要依赖生成时的墙钟。
- 重新生成：`node test/fixtures/phase4/generate.mjs`；重复生成字节一致（SHA-256 已验证）。

## 8. 结论与入口

- T0 退出条件满足：原始与扩展基线均有可重跑证据；H02 已单独复现并保留失败记录；未验证项没有被标成通过。
- 后续开发从 T1 开始，每次任务先补对应缺口断言，再改实现；每个阶段产物与最终报告见 `docs/PHASE4_A_VALIDATION.md`、`docs/PHASE4_VALIDATION.md`。
- 本记录只追加基线事实，不回写或修改稳定目录。
