# 第四阶段最终验收（T9，B/C 部分）

> 验证日期：2026-12-28 UTC（最终矩阵 05:15:12–05:19:51 UTC，交付构建 05:19:59–05:20:20 UTC，节点测量 05:06 UTC 之后（产品构建一致）；Asia/Shanghai 为 2026-12-28 13:15–13:21）。
> 工作树：`/data01/shenxf/KaTan-Max-dev`，分支 `refactor/phase4`。**全部命令、构建、发布目录与安装均只在该工作树执行。**
> 状态：**最终验收通过**（受测代码 `dcdf135`）；**未合并到稳定分支，未发布**（线上 `dist/client`、运行中服务与稳定目录均未改动，见 §8）。

## 1. 版本边界

| 项目 | 值 |
|---|---|
| 本轮完整受测提交 | `dcdf1356dedf89a0f1a70890e4ed0e769c344ad6`（`test(phase4): stabilise shared-restart focus wait (T9)`，阶段 A 至 T9 清理与测试时序加固后的最终提交；产品代码与 `a5362a7` 相同） |
| 阶段提交链 | `94c28c8` 计划 → `8625304` T0 夹具/探针 → `4f083aa` T0 基线文档 → `a675b67` T1 → `99526ea` T2 → `3252627` T3 → `437e92b` T4 文档 → `cb10281`+`fbb592f` T5 → `b19880b`+`1945d24` T6 → `63a8671`+`2cec4af` T7 → `55393fb`+`21157de` T8 → `a5362a7` T9 清理 → `dcdf135` T9 测试等待加固 → 本次文档提交 |
| 产品基线（阶段起点） | `332fa27290791a5ab977e3a56dad30592fe6f10b`（与稳定目录 `refactor/vue-lightweight` 相同） |
| 相对基线的差异 | 69 个文件（+15004/−737）：文档 4 个（新增 `docs/PHASE4_BASELINE.md`、`docs/PHASE4_A_VALIDATION.md`、本文件与计划稿）；前端产品 `frontend/main.ts`、`frontend/index.html`、`frontend/bridge/{legacy,actions,board}.ts`、`frontend/state/*`（新增 `actions`、`actionAvailability`、`boardSelection`、`gameView`、`hud`，修改 `clock`、`game`、`settlement`、`trade`）、`frontend/components/game/*`（新增 17 个 Vue 组件与 `buildArt.ts`、`buildPreview.ts`、`dockHover.ts`）、`frontend/legacy/{game,board}.js`、`frontend/share.ts`、`frontend/style.css`、`frontend/types/game.ts`；测试新增/修改 28 个文件（`test/*` 与 `test/fixtures/phase4/*`）；冻结核心无差异（§4）。 |
| 受测工作区状态 | 运行前后 `git status --porcelain` 为空；`git diff --exit-code HEAD -- .` 退出 0；冻结核心零差异（§4） |
| 文档提交与受测提交 | 受测源码/测试提交为 `dcdf135`；其后仅追加文档提交（本文件与同一轮验收文档的提交号/证据路径更新、`docs/REFACTOR.md`、`README.md`、计划稿状态），**不再修改产品或测试**；文档提交哈希见交付说明与 `git log`。若后续还要改产品/测试，必须按方案重新验证。 |
| 稳定目录 | `/data01/shenxf/KaTan-Max`：分支 `refactor/vue-lightweight`、HEAD `332fa27290791a5ab977e3a56dad30592fe6f10b`、仅有既存的未跟踪 `docs/superpowers/plans/2026-12-27-phase4-worktree.md`、`git ls-files -s` 哈希 `253d557a955f536e9ebd7bb00cfe1807240c2c2e5c4be6af8f7184a74dcbd57f`、`.git/index` SHA-256 `3589ba838def440ce38f764ba653d610852d7472e2b6e8992f9a9f9a0ad70a29`、运行入口 `dist/client/index.html` SHA-256 `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`（与 T0/T4 记录一致）。本轮未对其执行任何写入命令。 |

## 2. 环境

| 项目 | 值 |
|---|---|
| 主机/平台 | Linux x86_64（`6.11.0-26-generic`），开发主机 `/data01/shenxf` |
| Node.js / npm | v24.15.0 / 11.12.1 |
| 浏览器 | Google Chrome 156.0.8078.79（headless=new，CDP，独立临时 profile） |
| 锁文件 | `package-lock.json` SHA-256 `0eb5b728f5c608bc88f598d1bb220459252b9c80efb5eff3573b7efe5e1b77b0`（未改） |
| 浏览器环境变量 | `HOST=127.0.0.1 UI_CHROME_STARTUP_TIMEOUT_MS=45000`；`INTERACTION_UI_OUTPUT=<本轮>/screenshots/interaction` |
| 工具链版本 | vite 7.3.8、vue-tsc 3.4.4、Vue 3.5.x（`npm run build:client` 输出 110 modules）；postject alpha（SEA） |
| 主机负载 | 本轮期间主机 load average 约 9–16，存在其他会话遗留的 200+ chrome 与多个陈旧 `server.js` 测试进程（见 §9 的首次失败复现记录）。 |
| 说明 | 每个浏览器脚本自行启动临时端口上的真实 `server.js` 与独立 Chrome，不起/不连任何现有房间；真实大模型未请求（`CATAN_AI_*` 置空）。 |

## 3. 最终回归矩阵（方案 5.3，一次完整顺序运行）

命令、UTC 起止与退出码取自 `checks.tsv`；原始 stdout+stderr 为 `logs/<step>.log`；`source.sha256` 为运行前 `git ls-files` 的 227 个文件哈希。矩阵脚本正文与方案 5.3 相同（`stage=t9`，存于 `artifacts/verification/phase4/t9-scripts/t9-matrix.sh`，被忽略）。

