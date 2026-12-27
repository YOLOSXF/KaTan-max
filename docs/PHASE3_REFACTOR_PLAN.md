# 第三阶段重构计划：类型化交互与 Vue 弹窗

> **执行说明：** 使用 `executing-plans` 技能逐项实施、验证和交付；本计划不要求并行代理。当前进展（2026-12-27 UTC）：T0—T8 全部完成并在隔离副本验收，整体验收、实测口径、限制与证据见 [PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)。历史分步记录：[PHASE3_T1_VALIDATION.md](PHASE3_T1_VALIDATION.md)（当时停在 T1）；[PHASE2_VALIDATION.md](PHASE2_VALIDATION.md)（对比基线）。

**状态：** T0—T8 已完成（分支 `phase3-continuation`，实现基线 `6ec900d`，最终验收与文档见 [PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)）。实施与验收均在隔离副本；现有服务、原目录和线上 `dist/client` 未改动，发布/切换是后续独立动作。

**编制日期：** 2026-12-26 UTC。

**代码基线：** `/data01/shenxf/KaTan-Max`，分支 `refactor/vue-lightweight`，提交 `1e45089d9df5cfa970587332bfd4e8d14fe7f7d1`。实施开始时重新检查 HEAD、工作区及运行服务，记录新增差异，保护其他未提交工作。

**目标：** 将交易、发展卡、弃牌和抢牌等交互迁移到 Vue 3 + TypeScript，明确弹窗、草稿、计时和动作发送的责任，同时保留所有既有功能、规则、隐私与单服务部署方式。

**架构：** 继续使用 `state/game.ts` 中唯一的服务器快照和现有 session。新增小型交互控制器、共享显示时钟和 Vue 弹窗；旧操作栏与 Canvas 通过有限适配器调用这些能力。UI 状态与服务器状态分离，不引入第二套规则或网络实现。

**技术栈：** 已安装的 Vue 3、TypeScript、Vite、esbuild、Node.js `node:test` 和 Chrome/CDP（浏览器调试协议）。不新增生产依赖或测试框架。

## 1. 本阶段范围与取舍

| 路线 | 收益与局限 | 安排 |
|---|---|---|
| 优先迁移交互弹窗 | 消除剩余大块 HTML 字符串、内联事件和临时全局变量；主要风险是共享 DOM、焦点、交易生命周期与断线恢复 | 本阶段采用，分步骤交付 |
| 优先将 Canvas 全面改为 TS | 有利于绘图类型与接口维护，但涉及几何、缩放、手势及动画，不能从现有证据推断会提速 | 后续独立阶段评估 |
| 优先拆分后端 | 有利于服务器职责整理，但不能完成当前交互迁移，还会扩大协议与房间生命周期的回归范围 | 后续独立阶段评估 |

本阶段包括：弹窗调度、交易编辑与提案、发展卡、弃牌、抢牌、玩法帮助、共享倒计时，以及必要的桥接和清理。

本阶段不包括：完整操作栏、建造确认、页头、银行栏、徽章、日志、Bot 进度和统计面板的 Vue 迁移；Canvas/骰子/资源飞行动画重写；后端拆分；全局样式重排；数据库、账号、容器编排或新玩法。保留这些模块的必要兼容接口，不以“移除所有 window 属性”作为本阶段目标。

## 2. 全局约束

