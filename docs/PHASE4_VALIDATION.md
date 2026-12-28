# 第四阶段最终验收 · F1—F7 复验

**2026-12-28，第四阶段功能回归与本地构建验收通过。未合并、未推送、未部署。** 生产依赖审计仍有一项基线已有的高危告警，见第 9 节。此次验收不包含发布授权。

## 1. 版本与边界

- 受测提交为 `a34aae03a8b85d4ca24abbc2c42a57f99842cfef`，分支 `refactor/phase4`，工作树为 `/data01/shenxf/KaTan-Max-dev`。测试、构建、实启及补充测量时 Git 工作区干净。后续提交只更新 README、重构说明、计划和本报告。源码清单对应受测版本，含当时的文档。
- [T0 基线](PHASE4_BASELINE.md) 为 `332fa27`，[T4 回退参考](PHASE4_A_VALIDATION.md) 为 `3252627`。旧版报告可用 `git show 539862e:docs/PHASE4_VALIDATION.md` 取回。原报告对交互场景 13 的覆盖范围有误，六种动作详见本轮 A06。
- 与基线比较，`git diff --check` 通过，`game/`、`bots/`、`bot.js`、`config.js`、`server.js`、`server/`、`package.json`、`package-lock.json` 均无差异。开发构建没有覆盖稳定目录。稳定分支仍为 `refactor/vue-lightweight` 的 `332fa27`，保留原未跟踪计划稿。稳定入口 `dist/client/index.html` 的 SHA-256 仍为 `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`。

## 2. 修复与复现

| 编号 | 改动与复验 |
|---|---|
| F1 | [行动席位](../frontend/state/game.ts) 在初始摆放读取 `legal.setupPlayer`，正常回合读取 `current`。[选择模块](../frontend/state/boardSelection.ts) 在刷新和确认时共同检查局、视角、行动人、回合、阶段、目标、动作类型和道路费用。 |
| F2 | [Vue 启动逻辑](../frontend/main.ts) 监听模式和待确认目标，下一帧重绘棋盘，销毁时取消未执行帧。[棋盘](../frontend/legacy/board.js) 区分触摸与鼠标悬停，避免取消后残留高亮。 |
| F3 | [多席位测试](../test/frontend-board-selection.test.js) 在 2、3、4 人局逐席正序和逆序摆放，每种人数分别直接确认和刷新快照后确认。六局共 72 个动作交给引擎，重复确认均被拒绝。另测更换摆放人撤销旧确认。 |
| F4 | [第二席触摸测试](../test/setup-touch.mjs) 采用 390×844 触摸模拟和减少动态效果。真实双人房间中，浏览器第二席选中后画布变化，取消后恢复原像素，全程无需手动重绘。取消零帧，确认村庄 `v31`、道路 `e39` 各一帧，房主收到下一步状态。 |
| F5 | [主界面回归](../test/ui-smoke.mjs) 分离零资源和可付费修路场景。先由引擎扣费扩路，剩木材、砖块各 1，点缺资源路口仅提示。点相邻合法道路后再点不可建城市，提示一次并保留原预览。 |
| F6 | 第 3、7 节列出本轮场景、脱敏命令、返回状态、问题和原始日志。真实网络帧、拦截断言与引擎调用分开计数。 |
| F7 | 完整回归、两种产物构建、临时端口实启、文件一致性和冻结路径核对均通过，详见第 5、8 节。 |

旧版新增多席位测试失败 6 项，浏览器先复现选中无高亮，补绘后又复现取消残影。修复过程日志单列在 `pre-fix-and-targeted/`。旧版场景 15 的重开焦点偶发失败本轮未复现。

## 3. 场景矩阵

下表 19 项均通过。路径相对于第 7 节本轮验收目录。H02 的静置和切后台是两次独立采样。A06 另用本地规则引擎核对 14 次确认，含双人完整摆放、付费道路、村庄、城市、两条免费道路和强盗移动。该补测预设手牌、已掷骰状态、筑路工卡和强盗事件，所有目标均来自引擎。交互 13 的触屏建造确认只单独核对了 `buildRoad`。