| # | 命令 | 开始 (UTC) | 结束 (UTC) | 退出码 | 实际结果 | 日志 / 证据 |
|---:|---|---|---|---:|---|---|
| 1 | `npm run typecheck`（`vue-tsc --noEmit`） | 05:15:12 | 05:15:15 | 0 | 零错误 | `logs/typecheck.log` |
| 2 | `npm run test`（`build:client` + `node --test test/*.test.js`） | 05:15:15 | 05:15:48 | 0 | **300 tests / 300 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo**（`duration_ms 30395.6`）；T0 原始 196 → 扩展 206 → 阶段 A 228 → 现 300（`frontend-*.test.js` 合计 149 项，其中 `frontend-game-view` 12 项等；其余为规则/网络/模拟/静态等既有测试） | `logs/test.log` |
| 3 | `npm run test:ui`（ui-smoke + settlement-ui） | 05:15:48 | 05:17:59 | 0 | ui-smoke `passed:true`，`browserErrors:[]`，3 名玩家、canvasClicks 4、7 个视口 `1440×960/390×844/320×844/320×568/320×460/768×844/844×390`、6 项触屏（setup-confirm/pinch-with-pan/single-finger-pan/tap-after-pinch/discard-cards/trade-stepper）、**26 项 featureChecks**；settlement-ui `passed:true`、**23 项 featureChecks** | `logs/test:ui.log`、`screenshots/test:ui/artifacts/ui/`（58 张 PNG）、`screenshots/test:ui/artifacts/settlement-ui/`（5） |
| 4 | `npm run test:timer-ui`（action-timer-ui） | 05:17:59 | 05:18:47 | 0 | `passed:true`，`browserErrors:[]`；**H02 无条件断言通过**：`elapsed 3.2503s, advanced 3 (00:00:00→00:00:03), counted 3 (00:30→00:27), same:true, visible:true`；刷新后 deadline 不变（`1798435139123`），同页断线重连后 00:19 继续倒数 | `logs/test:timer-ui.log`、`screenshots/test:timer-ui/artifacts/ui/action-timer-*.png`（17） |
| 5 | `npm run test:interaction-ui`（interaction-ui） | 05:18:47 | 05:19:51 | 0 | `passed:true`，**16 个场景全部 ok**（1、2、3、4、5、5b、6、7、8、9、10、11、12、13、14、15），`browserErrors:[]` | `logs/test:interaction-ui.log`、`screenshots/interaction/*.png`（21） |

- 退出码均 0，`failed=0`，末行 `git diff --exit-code HEAD -- .` 通过；最终矩阵目录记录本轮退出码。证据目录：`artifacts/verification/phase4/t9/final/20261228T051512Z-pLK0Ul/`（101 张截图：`screenshots/test:ui/artifacts/ui` 58、`test:ui/artifacts/settlement-ui` 5、`test:timer-ui/artifacts/ui` 17、`interaction` 21；`screenshots/typecheck/` 与 `screenshots/test:interaction-ui/` 为空）。
- 浏览器异常：`ui-smoke` 输出 `browserErrors: []`；`action-timer-ui` `browserErrors:[]`；`interaction-ui` `browserErrors:[]`。全部无 `Runtime.exceptionThrown`。
- 同提交内另有三次 `npm run test:interaction-ui` 重跑（`retry1-20261228T043322Z`、`retry2-20261228T045750Z`、`retry3-20261228T045853Z`）全部退出 0、16 场景 ok。**首次完整矩阵** `20261228T042751Z-aSEc7K` 的 `test:interaction-ui` 曾退出 1（场景 15 的焦点断言，见 §9）；随后在 `dcdf135` 对该测试等待首次打开结算的聚焦握手完成，两次独立重跑与最终完整矩阵均通过；首次失败与重跑证据均已保留。

### 3.1 H01—H09、A01—A10 逐项结论（实测证据，未放宽/删除断言）