- 只在隔离副本（如 `/tmp/katan-phase3-*`）实施、构建和测试，不覆盖正在服务的 `dist/client`；交付回写由主控单独核对并执行；原 `/data01/shenxf/KaTan` 保持不变。
- `game/`、`bots/`、`bot.js`、`config.js` 保持逐字节不变。服务端动作合法性、隐藏信息投影、得分与结算继续由现有引擎决定。
- `server.js`、`server/static.js`、现有消息协议与配置含义保持不变。第三阶段不依赖任何服务器改造。
- 生产仍是一个 Node.js + ws 服务，生产依赖仅 `ws`；不加入 Router、Pinia、UI 组件库、数据库或新测试依赖。包清单仅在接入测试命令确有需要时调整 scripts，依赖项与锁文件不变。
- 保留玩家/观众凭据隔离、重连、重复标签页保护、同源 HTTP/WebSocket、服务端截止时间与原始资源计数。交易按真实资源校验，不能使用资源飞行动画中的显示计数。
- 新增 TS/SFC 必须通过当前严格类型检查；不以 `any`、`@ts-ignore` 或 HTML 字符串整体注入替代迁移。
- 保留既有美术、文案、关键 ID/class、桌面与触屏行为、减少动态效果设置、禁用原因和辅助技术标签。共享样式仅做组件接入所需的小范围修改。
- 实施与构建测试在隔离副本中进行，不能让 `npm test`、`vite build` 或打包命令覆盖正在服务的 `dist/client`。隔离副本必须保留运行用的 `assets/ui`，不能按目录名全局排除 `ui`。
- 不削弱既有行为断言。测试夹具如需适配 Vue，等待 `nextTick` 和实际 DOM 条件，再测量布局、滚动和焦点；不能靠删断言或延长固定等待掩盖问题。
- （历史记录，已失效）方案编制时仅授权保存计划；当时另行授权修复并验证 T1，明确不进入 T2。后续已获授权完成 T2—T8；构建与回归仍仅在隔离副本进行，不重启、不发布。

## 3. 当前证据及实施前基线

2026-12-26 只读核对：`frontend/legacy/game.js` 1291 行，`board.js` 743 行，`style.css` 5292 行。通信、唯一快照、玩家面板、手牌和结算已模块化；交易、发展卡、强制操作、帮助、计时仍集中在旧脚本。

现有第二阶段验收记录为 150 项 Node 测试通过，主浏览器、结算、计时回归及实际发布产物启动通过；详细证据见 [PHASE2_VALIDATION.md](PHASE2_VALIDATION.md)。这是既往验证结果，本次规划未重新运行这些测试。第三阶段必须重新建立自身的验证证据。

轻量化比较基线：第二阶段 JS/CSS 303.4 KiB，逐文件 gzip 97.7 KiB；最小发布目录 3.99 MiB（不含 Node 与安装后的 node_modules）；Linux x64 SEA 121.32 MiB（含 Node）。实施时用同一统计口径复测。行数下降只说明职责迁出，不代表性能提升；未经测试不声称 CPU、内存或并发能力改善。第三阶段最终实测（同一 Python 逐文件 gzip 口径）、差异与限制见 [PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)。

## 4. 文件责任与接口约定

以下为方案编制时拟新增的文件清单；实际完成状态以上方进展及各任务勾选为准。允许评审时合并过小文件，但必须保留责任边界并同步本文。

| 文件 | 责任 |
|---|---|
| `frontend/state/clock.ts` | 记录快照接收的单调时间、选择当前视角计时器、计算倒计时和对局时长；唯一显示 tick 生命周期 |
| `frontend/state/dialogs.ts` | 普通弹窗种类、开关、焦点、优先级、reset；不保存完整游戏快照 |
| `frontend/state/trade.ts` | 本地交易草稿、校验、提案视图、收起与重开记忆；真实提案仍来自快照 |
| `frontend/state/development.ts` | 发展卡可用状态、丰收选择与垄断选择；不计算服务端结算 |
| `frontend/state/forced-actions.ts` | 弃牌选择、抢牌目标与快照同步；不生成额外合法目标 |
| `frontend/bridge/actions.ts` | 类型化调用既有单一 `act` 门闩，供 Vue 与旧操作栏共享 |
| `frontend/components/game/dialogs/DialogHost.vue` | 普通弹窗宿主与互斥、生命周期和焦点事件 |
| 同目录 `TradeComposer.vue`、`TradeOfferDialog.vue`、`TradeOfferBar.vue` | 交易编辑、提案详情与收起栏 |
| 同目录 `DevelopmentCardsDialog.vue`、`YearOfPlentyDialog.vue`、`MonopolyDialog.vue` | 发展卡列表与资源选择 |
| 同目录 `DiscardDialog.vue`、`StealDialog.vue`、`HelpDialog.vue` | 弃牌、抢牌、玩法帮助 |
| `frontend/components/game/ActionTimer.vue` | 倒计时 Vue 展示；不自行创建 interval 或提交超时动作 |
| `test/frontend-interactions.test.js` | 使用已有 `test/load-frontend.js` 加载实际 TS，测试控制器与计算逻辑 |
| `test/interaction-ui.mjs` | 沿用现有 CDP 方式，对真实编译页面执行交互回归 |
| `docs/PHASE3_VALIDATION.md` | 实施完成后填写真实命令、结果、限制、体积与证据位置 |

