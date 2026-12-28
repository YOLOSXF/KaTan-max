# KaTan-Max 渐进式重构说明

本目录是原项目的独立副本。第一阶段引入 Vue、TypeScript、Vite 和轻量发布流程；第二阶段拆出了通信与状态，并将玩家卡片、手牌和结算迁移到 Vue。生产保持一个 Node.js + ws 进程，规则、地图和 AI 实现不变。

## 当前边界

| 模块 | 责任 |
|---|---|
| `frontend/transport/session.ts` | 唯一的 WebSocket、身份、玩家/观众凭据、重连与销毁 |
| `frontend/transport/messages.ts` | 消息解析和关键结构检查 |
| `frontend/types/protocol.ts`、`types/game.ts` | 既有消息、动作、按视角序列化的游戏状态类型 |
| `frontend/state/game.ts` | 唯一游戏快照、房间、连接、Bot 进度及独立的资源动画显示计数 |
| `frontend/state/lobby.ts` | 大厅列表、AI 目录与回退状态，复用 game.ts 的房间引用 |
| `frontend/App.vue`、`components/LobbyView.vue`、`RoomView.vue` | 大厅、建房、加入、观战、席位和设置 |
| `frontend/components/game/PlayerPanel.vue` | 当前行动者置顶、玩家卡片、徽标、统计、分数条与重排动画 |
| `frontend/components/game/HandTray.vue` | 自己的资源、发展卡入口、观战提示、图片回退和悬停 |
| `frontend/components/game/SettlementView.vue`、`ResultTrophy.vue` | Vue 结算界面和原版 SVG 奖杯 |
| `frontend/state/settlement.ts` | 结算开关、每局自动打开、展开项、重开等待及焦点管理 |
| `frontend/state/clock.ts` | 唯一显示 tick：快照锚定的服务端时间、倒计时与对局时长计算 |
| `frontend/state/dialogs.ts` | 普通弹窗的单一控制器（类型、优先级、强制任务、结算互斥）；不生成 DOM |
| `frontend/state/trade.ts`、`development.ts`、`forced-actions.ts` | 交易编辑/提案生命周期、发展卡与资源选择、弃牌/抢牌选择与提交校验 |
| `frontend/components/game/dialogs/DialogHost.vue` | 唯一的普通弹窗 DOM 所有者：渲染 `#modal` 遮罩与 `#modalCard`（挂载于 `#vueModalHost`），拥有背景点击、Tab/Escape 与焦点返回 |
| 同目录 `TradeComposer`、`TradeOfferDialog`、`TradeOfferBar`、`DevelopmentCardsDialog`、`YearOfPlentyDialog`、`MonopolyDialog`、`DiscardDialog`、`StealDialog`、`HelpDialog` | 交易、提案/收起栏、发展卡、弃牌、抢牌、帮助的全部 Vue 模板；`#modalCard`、`#offerDialogCard`、`#offerBar` 归 Vue 独占 |
| `frontend/components/game/ActionTimer.vue`、`GameHeader.vue`、`TurnBanner.vue`、`GameDuration.vue` | 页头（房间号、连接文案、按钮）、回合横幅与稳定 `#turnTimer`、对局时长（直接读共享时钟）；横幅内计时牌为组件子节点，不再有宿主 WeakMap |
| `frontend/state/hud.ts`、`components/game/GameSidebar.vue`、`AchievementBar.vue`、`BankBar.vue`、`DiceStats.vue`、`MobileInfoButton.vue` | 侧栏标题/目标、徽章、银行库存、骰子统计与移动信息开关；`statsOpen`/`infoOpen` 各只有一处写入 |
| `frontend/components/game/GameLog.vue`、`BotProgress.vue` | 键控日志行、牌堆余量、机器人进度；滚动锚点自恢复（`#log` 的 `position:relative; overflow-anchor:none`） |
| `frontend/state/actions.ts`、`actionAvailability.ts`、`bridge/actions.ts` | **唯一动作等待与提交门闩**（`createActionGate`：pending 前置拒绝、成功只代表交给连接、不自动重试；`installActionGate` 接 `session.send`）；集中式操作可用性与禁用原因（`availability`）；`bridge/actions.ts` 仅转发 `submitGameAction`，无第二份 pending |
| `frontend/state/boardSelection.ts`、`bridge/board.ts` | **唯一棋盘选择状态**（模式、待确认目标、从最新快照计算动作与失效复核）；`bridge/board.ts` 暴露只读快照与 `choose/confirm/cancelPending/clear/reconcile` 给经典棋盘与夹具 |
| `frontend/state/gameView.ts`、`components/game/ActionBar.vue`、`BuildButton.vue`、`BuildPreview.vue`、`buildPreview.ts`、`BuildConfirmHost.vue`、`GameHint.vue`、`buildArt.ts`、`dockHover.ts` | 操作栏四种分支（结束/摆放/观战/正常）、建造按钮与成本卡预览（140 ms 悬停/键盘、480 ms 触屏长按、10 px 移动取消、700 ms 合成点击抑制）、触屏确认条（读同一选择实例）、提示优先级；底栏与结算共用 `settlement.restartPending` |
| `frontend/bridge/legacy.ts`、`bridge/board.ts`、`bridge/actions.ts` | TS 模块与剩余经典脚本的有限兼容接口；快照按 `beforeSnapshot → recordClockSnapshot → setSnapshot → afterSnapshot` 单次发布；动作只经唯一 typed gate |
| `frontend/legacy/game.js` | 保留的骰子/资源飞行动画、`syncDiceStatic` 骰面、棋盘 Escape 兜底、经典弹窗薄转发、资源动画测量；**不再持有操作栏/日志/页头/侧栏 HTML、计时文本、建造预览或全局 `act/togglePick/confirmBoardAction/cancelBoardAction`** |
| `frontend/legacy/board.js` | 保留的 Canvas 绘制、海岸、缩放平移、点击/触摸命中与手势；目标与确认动作改由 `window.katanBoard`（`state/boardSelection`）提供；不读写任何 Vue 弹窗节点 |
| `server.js`、`server/static.js` | 原有联机服务、编译产物、缓存、gzip 和 SEA 回退 |
| `game/`、`bot.js`、`bots/`、`config.js` | 原有权威规则、地图、AI、配置，保持实现不变 |

