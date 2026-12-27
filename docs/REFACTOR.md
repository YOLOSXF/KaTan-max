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
| `frontend/components/game/ActionTimer.vue`、`HandTray.vue` | 计时牌与发展卡入口、手牌的资源/卡牌展示（页头计时牌由经典横幅保持容器、Vue 实例挂载牌面） |
| `frontend/bridge/legacy.ts`、`bridge/actions.ts` | TS 模块与剩余经典脚本的有限兼容接口；动作只转发到既有单一 `act` 门闩 |
| `frontend/legacy/game.js` | 保留的骰子/资源动画、操作栏/日志/页头/侧栏 HTML、对局时长文本、建造预览与经典动作门闩；弹窗只余开窗/关闭/强制渲染的薄转发，并保留无弹窗时取消棋盘选择的 Escape |
| `frontend/legacy/board.js` | 保留的 Canvas、海岸、缩放、点击与触摸；颜色仅在显示时转换；不读写任何 Vue 弹窗节点 |
| `server.js`、`server/static.js` | 原有联机服务、编译产物、缓存、gzip 和 SEA 回退 |
| `game/`、`bot.js`、`bots/`、`config.js` | 原有权威规则、地图、AI、配置，保持实现不变 |

## 通信与状态

```text
服务端按玩家/观众视角序列化
 -> session.ts / messages.ts
 -> bridge/legacy.ts 在动画钩子之间发布一次快照
 -> state/game.ts
      -> Vue 玩家卡片 / 手牌 / 计时牌 / 结算
      -> Vue 普通弹窗（DialogHost：#modal/#modalCard）与交易提案层
      -> 保留的棋盘、动作栏、日志与骰子/资源动画
```

通信模块拥有连接和重连，不依赖某个面板是否挂载。旧连接的消息、打开/关闭回调和失效重试不能修改新连接。玩家与观众分别保存凭据。每次连接独立记录是否入房：入房后的普通操作错误只提示，之后仍能断线重连；入房拒绝或 `4001` 重复标签页接管会停止自动重试。

状态模块只保存一份服务器快照。真实资源、颜色和其他字段不为显示而改写。资源动画使用独立的待到账计数，显示数量为最新真实数量减去仍在飞行的数量；同次掷骰后的状态更新、取消、新局和观战分别处理。显示颜色通过 `playerColor()` 转换。

类型描述已有服务端投影。消息解析检查封装和立即使用的关键结构，并非完整嵌套模式验证。服务端继续负责动作合法性、隐藏手牌过滤和结果计算。

## Vue 所有权

Vue 管理大厅、`#playerCards`、`#handTray`（含手牌与发展卡入口）、`#turnTimer`/`#tradeTimer`/`#offerDialogTimer` 计时牌、`#result` 结算，以及全部普通弹窗：`DialogHost.vue` 经 `#vueModalHost` 挂载，渲染 `#modal` 遮罩与 `#modalCard`（原 id，无第二张卡），由它处理背景点击、Tab/Escape 与焦点返回；`TradeOfferDialog.vue`/`TradeOfferBar.vue` 拥有 `#offerDialog`/`#offerDialogCard`/`#offerBar`。旧代码不再保留弹窗、交易提案、玩家卡片、手牌或结算的备用 HTML 渲染器与旧监听。`game.inert` 只由结算生命周期设置和清除，普通弹窗关闭不会改动它；结算或强制任务在顶层时，普通弹窗和棋盘 Escape 都不会越过它。资源飞行可以测量目标和播放动画，但不改写 Vue 管理的计数文本。组件共享 Vue ref/shallowRef，没有新增状态库。

真实游戏状态与结算开关、展开项、重开等待分开。结算使用服务端冠军、名次、得分构成，保留 game.inert、Escape/Tab、焦点返回和每局只自动打开一次的行为。

`S`、`currentRoom` 是状态模块的转发属性；`ws`、`myToken` 等只读属性转发到通信模块，`send()` 只转发命令。`window.katanDialogs` 只转发到弹窗控制器，经典开窗入口（操作栏的交易按钮、手牌入口、结算按钮及既有测试桩调用的 `openTrade/closeModal/renderModals` 等）都是薄转发，没有第二份权威状态或网络实现。经典脚本通过 Vite `?url` 输出并按序加载，先 `game.js` 后 `board.js`；两者及模块初始化都不读写 `#modal`/`#modalCard`（节点由 DialogHost 挂载时创建），恢复连接发生在界面和棋盘初始化之后。剩余经典模块是 Canvas 棋盘、骰子/资源飞行动画、操作栏/建造确认/日志/HUD HTML、对局时长文本与单一动作门闩。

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

交易、发展卡、弃牌/抢牌、帮助与结算弹窗、计时牌均已迁移到 Vue（第三阶段 T2–T7；T1 的临时双 card 已由 T7 收敛为单一 `#modal`/`#modalCard`）。仍需保留的经典部分是日志、操作栏/建造确认/HUD（含页头、银行栏、徽章、Bot 进度与统计）、掷骰与资源动画、动作门闩 `act` 和 Canvas；后续可继续迁移日志与操作栏并整理样式，Canvas 可继续保持原生实现。房间仍在内存中，重启清空，本轮不新增数据库或服务。

第一阶段历史验证见 `docs/VALIDATION.md`；第二阶段实际验证、体积和交付记录见 `docs/PHASE2_VALIDATION.md`；第三阶段整体验收（T0—T8、实测命令与数量、同口径体积、限制、源码哈希与回退清单）见 [docs/PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)；完成过程与 T1 历史见 [docs/PHASE3_T1_VALIDATION.md](PHASE3_T1_VALIDATION.md) 与 [docs/PHASE3_REFACTOR_PLAN.md](PHASE3_REFACTOR_PLAN.md)。CI 在既有类型检查、Node、主浏览器和计时回归之后运行 `npm run test:interaction-ui`（先构建再执行交互脚本）。第三阶段在隔离副本验收，原始日志、截图和尺寸证据保存在 `artifacts/verification/phase3/` 与 `artifacts/phase3-ui/`（不入库）；线上服务、旧编译资源与原目录未被这些验证改动。