需要集成修改的现有文件：`frontend/main.ts`、`frontend/bridge/legacy.ts`、`frontend/legacy/game.js`、`frontend/state/settlement.ts`、`frontend/components/game/HandTray.vue`、`index.html`，以及相关现有浏览器测试。`frontend/types/game.ts`、`frontend/style.css` 只在实际接入需要时小范围调整。

拟定的关键接口：

```ts
// clock.ts；参数均使用已有 GameSnapshot / ActionTimer 类型。
recordClockSnapshot(state: GameSnapshot, receivedAt: number): void
selectViewerTimer(state: GameSnapshot): ActionTimer | null
serverNowAt(now: number): number
startDisplayClock(): () => void // 返回幂等清理函数，唯一调度源

// dialogs.ts
// DialogKind = 'trade' | 'cards' | 'year' | 'mono' | 'discard' | 'steal' | 'help'
openDialog(kind: DialogKind): void
requestCloseDialog(reason: 'button' | 'escape' | 'backdrop'): boolean
syncDialogs(previous: GameSnapshot | null, next: GameSnapshot): void
resetDialogs(): void

// actions.ts；发送成功只表示写入连接，不表示服务端确认。
submitGameAction(action: GameAction): boolean
```

`submitGameAction` 首先只类型化转发既有 `window.act`，不新建 pending 状态、不直接绕过门闩调用 `session.send`。在 `legacy.ts` 声明 `Window.act(action: GameAction): boolean`。保留既有掷骰本地动画与收到快照/错误/断线时释放等待的时机；迁出门闩留给操作栏阶段。

交互控制器不得从 bridge 的模块初始化反向读取未就绪的 DOM。`main.ts` 显式安装、挂载、登记销毁，然后启动 session，保持第二阶段的启动顺序。

## 5. 严格任务顺序与分步验收

依赖顺序：**T0 基线 → T1 宿主/动作接口 → T2 时钟 → T3 交易编辑 → T4 提案生命周期 → T5 发展卡 → T6 强制操作与帮助 → T7 清理 → T8 整体验收。** 前一任务验收后再进入下一任务；发现阻断回归时先修复，不叠加后续迁移。

### T0：建立行为、所有权与回退基线

**文件：** 读取 `frontend/legacy/game.js`、`index.html`、现有三套 UI 回归；在 `test/interaction-ui.mjs` 建立有意义的基线场景，记录到后续验证文档。

- [x] 在干净隔离副本记录 HEAD、Node/npm/Chrome 版本，重跑现有类型检查、Node 测试和三套浏览器检查；基线失败先定位，区分原有问题与新增回归。
- [x] 建立普通弹窗、提案层、结算层、键盘处理器和计时器的所有权表，保存典型桌面/移动截图及实际命令载荷。
- [x] 固定交易草稿保持、同配方重复提案、提案结果关闭、发展卡长按、弃牌提交、抢牌关闭策略的现状断言。已有行为没有明确产品变更授权时不得顺手改变。

**验收：** 能在未迁移界面上执行行为基线；每个待替换入口均有对应测试或明确人工检查记录。不得将未来才存在的 Vue 挂载断言当成当前已通过证据。

### T1：先建立弹窗宿主与类型化动作接口

**文件：** 新增 `dialogs.ts`、`bridge/actions.ts`、`DialogHost.vue`；修改 `main.ts`、`legacy.ts`、旧弹窗入口和 `index.html`；补充控制器与焦点回归。