## 通信与状态

```text
服务端按玩家/观众视角序列化
 -> session.ts / messages.ts
 -> bridge/legacy.ts 在动画钩子之间发布一次快照（beforeSnapshot → recordClockSnapshot → setSnapshot → afterSnapshot）
 -> state/game.ts（唯一快照）+ state/clock.ts（共享时钟）
      -> 页头/回合横幅/计时牌/时长、侧栏/银行/统计、日志/机器人进度、玩家卡片/手牌/结算
      -> Vue 普通弹窗（DialogHost：#modal/#modalCard）与交易提案层
      -> 操作栏/建造按钮/确认条/提示（读 state/actions、actionAvailability、boardSelection、gameView）
      -> 保留的 Canvas 棋盘（读 window.katanBoard 的只读快照与目标函数）与骰子/资源动画
用户交互 -> availability 复核 -> state/actions 唯一 gate -> session.send -> 服务端
```

通信模块拥有连接和重连，不依赖某个面板是否挂载。旧连接的消息、打开/关闭回调和失效重试不能修改新连接。玩家与观众分别保存凭据。每次连接独立记录是否入房：入房后的普通操作错误只提示，之后仍能断线重连；入房拒绝或 `4001` 重复标签页接管会停止自动重试。

状态模块只保存一份服务器快照。真实资源、颜色和其他字段不为显示而改写。资源动画使用独立的待到账计数，显示数量为最新真实数量减去仍在飞行的数量；同次掷骰后的状态更新、取消、新局和观战分别处理。显示颜色通过 `playerColor()` 转换。

类型描述已有服务端投影。消息解析检查封装和立即使用的关键结构，并非完整嵌套模式验证。服务端继续负责动作合法性、隐藏手牌过滤和结果计算。

## Vue 所有权