| 编号 | 状态 | 本轮实测证据（文件 · 断言） |
|---|---|---|
| H01 | PASS | `test/ui-smoke.mjs`：真实建房/8 人名单/机器人难度（`seat-difficulty`）、`#turnBanner`/`#turnTimer` 经快照由 Vue 渲染、5 种地图（small→epic/twin 截图）、`#boardSubtitle`（`19 块地形 · 9 座港口`）；`#gameGoal`、`#hRoom`/连接文案为 `test/frontend-hud.test.js` 的 `hud:` 单元用例。终局结算见 `settlement-ui` 23 项。 |
| H02 | **PASS（无条件必过，缺陷关闭）** | `test/action-timer-ui.mjs` 在首次真实摆放快照后 ~3.25 s 采样、无手动重绘：总时长 `00:00:00→00:00:03`（advanced 3）、行动倒计时 `00:30→00:27`（counted 3）、`same:true`、`visible:true`；T0 的 `PHASE4_PROBE_DURATION` 门控已在 T1 删除。另：刷新/断线重连保持 deadline。 |
| H03 | PASS | `test/interaction-ui.mjs` 场景 8/9：`#turnTimer` 在两次快照、两次操作栏选择切换及再发布后为同一节点；帮助/统计重复开关后焦点返回原入口；`action-timer-ui` 1024/768/640 页头无溢出、计时牌不与控件重叠。 |
| H04 | PASS | `test/ui-smoke.mjs` T2 段：`#bankBar` 标题 `银行储备  / 每种共 29 张`，库存 `0/29/3/12/0` 原样（实际 0 不回填），逐资源 title；缺失 `bank` 时回填 29；`#badgeBar` 等待文案/持有者 `· 7 段`；银行图 `error` 回退 `/assets/wood.svg`；`#deckLeft` 在 T3 段断言。 |
| H05 | PASS | `test/ui-smoke.mjs` T2 段：空 `tally` → `共 0 次`、11 行全 `0.0%`、无 NaN/Infinity/undefined、理论线存在；`{6:1,7:2,8:1}` → 11 行 2–12、`25.0%/50.0%/25.0%`、🔥标记、理论线与 `tally` 无关；关闭再打开读取最新（`共 4 次`、`100.0%`、条宽上限 100%）；新 `id` 对局清零。 |
| H06 | PASS | `test/ui-smoke.mjs` T3 段（80 条夹具、真实 `ws.onmessage`）：新在前的键控行、种类/标签、工具白名单+最多 2 项、特殊字符（`<img onerror>` 不生成元素）、3 条同毫秒重复全部保留、无重复 key 警告；近顶部插入保持 scrollTop 0 且窗口保持 80；历史位置锚点插入后 2px 内恢复；进度更新不重建日志行不移动 scrollTop；新局回顶。单元侧 `frontend-hud` T3 用例。 |
| H07 | PASS | `test/ui-smoke.mjs` T3 段：`bot-progress` 实时显示座位名、阶段、白名单工具（`secretTool` 忽略）；旧 run 迟到 `done` 不清当前进度；异局进度忽略；当前 run `done` 隐藏；断线清空并可重连；新局/胜者清空；日志与进度无私有字段。 |
| H08 | PASS | `test/frontend-hud.test.js`：`idle→已连接`、`connecting→连接中+offline`、`connected→已连接`、`disconnected→连接断开+offline`、`rejected→未连接+offline`；`canEndAiGame` 仅 `started && isHost && mode==='ai-only'`；邀请链接保留 `&watch=1`。浏览器侧 `ui-smoke` ai-only 房间/观战令牌隔离/角色切换重载；`settlement-ui` 观战视图无私有手牌。 |
| H09 | PASS | `test/ui-smoke.mjs` T2 段：390×844 下 `#statsBtn` 自动展开抽屉（`info-open`、`aria-expanded=true`、按钮文案 `收起信息 ×`）；`#mobileInfoBtn` 切换并同步 `aria-expanded`/文案/`pointer-events`；844×390 旋转往返无溢出且 `#playerCards .pcard`、`#board` canvas、`#side` 节点不变；320/768 无溢出、触控目标 ≥39×43。 |
| A01 | PASS | `test/interaction-ui.mjs` 场景 4（第一次响应暂扣、真实双击、等待期间重复提交被唯一 typed gate 拒绝、零额外命令）与场景 5b；`test/frontend-actions.test.js` 29 项（成功一次、快速重复、重入、拒绝返回 false、错误/断线释放、销毁后拒绝、手动重试）。T9 后测试直接调用 `window.submitGameAction`，不再有 `window.act`。 |
| A02 | PASS | `test/interaction-ui.mjs` 场景 1–7：银行交易/提案/发展卡/弃牌/抢牌精确动作类型与目标字段、普通弹窗在前时后方提案不可抢焦点（`ownTop:null`）；`test/frontend-offers.test.js`、`frontend-trade`/`frontend-development`/`frontend-forced` 单元。 |
| A03 | PASS | 场景 13（真实 Vue 操作栏）：可执行时发一次 `endTurn`；受阻情形零消息且原因可读（已有测试断言 blocked reasons readable with zero sends）。另 `ui-smoke` 禁用掷骰按钮 toast。 |
| A04 | PASS | `frontend-actions` 生命周期用例：错误/断线/新状态释放等待；旧连接回调不能清除新等待；发送返回 false 不自动重试；手动重试成功一次。场景 4/6/7 的真实页面中断线/错误/重试，场景 13 的 `ws.readyState=3` 拒绝路径。 |
| A05 | PASS | 场景 13：真实 Vue 控件切换/预览/取消零发送、有效点击各发一次精确动作；场景 14：悬停/键盘 140 ms、触屏长按 480 ms、移动 >10 px / 滚动 / 尺寸变化取消、长按释放后 700 ms 合成点击抑制；`ui-smoke` 触屏 6 项。 |
| A06 | PASS | 场景 13：`placeSettlement / placeRoad / buildSettlement / buildRoad / buildCity / moveRobber` 的动作类型与目标字段；`ui-smoke` 真实摆放。 |
| A07 | PASS | `ui-smoke`：缺资源村庄路口只提示缺口、不自动建造；相邻道路圆点仍可建；拖动/双指缩放不提交；场景 14 长按释放/取消不误提交。 |
| A08 | PASS | `frontend-board-selection.test.js`（19 项）：目标失效、换局、换视角、换回合、强制事件撤销确认；场景 13/15：弹窗 Escape 不清除下层有效选择，结算打开时不清棋盘。 |
| A09 | PASS | 场景 15：结算与底栏共用一份重开等待，关闭结算不解除等待，错误/断线后重试各发一次，非房主等待文案；`settlement-ui` 的 `host-restart-pending`、`non-host-waiting` 等 23 项（T9 实测由场景 15 直接覆盖）。 |
| A10 | PASS | `interaction-ui` 场景 10–12（`test/frontend-startup-ui.mjs`）：缺 `#vueModalHost` → 0 连接、已挂载面板全部释放、`游戏加载失败`；`DialogHost.onMounted` 注入异常 → 0 连接、部分挂载释放、`katanDialogs.open('help')===false`；延迟 `board.js` 启动且 `ws===null` 直至令牌恢复、恢复 1 个 socket。场景 12 新增 T9 断言：`act/togglePick/confirmBoardAction/cancelBoardAction/explainUnavailable/isBuildLongPressClick` 均为未定义或非函数；`__katanTurnTimer === undefined`；`window.toggleStats === undefined`。 |

**既有交互回归（未迁移区域）**：`interaction-ui` 16 个场景全部通过，覆盖普通弹窗生命周期/焦点/Tab/Escape、交易草稿跨快照保留与步进器上限、银行与提案载荷及真实双击、发展卡与库存选择、弃牌、抢牌、显示倒计时共用锚定时钟、唯一 Vue 弹窗所有权与动作桥、启动失败安全路径、T7 延迟棋盘启动、T8 操作栏/建造预览/确认条/提示、T8 共享重开状态。

## 4. 范围核对：旧入口清理与保留适配