- [x] 定义判别联合弹窗状态，UI 开关与游戏快照分离；实现上述动作转发契约与幂等 reset/dispose。
- [x] 渐进期保留旧 `#modalCard`，在同一遮罩下新增独立的 `#vueModalCard`；同一时刻只显示一个 card。旧 `openModal(html)` 只能写旧 card，不能写 Vue card；宿主销毁不能清空旧 card。
- [x] 修改旧 Escape/Tab/背景点击监听：仅处理自己拥有的 card。Vue 事件不可再被旧 document 监听器重复消费；关闭 Vue 弹窗不能同时清空棋盘选择。未迁移的旧弹窗维持原行为。
- [x] 建立优先级：结算优先；服务器强制操作优先于普通交易/发展卡；提案层在普通弹窗打开期间不抢焦点。任一时刻只有最上层处理 Tab/Escape。
- [x] 对接 `katanPresentation.closeModal` 与结算互斥；返回焦点前检查来源节点仍存在且可见，否则回到可见的操作入口。挂载失败保持大厅错误提示与 session 清理。

**验收：** 旧界面仍可完整使用；Vue/旧 card 没有交叉 DOM 写入；重复打开、切换、关闭、卸载没有残留监听；发送一次动作只经过一个门闩，发送失败不伪造成功。布局与焦点基线无回归。

### T2：抽离共享时钟，再迁移弹窗计时显示

**文件：** 新增 `clock.ts`、`ActionTimer.vue`；修改 `legacy.ts` 的快照接收集成、`main.ts` 和旧计时显示函数；测试放入 `frontend-interactions.test.js` 并扩展 `action-timer-ui.mjs`。

- [x] 保留 `serverNow + performance.now() - receivedAt` 的时间基准；只在实际收到快照时更新锚点，普通重绘与 `notifySnapshot` 不能重置截止时间。
- [x] 原样保留选取顺序：优先自己的最早计时器，其次 turn/setup；观众无主计时器时查看最早剩余计时器。结束状态不显示行动倒计时。
- [x] 由 `startDisplayClock` 管理唯一 tick。旧页头倒计时和对局时长读同一时钟；不再保留另两套无销毁的 interval。组件仅订阅，不各自建定时器。
- [x] 新 Vue 计时根标记 `data-vue-owned`；保留 `data-turn-timer` 供语义与测试使用，旧 DOM 更新器明确排除这些节点。
- [x] 保留向上取整、10 秒紧急状态、超时等待提示、进度与 aria 文案。恢复可见时重新计算，不补发客户端超时动作。

**验收：** 用注入的单调时间检查边界，无需真实等满一局；同一时刻页头/交易/提案显示相同计时源。刷新、重连与切后台不重新获得完整时长；重复挂载和销毁后没有重复 tick。现有计时浏览器测试通过。

### T3：迁移银行交易与玩家交易草稿

**文件：** 新增 `trade.ts`、`TradeComposer.vue`；修改旧 `openTrade` 与 `DialogHost.vue`；补充控制器与浏览器测试。

- [x] 草稿只包含 give/want、银行资源选项和目标席位。普通同局快照不清空输入、焦点或滚动；切局、角色变化及主动重新打开按原有行为初始化。
- [x] 银行交易读取自己的 `ports` 比例及最新库存，保持 2:1/3:1/4:1、同资源禁止、资源不足与库存耗尽提示；不新增固定比例或复制引擎规则。
- [x] 玩家交易保持多资源、整数、每种上限 29、至少一份给出与索取、两边不能完全相同、至少一位目标和当前提案未结束时的限制。目标列表与自己的资源只来自当前视角快照。
- [x] 资源减少时保留用户已选数量并标记不足、禁止提交，不能悄悄改写草稿；提交前重新核对最新快照。加减按钮、只读数字框、可用原因与实时预览保持。
- [x] 使用 `submitGameAction` 发出原有 `bankTrade`、`offerTrade` 载荷。迁移已有发送后关闭行为，不引入自动重发或“本地已成交”。

**验收：** 标准/通用港/专属港、空银行、数量边界、组合资源、多目标、观众、事件中与非本人回合场景均验证。快照更新后输入节点、焦点、滚动稳定；真实资源与动画显示数不同期间仍按真实资源校验。

### T4：迁移交易提案、收起栏与结果生命周期

**文件：** 扩展 `trade.ts`；新增 `TradeOfferDialog.vue`、`TradeOfferBar.vue`；修改 `main.ts`、`index.html`、旧提案渲染和相关测试。