| 场景 | 操作 | 实测结果 | 本轮证据 |
| --- | --- | --- | --- |
| H01 | 开局、换人、终局 | 三人开局、五种地图、终局及页头单测通过 | `logs/test:ui.log`、`logs/test.log` |
| H02 | 静置、切后台、刷新、重连、结局 | 前台和切后台均从 30 到 27 秒，重连截止点相同，不限时隐藏，结束冻结 00:01:05 | `logs/test:timer-ui.log`、`logs/hud.log`、`logs/test.log` |
| H03 | 重复帮助、统计及切换操作 | 交互 8/9 和 100 次切换后计时节点保留 | `logs/test:interaction-ui.log`、`node-stability.json` |
| H04 | 更新库存和徽章、清空牌堆 | 库存 0/29/3/12/0，牌堆 0，徽章从 7 段持有转为无持有者，图标回退通过 | `logs/test:ui.log`、`logs/hud.log`、`logs/test.log` |
| H05 | 空数据与 6/7/8 各 1/2/1 次 | 共 4 次，25.0% / 50.0% / 25.0%，理论线独立 | `logs/test:ui.log` |
| H06 | 插入重复行和滚动窗口 | 80 条窗口保留同毫秒记录，历史锚点误差不超过 2 像素 | `logs/test:ui.log` |
| H07 | 切换运行、接管、断线、换局 | 过期完成消息未清空当前进度，断线、新局清空 | `logs/test:ui.log`、`logs/test.log` |
| H08 | 角色切换、重载、断线 | 令牌隔离、观战隐藏私牌、纯 AI 房主权限通过 | `logs/test:ui.log`、`logs/test.log` |
| H09 | 展开与收起、统计联动、横竖屏 | 覆盖 320 至 1440 像素，旋转后棋盘节点保留 | `logs/test:ui.log`、`logs/test:timer-ui.log` |
| A01 | 暂扣回包，双击掷骰再尝试买卡 | 实发 1 条 roll，买卡 0 条，恢复后已掷骰 | `logs/roll.log`、`logs/test:interaction-ui.log`、`logs/test.log` |
| A02 | 交易、提案、用卡、弃牌和抢牌 | 交互 1 至 7、9 通过，含 5b，未做双真人交易 | `logs/test:interaction-ui.log` |
| A03 | 结束回合并检查禁用原因 | 交互 13 记录一次 endTurn，非本人回合零动作，提案和观战检查可用性 | `logs/test:interaction-ui.log`、`logs/test.log` |
| A04 | 拒绝、断线、旧回调、主动重试 | 旧回调不清新等待，释放后手动提交成功 | `logs/test.log`、`logs/test:interaction-ui.log` |
| A05 | 切换、预览、取消、确认 | 第二席取消 0 帧，村庄和道路各 1 帧，桌面选择单测通过 | `logs/test:ui.log`、`logs/test:interaction-ui.log`、`logs/test.log` |
| A06 | 顺逆序摆放和普通建造、筑路工、强盗 | 2/3/4 人六局通过，补测 6 种动作均被引擎接受，免费道路余量 2→1→0 | `logs/test.log`、`logs/engine.log`、`logs/test:ui.log` |
| A07 | 点缺资源路口、相邻路点、禁用城市、手势 | 木砖各 1，e8 预览未变，城市只提示一次，拖动缩放及长按无误提交 | `logs/test:ui.log`、`logs/test:interaction-ui.log` |
| A08 | 目标、局、视角、回合或摆放人变更，弹窗 Escape | 旧确认不能提交，关闭上层保留下层有效选择 | `logs/test.log`、`logs/test:interaction-ui.log` |
| A09 | 底栏和结算切换重开入口 | 交互 15 和结算通过，失败后可重新提交，非房主等待 | `logs/test:interaction-ui.log`、`logs/test:ui.log` |
| A10 | 挂载点缺失、挂载异常和延迟加载 | 交互 10 至 12 通过，失败 0 连接，正常恢复 1 连接 | `logs/test:interaction-ui.log` |

## 4. 保留适配与移除条件

生产目录检索已退出的 `window.act`、旧选择入口、旧计时别名及旧渲染函数无匹配。测试保留两处缺席断言和一处历史注释。单一动作入口与状态模块供 Vue 和现存经典脚本使用。棋盘还需要由 `main.ts` 在选择变化时调用 `drawBoard`，待画布自身订阅选择状态后可移除。