- T9 清理（`a5362a7`）删除：`window.act`（及 `game.js` 的 `act()` 转发）、`togglePick`、`confirmBoardAction`、`cancelBoardAction`、`explainUnavailable`、`isBuildLongPressClick`、`main.ts` 的 `installClassicForwards` 与 `createActionBarController` 的 `togglePick` 兼容入口；`state/actions.ts` 的 `actionPending()` 更名为 `isActionPending()`；类型声明中的 `Window.act` 已移除。
- `git grep -nE 'window\.act\b|actionPending|togglePick|pendingBuild|pickMode|confirmBoardAction|cancelBoardAction|__katanTurnTimer|renderClock|renderDuration|renderSidebar|renderActionBar|renderBuildConfirm' -- frontend test index.html` 仅 3 处命中，均在测试侧：`test/frontend-actions.test.js:6`（过时注释“legacy window.act is only…”——仅注释，未清理）、`test/frontend-startup-ui.mjs:39` 与 `test/interaction-ui.mjs:1286`（断言这些全局不存在）。**`frontend/**` 与 `index.html` 零命中**。
- 冻结核对：`git diff --check 332fa27 HEAD` 退出 0；`git diff --exit-code 332fa27 HEAD -- game bots bot.js config.js server.js server package-lock.json` 退出 0；`git diff 332fa27 HEAD -- package.json frontend/legacy/board.js frontend/style.css` 仅见：`package.json` 无差异；`frontend/legacy/board.js` 67 行变化（`targets()/blockedSettlementTargets()` 改为调用 `window.katanBoard` 的纯函数、`drawBoard` 读取 `katanBoard.pending`、右键 `clear()`、点击 `choose()/cancelPending()`；`renderBuildConfirm` 与 `confirmBoardAction/cancelBoardAction` 删除）；`frontend/style.css` +6 行（`#log` 的 `position:relative; overflow-anchor:none` 修复，GameLog 自行恢复滚动锚点）。
- 保留的最小适配接口（均已核对调用方）：
  | 适配 | 调用方 | 撤除条件 |
  |---|---|---|
  | `window.katanBoard`（`bridge/board.ts`：只读 `mode/pending`、`targets/blockedSettlementTargets`、`toggle/choose/confirm/cancelPending/clear/reconcile`） | `frontend/legacy/board.js`（命中/绘制/点击/Esc/右键）、`frontend/legacy/game.js`（`beforeSnapshot` 复核、`disconnected`、`resetGamePresentation`、Escape 分支）、Vue `ActionBar/BuildButton/BuildConfirmHost` 读 `state/boardSelection` 同一实例 | 棋盘与经典脚本不再需要读取选择/目标；若 Canvas 也迁入 MVVM 或选择状态全部进入组件树 |
  | `window.send`（`game.js:583`，转发 `katanBridge.send`） | 测试桩替换点（`interaction-ui.mjs` 场景 15 的 `window.__sent`）、`openTrade()` 等既有夹具 | 测试改用 `submitGameAction`/真实控件后 |
  | `window.openCards/openYear/openMono/openTrade/closeModal/renderModals`（`game.js:619–635`，薄转发 `katanDialogs`） | 浏览器夹具（`ui-smoke.mjs`、`interaction-ui.mjs`、`action-timer-ui.mjs`）；启动探针 `frontend-startup-ui.mjs` 断言其存在 | 夹具全部改用真实按钮/可见控件后 |
  | `window.submitGameAction`（`main.ts:54`，指向 `state/actions` 唯一门闩） | 浏览器夹具与 `interaction-ui.mjs` 场景 9 的直接调用；**正式操作栏经导入模块直接调用，不依赖该全局** | 夹具改为导入模块或真实控件后 |
  | `window.S / currentRoom / ws / myToken / roomCode / watchRoom / botProgress`（`bridge/legacy.ts:165` 只读属性，`S/currentRoom` setter 记录 revision） | 测试夹具直接赋值以模拟新状态；启动探针、`ui-smoke`/`interaction` 读 `S`；`D`（`disconnect` 等） | 夹具全部改用消息安装状态后；**保留原因**：既有 196 项测试与浏览器脚本以 `S` 为观察点 |
  | `window.katanBridge`（`send/notifySnapshot/playerColor/releaseAction/takeLocalRoll/actionTimerDisplay/displayServerNow/gameDurationDisplay/availability/beginProduction/arriveProduction/clearProduction/displayTotal/displayOwnRes`） | `game.js`（骰子/资源动画、`syncDiceStatic`、`beforeSnapshot/afterSnapshot`、`openTrade` 可用性）、`board.js`（`availability('settlement')` 缺口提示） | 经典 `game.js` 的骰子/资源动画迁出后 |
  | `window.katanDialogs`（`bridge/legacy.ts:237`，薄转发 `state/dialogs`） | `game.js` 的 `beforeSnapshot/afterSnapshot/resetGamePresentation/disconnected/Escape` 与 `renderModals`；`state/settlement.ts` 的 `dismissForSettlement/settlementClosed` | 经典脚本不再需要对话框同步（`renderModals` 并入快照流程）后 |
  | `window.katanActions`（`game.js:123`，`release/takeLocalRoll/localRoll`） | `bridge/legacy.ts` 安装的 typed gate 的 `onLocalRoll` 回调 | 本地掷骰动效的“已接受”通知改由组件事件提供后 |
  | `window.katanPresentation`（`game.js:637`，`beforeSnapshot/afterSnapshot/resetGame/showRoom/disconnected/error/toast/focusOperationEntry`） | `bridge/legacy.ts` 消息与连接回调、`state/settlement.ts`/`DialogHost` 的 `focusOperationEntry` 回退 | 快照/连接事件直接进入 Vue 状态后 |
  | `window.katanSettlement`（`state/settlement.ts:225`，`hasFinalResult/sync/reset/restartFailed`） | `game.js` 的 `beforeSnapshot`（`sync`）、`presentError/disconnected`（`restartFailed`）、`resetGamePresentation`（`reset`） | 经典 `game.js` 不再承担错误/断线恢复通知后 |
  | `window.katanGame`（`bridge/legacy.ts:187`）与 `window.katanLobby`（`App.vue:8`） | 经典 `game.js:15` 的 `botCatalogReady`、大厅/房间既有入口；`bridge/legacy.ts` 的密码错误聚焦 | 大厅与对局入口全部 Vue 化后 |
  | `window.katanPresentation.focusOperationEntry`（`game.js:613`） | `DialogHost` 关闭后焦点回退 | 焦点回退完全由 Vue opener 链提供后 |
  | 经典 CSS 无匹配的 `git grep` 项（`renderClock|renderDuration|renderSidebar|renderActionBar|renderBuildConfirm` 等） | — | 已删除，仅测试断言其不存在 |