- [x] 按快照推导发起方、受邀方、等待、拒绝、成交和结果视图；维护独立的本地收起记忆，不修改 `offer`、`lastOffer`。
- [x] 保留现有 `offerSignature`、目标/拒绝列表和 `lastOffer.at` 的实际用途。协议没有唯一提案 ID，不自行假造能区分服务器未区分的提案标识。
- [x] 特别验证同配方再次发起提案、资源变化、目标减少、取消、收起后重开与结果关闭；不添加现有实现中没有的固定结果自动消失时限。
- [x] 接受前用当前真实手牌、事件状态和最新提案重新校验；操作只发原有 accept/reject/cancel 命令，不在 UI 先扣资源。
- [x] 整体切换 `#offerDialog`、`#offerDialogCard`、`#offerBar` 的所有权；删除对应旧 HTML 生成器与监听，保留必要入口的薄转发。共享时钟不允许旧代码进入 Vue 子树。

**验收：** 提案更新不丢焦点；一次点击不重复发包；错误后解除等待可手动再试；断线恢复以新快照为准、不自动重放动作；无关玩家/观众不看到自己的私有资源。保留背景收起、Escape、查看提案与结果关闭的既有语义。

### T5：迁移发展卡与资源选择弹窗

**文件：** 新增 `development.ts` 及三种发展卡 Vue 弹窗；对接 `HandTray.vue`、旧操作入口、宿主与测试。

- [x] 展示自己的卡；保留 fresh 卡下回合可用、每回合一张行动发展卡、先处理当前事件、筑路工合法位置限制和胜利点自动计分说明。
- [x] 骑士与筑路工发送既有命令，后续移动强盗/免费修路继续交给旧棋盘和服务器；不改变地图高亮、点击与触屏确认。
- [x] 丰收保留选两张、同资源重复选择需库存足够、重选与取消；快照改变银行库存后重新核对，不能提交已缺货组合。垄断只选择资源种类，不读取对手私有手牌。
- [x] 将说明交互限制在组件内：鼠标悬停、键盘焦点、520ms 长按、移动超过 10px 取消、pointerup/cancel 清理与触屏菜单抑制；销毁后不得触发旧长按回调。
- [x] 删除 `_year`、旧发展卡 HTML 与对应全局手势监听；保留仍被操作栏/测试调用的开窗函数为薄适配。

**验收：** 五类发展卡展示与原美术一致；未持有、fresh、已打卡、资源不足、无合法道路、银行空库存、同种领两张、切回合、观众及重连均有断言。桌面与移动卡片说明有效，关闭后没有悬挂定时器。

### T6：迁移弃牌、抢牌与玩法帮助

**文件：** 新增 `forced-actions.ts`、`DiscardDialog.vue`、`StealDialog.vue`、`HelpDialog.vue`；修改 `renderModals` 的调用边界、宿主与相关测试。

- [x] 弃牌数量沿用当前 `floor(total / 2)`，仅自己的 `needDiscard` 生效；保留单卡选择、取消选择、选满提示、自动选择与精确提交。自动选择只作用于自己的资源，不改变规则或数量。
- [x] 同一事件的普通快照保留仍有效的选择；资源变化时剔除已不存在的卡并更新数量；角色/新局变化清空私有选择。不能从其他玩家公开总数生成伪造手牌。
- [x] 弃牌不可被 Escape 或背景关闭。抢牌保留服务器 `stealFrom`、目标公开总数和单次命令，不增加目标或显示被抢资源种类。
- [x] 抢牌当前存在“Escape 不关闭、背景点击可关闭、后续渲染可重新打开”的差异：按 T0 记录保留并回归，不在重构中悄悄统一策略；若决定改善，另列行为变更，不混入规则等价验收。
- [x] mandatory 状态由新快照结束；提交后不靠关闭弹窗假装任务完成。错误/断线后解除本地等待，收到恢复快照再展示当前任务；不自动重复发送弃牌/抢牌。
- [x] 将帮助文案原样移入 `HelpDialog.vue`，作为最后一个旧普通弹窗入口迁走；保留帮助按钮与返回焦点。