Vue 管理大厅、`#playerCards`、`#handTray`（含手牌与发展卡入口）、`#turnTimer`/`#tradeTimer`/`#offerDialogTimer` 计时牌、`#result` 结算，以及全部普通弹窗：`DialogHost.vue` 经 `#vueModalHost` 挂载，渲染 `#modal` 遮罩与 `#modalCard`（原 id，无第二张卡），由它处理背景点击、Tab/Escape 与焦点返回；`TradeOfferDialog.vue`/`TradeOfferBar.vue` 拥有 `#offerDialog`/`#offerDialogCard`/`#offerBar`。第四阶段继续把 `header.game-header`、`#boardCaptionHost`（`#boardSubtitle`/`#gameDuration`）、`#sidebarHeadingHost`、`#logBox`、`#mobileInfoBtnHost`、`#actionbar`、`#buildConfirm`、`#hint` 交给 Vue，`GameSidebar` 以 Teleport 写入 `#badgeBar`/`#bankBar`/`#diceStats` 的固定宿主。旧代码不再保留弹窗、交易提案、玩家卡片、手牌、结算、页头、侧栏、日志、操作栏或建造确认的备用 HTML 渲染器与旧监听。`game.inert` 只由结算生命周期设置和清除，普通弹窗关闭不会改动它；结算或强制任务在顶层时，普通弹窗和棋盘 Escape 都不会越过它。资源飞行可以测量目标和播放动画，但不改写 Vue 管理的计数文本。组件共享 Vue ref/shallowRef，没有新增状态库。

真实游戏状态与结算开关、展开项、重开等待分开。结算使用服务端冠军、名次、得分构成，保留 game.inert、Escape/Tab、焦点返回和每局只自动打开一次的行为。

`S`、`currentRoom` 是状态模块的转发属性；`ws`、`myToken` 等只读属性转发到通信模块，`send()` 只转发命令。`window.katanDialogs` 只转发到弹窗控制器，`window.katanBoard` 只转发到选择模块（只读 `mode/pending` 与 `targets/blockedSettlementTargets/toggle/choose/confirm/cancelPending/clear/reconcile`），经典开窗入口（夹具使用的 `openCards/openYear/openMono/openTrade/closeModal/renderModals`）都是薄转发，没有第二份权威状态或网络实现；`window.submitGameAction` 指向唯一 typed gate。经典脚本通过 Vite `?url` 输出并按序加载，先 `game.js` 后 `board.js`；两者及模块初始化都不读写 `#modal`/`#modalCard`（节点由 DialogHost 挂载时创建），恢复连接发生在界面和棋盘初始化之后。**剩余经典职责**：`legacy/game.js` 的骰子/资源飞行动画、`syncDiceStatic`、棋盘 Escape 兜底（无弹窗/结算时清选择）、弹窗薄转发与 `window.katanPresentation` 快照钩子；`legacy/board.js` 的 Canvas 绘制、海岸、缩放/平移/双指、命中与触摸手势、强盗移动与高亮。T9 已删除 `window.act/togglePick/confirmBoardAction/cancelBoardAction/explainUnavailable/isBuildLongPressClick` 与旧 `actionPending` 名；保留的最小适配、调用方与撤除条件见 `docs/PHASE4_VALIDATION.md` §4。

新增 TS/SFC 执行严格类型检查。剩余经典 JavaScript 不属于全量 TS 检查范围，本轮并非整个前端的完全重写。

## 构建、开发与部署

```bash
npm ci
npm run typecheck
npm run build:client
npm start
```

构建要求 Node.js >=22.12，推荐 24；运行已构建的源码发布包按项目声明要求 Node.js >=22。页面、HTTP API 与 `/ws` 同源，由一个 Node 服务提供。Vue 已编入浏览器产物，目标机器 `npm ci --omit=dev` 仅安装 ws。

可选热更新：先运行 Node，再在另一终端运行 `npm run dev:client`，Vite 代理 `/api` 和 `/ws` 到 `127.0.0.1:${PORT || 8787}`。Linux 主机若耗尽 inotify 配额，可用 `CHOKIDAR_USEPOLLING=1 npm run dev:client` 回退到开发轮询。

- `npm run release`：生成 `dist/katanpro-release/`，按明确清单排除设计源文件、测试和真实密钥，包含运行包专用 README。
- `npm run build`：类型检查、前端构建和 SEA 打包，输出 `dist/katanpro-<platform>-<arch>`，临时文件位于 `dist/sea/`。
- SEA 包含完整 Node 运行时；追求分发体积时优先选最小运行目录。

HTML 不缓存；带 hash 的脚本和样式长期缓存；稳定路径图片通过 ETag 重新验证；较大文本可协商 gzip，压缩缓存有容量限制。