- `scripts/smoke-deployment.mjs` 对两个经典资源（`assets/game-*.js`、`assets/board-*.js`）的检查保留；本轮 SEA 与 release 两种冒烟均通过（§6）。

## 5. 构建、两种发布形式与启动检查（方案 8.2，在干净 `dcdf135` 工作区、矩阵之后执行）

本轮目录：`artifacts/phase4-delivery/dcdf1356dedf89a0f1a70890e4ed0e769c344ad6/20261228T051959Z-fiKphz/`。命令退出码见同目录 `checks.tsv`，脚本 `artifacts/verification/phase4/t9-scripts/run-delivery.sh` 与 `delivery.out`。

| # | 命令 | 开始 (UTC) | 结束 (UTC) | 退出码 | 结果 | 日志 |
|---:|---|---|---|---:|---|---|
| 1 | `npm run build`（typecheck → vite build → `scripts/build-sea.mjs`） | 05:19:59 | 05:20:10 | 0 | `dist/katanpro-linux-x64` 生成；postject 9 行 `warning: Can't find string offset for section name '.note.100'`（8 行）与 `.note`（1 行）原样保留 | `logs/build.log` |
| 2 | `node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64` | 05:20:10 | 05:20:10 | 0 | `sea smoke passed: compiled Vue assets, legacy renderer, terrain, room API and WebSocket`（stderr 为空） | `logs/sea-smoke.log` |
| 3 | `npm run release`（typecheck → vite build → `scripts/release.mjs`） | 05:20:10 | 05:20:16 | 0 | `dist/katanpro-release/` 生成，`文件总量：4.02 MiB` | `logs/release.log` |
| 4 | `du -sb --apparent-size dist/client dist/katanpro-release dist/katanpro-linux-x64` | 05:20:16 | 05:20:16 | 0 | `3959353 dist/client`、`4211685 dist/katanpro-release`、`127208640 dist/katanpro-linux-x64`（`du` 仅目录复核；普通文件字节见 §6） | `logs/du.log`、`file-list.txt` |
| 5 | `cmp dist/client/index.html dist/katanpro-release/dist/client/index.html` | 05:20:16 | 05:20:16 | 0 | 字节一致（SHA-256 `8c7f2153b3fafb6a2bb43064fb4c08086ffabbb98d06f3c24941eadb816fa9dd` 两者相同） | `logs/cmp.log` |
| 6 | `sha256sum dist/katanpro-linux-x64 dist/client/index.html` | 05:20:16 | 05:20:16 | 0 | SEA `a9938755…7f32c5`，index.html `8c7f2153…fa9dd` | `logs/sha256.log` |
| 7 | `cp -a` SEA/`client`/`katanpro-release`（安装前最小包）到本轮目录；生成 `payload.sha256`、`manifest.sha256`；相邻 `<run>.sha256` | 05:20:16 | 05:20:17 | 0 | `payload.sha256` 177 项全部 OK（`sha256-check.log` 177 OK / 0 FAILED）；同级 `20261228T051959Z-fiKphz.sha256` 127 项 `sha256sum --check` 全部 OK | `payload.sha256`、`sha256-check.log`、`manifest.sha256`、`../20261228T051959Z-fiKphz.sha256` |
| 8 | `npm ci --omit=dev --prefix dist/katanpro-release` | 05:20:17 | 05:20:19 | 0 | `added 1 package, and audited 2 packages in 2s` + **`1 high severity vulnerability`**（原文见下） | `logs/npm-ci-prod.log` |
| 9 | `npm ls --omit=dev --prefix dist/katanpro-release` | 05:20:19 | 05:20:19 | 0 | `└── ws@8.21.3`（唯一直接生产依赖） | `logs/npm-ls-prod.log` |
| 10 | `node scripts/smoke-deployment.mjs release dist/katanpro-release` | 05:20:19 | 05:20:20 | 0 | `release smoke passed: compiled Vue assets, legacy renderer, terrain, room API and WebSocket`（stderr 为空） | `logs/release-smoke.log` |

- `npm ci` 告警原文（逐字，来自 `logs/npm-ci-prod.log`）：
  ```
  added 1 package, and audited 2 packages in 2s

  1 high severity vulnerability

  To address all issues, run:
    npm audit fix

  Run `npm audit` for details.
  ```
  该提示来自现有 `package-lock.json` 锁定的依赖元数据（与 T0/第三阶段/T4 相同），**本阶段未自动升级依赖、未运行 `npm audit fix`、未修改锁文件**，留作后续独立评估。
- 构建警告：`npm run build` 中 postject 9 行 `warning: Can't find string offset for section name '.note.100'`/`.note`（已知 ELF 分节告警，与第三阶段/T4 一致，未过滤）；`npm run release` 无警告；两次 vite build 均 `✓ built`。
- 安装后 `dist/katanpro-release/node_modules`：20 个文件 / 151635 字节（仅 `ws` 与其 README/LICENSE/package.json 及 `.package-lock.json`）；安装前的最小包副本保留在归档 `katanpro-release/`（不含 `node_modules`）。
- 平台：仅 Linux x64 构建与启动；macOS/其他平台 SEA 未验证。