**验收：** 弃牌少选/多选/替换/自动选择、目标变化、多人同时弃牌、抢牌、超时由服务端推进、强制任务打断普通弹窗、断线和结束结算均可正确收敛。无对手私有资源进入 DOM，玩家切观众时旧私有选择立即清空。

### T7：删除已替代代码，收敛 DOM 所有权

**文件：** 旧 `game.js`、`index.html`、`main.ts`、`legacy.ts`、`settlement.ts`；更新 `docs/REFACTOR.md` 的边界说明。

- [x] 确认所有普通弹窗迁完后，删除旧 `#modalCard` 和 HTML 写入路径，将 Vue card 接回原 `#modalCard` 标识，去除临时双 card 路由。
- [x] 删除已迁移 renderOffer/旧卡片/旧交易/旧强制操作生成器、旧事件监听和旧时钟 interval；只保留仍被操作栏、棋盘、结算需要的薄转发。
- [x] 明确 `#modalCard`、`#offerDialogCard`、`#offerBar` 的 Vue 独占边界；旧计时显示不得写这些节点。无需改动保留的 Canvas 绘图、骰子/资源动画、操作栏/日志 HTML。
- [x] 更新结算互斥与焦点路径，确认 `game.inert` 只由既有结算生命周期管理；普通弹窗关闭不得解除结算的 inert。
- [x] 检查 import、全局变量和监听的引用后再删除；不为降低旧文件行数而移动无关代码，不做全局 CSS 清扫。

**验收：** 在迁移子树内无旧代码 `innerHTML`/`textContent` 写入、无内联 `onclick`/动态函数拼接、无用 `v-html` 包装的旧渲染器。剩余每个兼容接口都能指出实际调用方；重复进入房间/新局后不会叠加监听。

### T8：整体验收、轻量化核对与交付文档

**文件：** 新增 `docs/PHASE3_VALIDATION.md`；必要时给 `package.json` 增加交互测试 script，或将脚本接入现有 UI 流程；更新 `docs/REFACTOR.md`，不覆盖前两阶段历史。

- [x] 先跑新增定向测试，再跑下节完整验收命令；保存源码清单/哈希、环境、命令、退出码、原始日志、截图与体积 JSON。
- [x] 核对冻结文件及原目录未变化；确认生产依赖仅 ws，实际运行包安装开发依赖为零；核对 SEA 与最小发布目录中的真实页面、静态资源、API、WebSocket。
- [x] 记录关键路径结果与仍保留的旧模块；不把测试总数或文件减少数量当作功能覆盖率。
- [x] 在源码与受测副本一致后整理可交付产物及回退清单。部署作为后续独立动作，本计划不授权切换现有服务。

**验收：** 下列全部检查通过且证据可追溯；重要缺陷修复后重跑受影响检查。浏览器缺失、产物无法启动或测试中止均记为未完成，不能写为通过。

## 6. 回归矩阵与精确命令

以下命令在隔离副本执行；T8 实际运行的命令、退出码、耗时和日志见 [PHASE3_VALIDATION.md](PHASE3_VALIDATION.md) 与 `artifacts/verification/phase3/t8/checks.json`。计划中的直接调用 `node test/interaction-ui.mjs` 在 T0 已由独立脚本替代，该脚本先执行 `build:client` 再运行同一脚本，CI 也使用同一命令。

```bash
npm run typecheck
node --test test/frontend-interactions.test.js test/frontend-session.test.js
npm test
npm run test:ui
npm run test:timer-ui
node test/interaction-ui.mjs
npm run build
node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64
npm run release
npm ci --omit=dev --prefix dist/katanpro-release
npm ls --omit=dev --prefix dist/katanpro-release
node scripts/smoke-deployment.mjs release dist/katanpro-release
```

`frontend-interactions.test.js` 与 `interaction-ui.mjs` 是拟新增文件，必须先按 T0—T6 落地再执行上述命令。直接运行交互浏览器脚本前须已有当前源码的 `dist/client`；上方 `npm test`/`npm run test:ui` 会构建。若增加独立 npm script，必须包含 `build:client`。SEA 命令适用于当前已验证 Linux x64 环境，其他平台不能据此宣称已验证。