| 适配 | 调用方 | 撤除条件 |
|---|---|---|
| `window.katanBoard`（`bridge/board.ts`：只读 `mode/pending`、`targets/blockedSettlementTargets`、`toggle/choose/confirm/cancelPending/clear/reconcile`） | `frontend/legacy/board.js`（命中/绘制/点击/Esc/右键）、`frontend/legacy/game.js`（`beforeSnapshot` 复核、`disconnected`、`resetGamePresentation`、Escape 分支）、Vue `ActionBar/BuildButton/BuildConfirmHost` 读 `state/boardSelection` 同一实例 | 棋盘与经典脚本不再需要读取选择/目标；若 Canvas 也迁入 MVVM 或选择状态全部进入组件树 |
| `window.send`（`game.js`，转发 `katanBridge.send`） | 测试桩替换点（`interaction-ui.mjs` 场景 15 的 `window.__sent`）、`openTrade()` 等既有夹具 | 测试改用 `submitGameAction`/真实控件后 |
| `window.openCards/openYear/openMono/openTrade/closeModal/renderModals`（`game.js`，薄转发 `katanDialogs`） | 浏览器夹具（`ui-smoke.mjs`、`interaction-ui.mjs`、`action-timer-ui.mjs`）；启动探针 `frontend-startup-ui.mjs` 断言其存在 | 夹具全部改用真实按钮/可见控件后 |
| `window.submitGameAction`（`main.ts`，指向 `state/actions` 唯一门闩） | 浏览器夹具与 `interaction-ui.mjs` 场景 9 的直接调用；**正式操作栏经导入模块直接调用，不依赖该全局** | 夹具改为导入模块或真实控件后 |
| `window.S / currentRoom / ws / myToken / roomCode / watchRoom / botProgress`（`bridge/legacy.ts` 只读属性，`S/currentRoom` setter 记录 revision） | 测试夹具直接赋值以模拟新状态；启动探针、`ui-smoke`/`interaction` 读 `S`；`D`（`disconnect` 等） | 夹具全部改用消息安装状态后；**保留原因**：既有测试与浏览器脚本以 `S` 为观察点 |
| `window.katanBridge`（`send/notifySnapshot/playerColor/releaseAction/takeLocalRoll/actionTimerDisplay/displayServerNow/gameDurationDisplay/availability/beginProduction/arriveProduction/clearProduction/displayTotal/displayOwnRes`） | `game.js`（骰子/资源动画、`syncDiceStatic`、`beforeSnapshot/afterSnapshot`、`openTrade` 可用性）、`board.js`（`availability('settlement')` 缺口提示） | 经典 `game.js` 的骰子/资源动画迁出后 |
| `window.katanDialogs`（`bridge/legacy.ts`，薄转发 `state/dialogs`） | `game.js` 的 `beforeSnapshot/afterSnapshot/resetGamePresentation/disconnected/Escape` 与 `renderModals`；`state/settlement.ts` 的 `dismissForSettlement/settlementClosed` | 经典脚本不再需要对话框同步（`renderModals` 并入快照流程）后 |
| `window.katanActions`（`game.js`，`release/takeLocalRoll/localRoll`） | `bridge/legacy.ts` 安装的 typed gate 的 `onLocalRoll` 回调 | 本地掷骰动效的“已接受”通知改由组件事件提供后 |
| `window.katanPresentation`（`game.js`，`beforeSnapshot/afterSnapshot/resetGame/showRoom/disconnected/error/toast/focusOperationEntry`） | `bridge/legacy.ts` 消息与连接回调、`state/settlement.ts`/`DialogHost` 的 `focusOperationEntry` 回退 | 快照/连接事件直接进入 Vue 状态后 |
| `window.katanSettlement`（`state/settlement.ts`，`hasFinalResult/sync/reset/restartFailed`） | `game.js` 的 `beforeSnapshot`（`sync`）、`presentError/disconnected`（`restartFailed`）、`resetGamePresentation`（`reset`） | 经典 `game.js` 不再承担错误/断线恢复通知后 |
| `window.katanGame`（`bridge/legacy.ts`）与 `window.katanLobby`（`App.vue`） | 经典 `game.js` 的 `botCatalogReady`、大厅/房间既有入口；`bridge/legacy.ts` 的密码错误聚焦 | 大厅与对局入口全部 Vue 化后 |
| `window.katanPresentation.focusOperationEntry`（`game.js`） | `DialogHost` 关闭后焦点回退 | 焦点回退完全由 Vue opener 链提供后 |

## 5. 自动化回归

Linux x64，AMD EPYC 7642，Node.js 24.15.0，npm 11.12.1，Chrome 156.0.8078.79 无头模式。使用 `HOST=127.0.0.1` 和独立临时端口。完整矩阵于 06:27:58 至 06:32:23 UTC 首次运行全部退出 0。

| 命令 | 实测 |
|---|---|
| `npm run typecheck` | 类型检查通过 |
| `npm test` | 307 通过，0 失败，0 跳过，0 取消 |
| `npm run test:ui` | 主流程 7 个视口、8 项触摸检查，结算 23 项检查 |
| `npm run test:timer-ui` | 静置 3.250 秒，同一快照，时长和倒计时各推进 3 秒 |
| `npm run test:interaction-ui` | 16 个交互场景通过，含 5b，浏览器错误列表为空 |

[持续集成配置](../.github/workflows/ci.yml) 的测试通配符和主浏览器入口包含本次新增回归。补充的网络、引擎和测量脚本保存在本地归档中，不属于远端自动运行项。

## 6. 同口径测量

活跃脚本与样式按入口追踪，每个文件独立用 Python gzip 级别 9、mtime 0 压缩后相加。总计 342,172 字节，gzip 后 113,227 字节，相对 T0 分别增加 19,202 字节（5.95%）和 6,840 字节（6.43%）。HTML 单列为 2,389 字节，gzip 后 1,058 字节。