## 6. 体积（同口径，8.1）与产物哈希

测量对象为本轮 `dcdf135` 构建（产品与 `a5362a7` 相同）（`dist/client` 与 `dist/katanpro-release` 来自同一构建，`cmp` 一致）。方法与第三阶段/T4 相同：从 `index.html` 的 `<script type=module src>` 与 `<link rel=stylesheet>` 确定入口 JS/CSS，并从入口 bundle 解析两个 `?url` 经典脚本动态块 `game-*.js`、`board-*.js`；每个文件独立使用 Python `gzip.compress(data, compresslevel=9, mtime=0)` 后求和。T0 数值取自 T0 [docs/PHASE3_VALIDATION.md](PHASE3_VALIDATION.md) §5（产品基线 `332fa27` 即稳定目录 `55d46cc`）。

| 指标 | T0（Phase 3 最终构建） | 阶段 A（`3252627`，T4） | 最终（`dcdf135`，T9） | 相对 T0 | 相对阶段 A |
|---|---:|---:|---:|---:|---:|
| 活跃 JS/CSS 原始字节（4 个文件） | 322970 | 329754 | 343686 | +20716（+6.41%） | +13932（+4.22%） |
| 活跃 JS/CSS 逐文件 gzip | 106387 | 109145 | 113606 | +7219（+6.79%） | +4461（+4.09%） |
| `dist/client` 全部文件 | 46 个 / 3939810 字节 | 46 个 / 3945487 字节 | 46 个 / 3959353 字节 | +19543（+0.50%） | +13866 |
| 最小发布目录（不含 `node_modules`，安装前） | 65 个 / 4192142 字节 | 65 个 / 4197819 字节 | 65 个 / 4211685 字节 | +19543（+0.47%） | +13866 |
| Linux x64 SEA（含 Node 24.15.0 运行时） | 127208640 字节 | 127208640 字节 | 127208640 字节 | 0 | 0 |
| `index.html`（单列，不计入 JS/CSS 合计） | — | 2455 raw / 1088 gzip | 2389 raw / 1058 gzip | — | −66 / −30 |

逐文件（`metrics.json` 的 `active_files`/`per_role_delta_vs_t0`）：

| 角色 | 阶段 A 文件 | T9 文件 | 原始字节 | gzip 字节 | T0 原始 | T0 gzip | Δraw vs T0 | Δgzip vs T0 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 入口 JS | `assets/index-BbdCKVYP.js` | `assets/index-u2GiJ45g.js` | 196085 | 72065 | 154469（`index-BH1Hm5m3.js`） | 58018 | +41616 | +14047 |
| 入口 CSS | `assets/index-L9AtfjBw.css` | `assets/index-L9AtfjBw.css` | 83423 | 19619 | 83384（`index-Dfic8DKs.css`） | 19606 | +39 | +13 |
| 动态经典 `game` | `assets/game-CoyOE2QW.js` | `assets/game-BPtqnJx2.js` | 29717 | 9686 | 48248（`game-Cp_w9ZkT.js`） | 15831 | −18531 | −6145 |
| 动态经典 `board` | `assets/board-DSTfE57L.js` | `assets/board-LnThaYj7.js` | 34461 | 12236 | 36869（`board-DSTfE57L.js`） | 12932 | −2408 | −696 |

- 结论边界：活跃 JS/CSS 原始字节与逐文件 gzip **较 T0 仍上升**（+20716 raw / +7219 gzip；来自 Vue 组件、`state/actions`、`state/boardSelection`、`state/gameView`、`state/actionAvailability` 等进入入口 bundle，经典 `game`/`board` 块相应缩小）；编译前端与最小发布目录字节也略增（+19543，文件数不变），SEA 不变。**无“体积下降”结论**；行数或构建体积不代表运行性能。
- 产物哈希（SHA-256，同时见交付归档与 `payload.sha256`/相邻 `.sha256`）：`dist/katanpro-linux-x64` `a9938755499298f4e2e720dd74abc512fc7272df2c1c134b06218ab3867f32c5`；`index.html`（client 与 release 内同名文件相同）`8c7f2153b3fafb6a2bb43064fb4c08086ffabbb98d06f3c24941eadb816fa9dd`；入口 JS `index-u2GiJ45g.js` `8af92c28c32ff8e39b1c9545dbb29d1d2d4cb70ae2adf16628e37328a2252f6d`；`index-L9AtfjBw.css` `235a7efdbbe70ecf0d62229e451440ccd5c90546d4494a9ee9d327adb16201c6`；`game-BPtqnJx2.js` `a728bca1dd110356a1c3b7d07ea3110af6322290434002259fa87a1c8964ae30`；`board-LnThaYj7.js` `8e43027ad99b60cd26ba5ac0c4fb639388758c5163346190523eed99400d5f3f`。
- `dist/client` 46 个文件（含 `assets/ui/` 18 个 WebP 共 1698376 字节、地形/资源/海岸层素材）与 `katanpro-release/dist/client` 46 个文件逐一哈希一致（`metrics.json` → `release_dist_client.matches_client_files: true`）。
- 性能/内存/响应/并发类指标（点击→`aria-pressed` 下一帧延迟、JS 堆、监听器、CPU/帧间隔、首屏网络计时）**未测**，不据此评价性能或“轻量化”收益。

### 6.1 页面节点稳定性（8.1 节点指标，实测）