预期：严格检查零错误；第二阶段原有 Node 行为测试全部保留通过，新增测试通过、无无故跳过；全部浏览器断言通过且无运行异常；构建退出 0；两个真实产物冒烟测试通过。计数须填实际值，不能预填“第三阶段通过 N 项”。

| 验收维度 | 必测场景与通过条件 |
|---|---|
| 游戏与协议等价 | 实际动作类型、字段和服务端结果与基线一致；冻结核心及后端逐字节一致，无新客户端超时动作 |
| 多视角与隐私 | 玩家、其他目标、无关席位、观众、观众房主；DOM/本地 UI 状态不残留不属于当前视角的手牌 |
| 交易与卡牌 | 本计划 T3—T6 的全部边界；交易草稿稳定、门闩单一，恢复后无自动重复动作 |
| 弹窗与结算 | 互斥、抢焦点、Tab/Shift+Tab、Escape、背景、焦点返回、game.inert；结算 23 项既有功能断言保留 |
| 网络与生命周期 | 发送失败、普通操作错误、断线、恢复同局、换局、玩家/观众切换、旧连接回调、卸载清理 |
| 时间 | 页头与弹窗一致；刷新/重连不重置；后台恢复重新计算；显示到零等待服务端 |
| 视觉与触屏 | 1440×960、1280×720、768×844、390×844、320×568、844×390；无横向溢出，滚动、按钮、计时和焦点不被遮挡 |
| 保留功能 | 全地图、八人侧栏、Canvas 点击/缩放/捏合/平移/建造确认、骰子/资源动画、减少动态效果与 Bot 进度均不退化 |
| 轻量与发布 | 单 Node 服务、仅 ws 生产依赖；同口径记录 JS/CSS raw+gzip、前端资产、最小发布包、SEA 体积及与第二阶段差异 |

新增逻辑测试优先覆盖真实计算与生命周期，不写只核对函数名/模板字符串的形式测试。不引入通用 schema 库或抽象事件总线；消息校验的进一步全面扩展单列后续工作。

## 7. 检查点、回退与完成定义

建议每个 T1—T7 在自身验收后形成一个可审查提交；失败时回退该任务提交，不能保留同一子树两套渲染器作为长期回退。实施时先记录实际提交号，本文不预造提交。

完成第三阶段须同时满足：

- [x] 交易编辑/提案/收起结果、发展卡、弃牌、抢牌和帮助均由真实 Vue 模板与 TS 控制器实现。
- [x] 弹窗 DOM 所有权唯一；旧入口仅转发；显示时钟唯一且可销毁；动作门闩仍然单一。
- [x] 本计划回归矩阵全部通过，核心/后端/原项目不变，发布产物可真实启动。
- [x] 验收文档明确通过项、环境限制、测量口径和未迁移模块，原始证据归档到 `artifacts/verification/phase3/`，截图归档到 `artifacts/phase3-ui/`，均不进入正式运行包。

以上为第三阶段完成条件，逐项核对结果与证据见 [PHASE3_VALIDATION.md](PHASE3_VALIDATION.md)；部署与切换仍不在本阶段授权内。

未来若另行获得发布授权：前端静态更新优先采用“先复制新 hash 资源、最后原子替换 HTML”，保留旧 hash 文件与可回退入口；后端不变时不重启服务、不清空房间。发布前核对服务状态与实际占用，不沿用历史 PID 假设。此次不执行这些动作。

## 8. 后续阶段建议

1. 第四阶段：操作栏、建造确认及 HUD（页头、银行/徽章、日志、统计、Bot 进度）迁移；届时再将 `act` 门闩、建造选择等从旧脚本正式迁入 TS，并按组件责任整理样式。
2. 第五阶段：保留原生 Canvas 技术，先收敛类型化 board 接口，再逐步迁移绘图与手势模块；是否优化缓存/重绘频率须先做实测。
3. 后端独立整理：第三、四阶段稳定后再按房间生命周期、消息分发、Bot 调度拆模块；仍保持单进程，不把拆文件等同于拆服务，不因重构默认引入数据库。

以上仅给出顺序，不并入第三阶段交付承诺。