本轮在隔离副本验证。后端未变时，先发布新静态资源、最后原子替换 HTML，保留上一版本的 hash 文件供旧客户端继续加载，不必重启或清空房间。正式部署见 `DEPLOY.md`。

## 验证与剩余范围

```bash
npm run typecheck
node --test test/frontend-interactions.test.js test/frontend-session.test.js test/frontend-development.test.js test/frontend-forced.test.js
npm test
npm run test:ui
npm run test:timer-ui
npm run test:interaction-ui
npm run build
node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64
npm run release
npm ci --omit=dev --prefix dist/katanpro-release
npm ls --omit=dev --prefix dist/katanpro-release
node scripts/smoke-deployment.mjs release dist/katanpro-release
```

测试使用本地模型模拟器，不请求真实模型。新测试覆盖身份、重连、旧连接、入房与操作错误、异常消息、销毁、真实资源与动画数量分离，以及 Vue 同局更新时关键节点稳定。旧交互、焦点、隐私、动画、样式和视口断言仍保留；测试更新状态后等待 Vue 完成实际布局再测量和滚动。

交易、发展卡、弃牌/抢牌、帮助与结算弹窗、计时牌均已迁移到 Vue（第三阶段 T2–T7；T1 的临时双 card 已由 T7 收敛为单一 `#modal`/`#modalCard`）。第四阶段 T1–T9 又把页头/回合横幅/时长、侧栏标题/徽章/银行/骰子统计、日志/牌堆/机器人进度、操作栏/建造预览/确认条/提示迁到 Vue，并把动作等待与提交、操作可用性、棋盘选择拆成类型化单一状态（`state/actions.ts`、`actionAvailability.ts`、`boardSelection.ts`、`gameView.ts`）；T9 已清理旧入口。仍需保留的经典部分只有 Canvas 棋盘（视口/命中/手势/绘制）、骰子与资源飞行动画、`syncDiceStatic`、棋盘 Escape 兜底与弹窗薄转发；后续可继续把这些动画/棋盘迁入组件树并整理样式。房间仍在内存中，重启清空，本轮不新增数据库或服务。

初始摆放由 `state/game.ts` 的 `activeSeat` 读取 `legal.setupPlayer`。普通回合读取 `current`。确认与快照刷新共同校验行动人和目标。触摸选择由 `main.ts` 监听模式和待确认目标后请求下一帧重绘，减少动态效果时仍会更新。

第一阶段历史验证见 `docs/VALIDATION.md`；第二阶段实际验证、体积和交付记录见 `docs/PHASE2_VALIDATION.md`；第三阶段整体验收（T0—T8、实测命令与数量、同口径体积、限制、源码哈希与回退清单）见 [docs/PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)；完成过程与 T1 历史见 [docs/PHASE3_T1_VALIDATION.md](PHASE3_T1_VALIDATION.md) 与 [docs/PHASE3_REFACTOR_PLAN.md](PHASE3_REFACTOR_PLAN.md)。**第四阶段**：T0 基线与场景矩阵见 [docs/PHASE4_BASELINE.md](PHASE4_BASELINE.md)，阶段 A（T4）验收见 [docs/PHASE4_A_VALIDATION.md](PHASE4_A_VALIDATION.md)，最终验收（T9，受测提交 `a34aae0`，H01–H09/A01–A10 实测、冻结范围、保留适配、同口径体积、两种产物哈希、限制）见 [docs/PHASE4_VALIDATION.md](PHASE4_VALIDATION.md)；计划与任务状态见 [docs/superpowers/plans/2026-12-27-phase4-worktree.md](superpowers/plans/2026-12-27-phase4-worktree.md)。CI 在既有类型检查、Node、主浏览器和计时回归之后运行 `npm run test:interaction-ui`（先构建再执行交互脚本），再构建并冒烟两种产物。第三、四阶段在隔离副本验收，原始日志、截图和尺寸证据保存在 `artifacts/verification/phase3/`、`artifacts/phase3-ui/`、`artifacts/verification/phase4/` 与 `artifacts/phase4-delivery/`（不入库）；线上服务、旧编译资源与原目录未被这些验证改动。**第四阶段未合并、未发布。**