- 方法：`artifacts/verification/phase4/t9-scripts/measure-nodes.mjs`（由 T4 脚本适配：被删除的 `pickMode` 全局改为读取只读适配 `window.katanBoard.mode`）：真实 `server.js` + headless Chrome 156 / CDP 1440×960。先真实建房（`low` 规则机器人）并用真实会话 socket 完成摆放进入 play；再通过真实 `ws.onmessage` 状态路径安装冻结的 `test/fixtures/phase4/play-human.json` 快照（保留本局 `id`/`startedAt`/`serverNow`/`timers`，本人回合、已掷 3+5=8、`rolled:true`、`eventPending:false`，为可建道路把本人手牌改为 wood4/brick4 并写入 7 个合法道路目标）。对页头 `header.game-header`、`#log`、`.logbox`、`#bankBar`、`#badgeBar`、`#diceStats`、`#actionbar`、`#side`、`#turnBanner`、`#playerCards`、`#mobileInfoBtn`、`#gameDuration`、`#turnTimer` 挂 `MutationObserver({childList:true, subtree:true, characterData:true, attributes:true})`；用 `Input.dispatchMouseEvent` 真实点击 `#actionbar [data-build=road]` 进入/退出道路模式 50 轮，共 100 次真实点击，每轮等待 rAF 后确认 `aria-pressed`（进入 `true`、退出 `false`）并记录 `window.katanBoard.mode`（`'road'` ↔ `null`）。结果：`node-stability.json`、`logs/measure-nodes.log`（`browserErrors: []`，100 次点击全部生效）。
- 结果（50 轮期间累计）：

| 区域 | 子节点增/删 | 文本节点变更 | 属性变更 | 说明（对比 T4） |
|---|---:|---:|---:|---|
| 页头 `header.game-header` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 日志 `#log`、`.logbox` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 银行 `#bankBar` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 徽章 `#badgeBar` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 骰子统计 `#diceStats` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 侧栏 `#side`、玩家卡 `#playerCards`、移动按钮、横幅 `#turnBanner` | 0 / 0 | 0 | 0 | 未被重建（同 T4） |
| 操作栏 `#actionbar`（Vue `ActionBar`） | **0 / 0** | 0 | 280 | 仅按钮属性（`aria-pressed`/`class`）就地更新；T4 为 1500 增/1500 删 + 2800 属性 |
| `#turnTimer` | 0 / 0 | 0 | 0 | 节点同一；测量期间无秒数变化 |
| `#gameDuration` | 4 / 4 | 0 | 0 | 每整秒替换数值文本节点（T4 为 5/5；非结构重建） |

- 结论：在固定场景下 50 轮道路选择切换不再新增/删除任何页头、日志、银行、徽章、统计、侧栏、玩家卡、横幅、计时器或操作栏子节点；操作栏由 Vue 就地更新属性。此为单次固定场景测量，不构成性能/内存结论。
- 未测：点击→`aria-pressed` 下一帧延迟（≥5 轮中位数/P95）、JS 堆、节点/监听器计数随时间、CPU/帧间隔、首屏网络耗时；可选扩展（静止/机器人对局/19·37·73 格棋盘拖动 CPU 与帧间隔）未做。

## 7. 证据与产物位置

- 矩阵证据目录（ignored，不入库）：`artifacts/verification/phase4/t9/final/20261228T051512Z-pLK0Ul/`
  - `environment.txt`（HEAD `dcdf135…`、分支、Node/npm/Chrome、锁文件哈希）、`source.sha256`（228 个跟踪文件）、`checks.tsv`、`logs/{typecheck,test,test:ui,test:timer-ui,test:interaction-ui,measure-nodes}.log`；`screenshots/` 共 101 张；
  - `screenshots/test:ui/artifacts/ui` 58、`screenshots/test:ui/artifacts/settlement-ui` 5、`screenshots/test:timer-ui/artifacts/ui` 17、`screenshots/interaction` 21（共 101 张）。
- 产品相同的 `a5362a7` 构建测量与场景清单归档：`artifacts/verification/phase4/t9/20261228T050041Z-QRh2Ie/`（`metrics.json` 体积/哈希/清单、`node-stability.json`、`logs/measure-nodes.log`、`scenarios.tsv`、`actions.json`、`issues.md`）。`dcdf135` 仅改动 `test/interaction-ui.mjs` 的等待，产品文件与该构建逐字节一致；最终矩阵重建产物的两个哈希与 `a5362a7` 相同。
- 首次失败证据（保留）：`artifacts/verification/phase4/t9/20261228T042751Z-aSEc7K/`（`test:interaction-ui` 退出 1，其余 4 步退出 0）；同提交三次重跑：`retry1-20261228T043322Z`、`retry2-20261228T045750Z`、`retry3-20261228T045853Z`（均退出 0）。
- 交付产物归档：`artifacts/phase4-delivery/dcdf1356dedf89a0f1a70890e4ed0e769c344ad6/20261228T051959Z-fiKphz/`，含 `katanpro-linux-x64`、`client/`（46）、`katanpro-release/`（65，安装前最小包）、`logs/`（10）、`checks.tsv`、`environment.txt`、`file-list.txt`、`payload.sha256`（177 项，`sha256sum --check` 全部 OK）、`sha256-check.log`、`manifest.sha256`（127 项，`sha256sum --check` 全部 OK）、同级 `../20261228T051959Z-fiKphz.sha256`（127 项，全部 OK）。
- 脚本（被忽略）：`artifacts/verification/phase4/t9-scripts/{t9-matrix.sh,run-delivery.sh,measure_gzip.py,measure-nodes.mjs,write_evidence.py,matrix2.out,delivery.out}`。
- 证据文件哈希（SHA-256，最终矩阵 `dcdf135`）：`checks.tsv` `68ce71196c85cc67fa2cde3aafb65f75f37f9fd3f006ec3bbb4612807a7147cb`；`environment.txt` `a6b5dc09b921f6a0e80873106ee3d233e428e7ad2684cf4f82eeb64521847c47`；`source.sha256` `8d17dcfd794e1f085be82e077178f96dc3d56c9fb6f94df73fec7eaf71a5ac44`；`logs/typecheck.log` `1ec40eed55c373b88a23b54182fe07fca5b11b7b19cb8ee4c04f36c52d78a422`；`logs/test.log` `b9a48deb1102de185d31d73d69813c235c1b1a611e216cc2b488be19aacc89a0`；`logs/test:ui.log` `3fa263d04f12a850a2a9def4ee8bc6f334bb56d0ac0c53eb764bea43a9050fd4`；`logs/test:timer-ui.log` `1f60a608e64addc9aba2af0d048a53c53b81f5cfcfed794be5b99fc70e646fa2`；`logs/test:interaction-ui.log` `27b892eedd0937cd3d332c3c77b299f558c935929158e22b321679f039a69f86`。测量归档（`a5362a7` 产品构建）：`metrics.json` `3a1af583eaa3225acbf316870212ae2dd5ceaaec9e4453ea097f4b892e4a1aa8`；`node-stability.json` `317ab9a3c798753761305b9c7531b8f17a2a82e58be76732b9eaf75e594fa101`；`logs/measure-nodes.log` `2d1483ef653d4d05a1e4fc5037b8fa4e099bc427c28ceb10f364676e22fc5c98`；`scenarios.tsv` `7df9f21a16c9c52de15f651543b2b4ed6cfb81f9580629119213a16cffede2b9`；`actions.json` `4368fc740f4e8d16c5062ee8595fe07dd83933db4d0e479d38955699a82825e3`；`issues.md` `6585e952e3a22a2804765aebaceb33dc488246f597184e2716ebec294b30bcb0`。交付产物：SEA `a9938755…7f32c5`、`index.html` `8c7f2153…fa9dd`（见 §5/§6）。