| 活跃资源 | 字节 | gzip 字节 | 相对 T0 的 gzip 变化 |
| --- | --- | --- | --- |
| assets/index-DS0L4ozm.js | 194349 | 71602 | +13584 |
| assets/index-L9AtfjBw.css | 83423 | 19619 | +13 |
| assets/game-BPtqnJx2.js | 29717 | 9686 | -6145 |
| assets/board-CFg5he6d.js | 34683 | 12320 | -612 |

在 1440×960 固定可修路快照上，实点道路按钮 50 轮共 100 次，每次校验模式和 `aria-pressed`。页头、日志、银行、操作栏子节点增删均为 0，计时器保留同一个节点，操作栏记录 244 次属性变更。

另在同一浏览器会话中预热 20 次点击，再分五轮各测 20 次。从点击捕获到 `aria-pressed` 变化后的下一帧回调计时，每轮末读取 JavaScript 堆与浏览器节点、监听器计数。

| 轮次 | 中位数 ms | 第 95 百分位 ms | JS 堆字节 | 节点 | 监听器 |
| --- | --- | --- | --- | --- | --- |
| 1 | 14.55 | 15.1 | 4712940 | 1800 | 219 |
| 2 | 13.8 | 15 | 5438096 | 1801 | 219 |
| 3 | 14.1 | 15.3 | 4550660 | 1803 | 219 |
| 4 | 14.25 | 15.1 | 5250700 | 1804 | 219 |
| 5 | 14.75 | 15.2 | 4470796 | 1806 | 219 |

节点计数增加 6，监听器不变，堆有波动。未独立重启五次浏览器，未测物理屏幕呈现、网络传输、处理器占用和跨版本响应基线。数据不足以判断提速或内存泄漏。

## 7. 证据定位

- 本轮验收目录为 `artifacts/verification/phase4/t9/20261228T062758Z-rlfmC1/`。含 `environment.txt`、`source.sha256`、`checks.tsv`、`scenarios.tsv`、`actions.json`、`issues.md`、`metrics.json`、`node-stability.json`、`logs/`、`screenshots/` 和 `verification/`。原始证据仅存开发机，受 Git 忽略。
- 142 个文件的 `manifest.sha256` 已逐项校验，清单自身 SHA-256 为 `d041758bc6bc461e0320ae6b79577ca07898b58eae2c0668da88bf012fdea1da`。在该目录可执行 `sha256sum --quiet -c manifest.sha256`。源码清单在受测提交根目录验证。
- 产物目录为 `artifacts/phase4-delivery/a34aae03a8b85d4ca24abbc2c42a57f99842cfef/20261228T063225Z-RQdqua/`。同级 `.sha256` 与目录内 `manifest.sha256` 一致，清单摘要为 `2d645aecede8721da89f5226f491665f55e9b64b31c95ac2de29cd2963e9b39e`。归档含安装前的最小目录、单文件程序和完整客户端，另有 `payload.sha256`、安装日志与冒烟记录。

## 8. 本地构建和实启

- `npm run build` 生成 Linux x64 单文件程序 127,208,640 字节。SHA-256 为 `03ef22e7a806e8a198baa72637524dbf062b964d5056517ce7cf1e18ec773abf`。打包工具保留 9 条 ELF 分节警告。执行 `node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64` 通过。
- `npm run release` 生成最小目录，安装前 65 个文件共 4,210,171 字节。归档后在开发副本产物中执行 `npm ci --omit=dev --prefix dist/katanpro-release`、`npm ls --omit=dev --prefix dist/katanpro-release` 和 `node scripts/smoke-deployment.mjs release dist/katanpro-release`，均通过。
- 两种实启均检查 Vue 资源、经典脚本、地形、房间接口和 WebSocket。客户端 46 个文件共 3,957,839 字节，与发布目录内客户端逐文件一致。开发版入口 SHA-256 为 `ddeac035f8e5d46f48c478629980cad6bae04bd341af7cc0f530978447fb48a3`。

## 9. 范围与未关闭风险

**生产依赖审计有一项高危告警。** 额外执行 `npm audit --omit=dev --prefix dist/katanpro-release --json` 退出 1。唯一直接生产依赖 `ws@8.21.3` 与稳定基线相同，详见 `logs/production-audit.json` 中的 `GHSA-37g9-w4hg-h9qr`。第四阶段冻结依赖和锁文件，建议发布前单独升级并重复网络回归、审计和两种实启检查。

本轮为本机验证，未触发远端持续集成，未测试其他操作系统或手机真机。第二席通过独立房主连接验证，交易与部分强制事件采用快照和拦截，未覆盖双真人交易全流程。没有切换稳定入口或重启现有服务。