## 8. 稳定目录未改动与“未合并、未发布”

- `/data01/shenxf/KaTan-Max` 在 T9 开始与结束时均为：分支 `refactor/vue-lightweight`，HEAD `332fa27290791a5ab977e3a56dad30592fe6f10b`，`git status --short` 仅既存未跟踪 `docs/superpowers/plans/2026-12-27-phase4-worktree.md`，`git ls-files -s` 哈希 `253d557a…bd57f`，`.git/index` `3589ba83…0a29`，`dist/client/index.html` `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`（在线入口哈希）。稳定服务进程未被重启或停止，未向其目录写入任何文件。
- **未合并（`refactor/phase4` 停留在 `dcdf135` + 文档提交），未发布**：未更新线上 `dist/client`、未替换入口 HTML、未重启服务、未推送远端。`docs/PHASE4_VALIDATION.md` 的存在不构成发布记录。

## 9. 限制、失败复现与未测项

- 仅 Linux x64 本机构建/运行；macOS/其他平台的 SEA 与发布目录未验证。远端 GitHub Actions CI 未在本会话触发；本地与本机 CI 脚本（`.github/workflows/ci.yml`）命令一致：`npm run typecheck` → `npm test` → `npm run test:ui` → `npm run test:timer-ui` → `npm run test:interaction-ui` → `npm run build` + SEA 冒烟 → `scripts/release.mjs` + `npm ci --omit=dev --prefix dist/katanpro-release` + release 冒烟；`test/*.test.js` 通配覆盖全部 28 个 Node 测试文件，`frontend-startup-ui.mjs` 由 `interaction-ui.mjs` 与 `ui-smoke.mjs` 导入，**无需新增 CI 命令**。本地（含 `CHROME_BIN` 查找 `/usr/bin/google-chrome`、`/usr/bin/chromium`）与远端 `ubuntu-latest` 的差异未在本会话验证远端。
- **首次矩阵 `test:interaction-ui` 失败（退出 1）**：`test/interaction-ui.mjs:2245` 断言 `disconnect restores focus to the visible settlement restart entry` 实际为 `resultSheet`（应 `resultRestart`），位于 T8 新增的场景 15。发生在主机高负载（load average ~12–16、200+ 遗留 chrome/陈旧测试进程）时；同一提交随后三次 `test:interaction-ui` 重跑与完整矩阵重跑均通过（4 次通过 / 5 次运行）。判定为高负载下 T8 场景 15 焦点断言的时序敏感（flaky），**不是产品回归**；已在 `dcdf135` 加固测试（等待 `resultSheet` 首次聚焦后再触发断线恢复），两次独立重跑及最终矩阵全部通过；未删除或放宽断言，失败日志保留在 `20261228T042751Z-aSEc7K/`。
- 浏览器回归均为单浏览器（单 CDP 页面）夹具/协议驱动路径：交易/发展卡/强制动作多数状态由 `ws.onmessage` 快照安装；节点稳定性测量同样是单次固定场景脚本，不等同两名真人经完整网络的端到端会话。
- 未测量：点击到 `aria-pressed` 下一帧延迟分布（≥5 轮中位数/P95）、JS 堆/节点/监听器计数随时间、CPU/帧间隔、首屏网络耗时与真实 gzip 传输量；`terrainDrawMs` 仅为既有 smoke 的小样本记录。
- 发布目录 `npm ci` 的 `1 high severity vulnerability` 为既有锁文件依赖提示，未升级、未细分审计；`ws` 仍为唯一直接生产依赖。
- 可选扩展（机器人对局/多棋盘拖动 CPU、帧间隔对比）未做。
- 回退：若后续合并候选出现问题，起点为完整受测提交 `dcdf1356dedf89a0f1a70890e4ed0e769c344ad6`（产品同 `a5362a7`；可 `git revert` 逆序 T9…T1 提交）；因未发布，线上无需回退。

## 10. 场景、操作消息与问题清单（交付清单 8.3）

见本目录 `scenarios.tsv`、`actions.json`、`issues.md`（被忽略证据，不入库）。摘要：H01—H09、A01—A10 全部通过（`scenarios.tsv` 逐项列出步骤/预期/实测/证据）；`interaction-ui` 16 场景、`ui-smoke` 26 项与 `settlement-ui` 23 项 featureChecks 全部通过；未删除或放宽既有断言（T9 仅把测试中的 `window.act` 调用替换为 `window.submitGameAction` 并删除已退出全局的断言项）。`actions.json` 中的“动作类”记录标注了 `window.submitGameAction`/`katanBridge.send` 桩、holding gate 或真实会话 socket 的层次。
