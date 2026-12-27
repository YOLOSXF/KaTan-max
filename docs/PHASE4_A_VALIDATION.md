# 第四阶段阶段 A 独立验证（T4）

> 验证日期：2026-12-27 UTC（矩阵 16:19:34–16:24:02 UTC，交付构建 16:24:54–16:25:15 UTC，节点测量 16:30:39 UTC；Asia/Shanghai 为 2026-12-28 00:19–00:31）。
> 工作树：`/data01/shenxf/KaTan-Max-dev`，分支 `refactor/phase4`。**全部命令、构建、发布目录与安装均只在该工作树执行。**
> 状态：**阶段 A 验证通过**；**未合并到稳定分支，未发布**（线上 `dist/client`、运行中服务与稳定目录均未改动，见 §8）。

## 1. 版本边界

| 项目 | 值 |
|---|---|
| 本轮完整受测提交 | `3252627f2e6d986111b5e94ffca7d64d87c103be`（`feat(phase4): migrate game log, deck counter and bot progress to Vue`，阶段 A 最后通过的完整提交，**作为阶段 B 的回退起点**） |
| 阶段 A 提交链 | `94c28c8` 计划 → `8625304` T0 夹具/探针 → `4f083aa` T0 基线文档 → `a675b67` T1（页头/横幅/时长）→ `99526ea` T2（侧栏标题/徽章/银行/骰子统计）→ `3252627` T3（日志/牌堆余数/机器人进度）→ 本次仅追加 T4 文档提交 |
| 产品基线（阶段 A 起点） | `332fa27290791a5ab977e3a56dad30592fe6f10b`（与稳定目录 `refactor/vue-lightweight` 相同） |
| 相对基线的差异 | 33 个文件（+10465/−205）：产品 `index.html`、`frontend/main.ts`、`frontend/bridge/legacy.ts`、`frontend/legacy/game.js`、`frontend/state/hud.ts`、`frontend/share.ts`、`frontend/style.css`、`frontend/types/game.ts` 与 10 个 `frontend/components/game/*.vue`；测试 `test/frontend-hud.test.js`、`test/hud-entry.js`、`test/phase4-fixtures.test.js`、`test/fixtures/phase4/*`（4 个快照 + 生成器 + README）、`test/action-timer-ui.mjs`、`test/ui-smoke.mjs`、`test/interaction-ui.mjs`、`test/frontend-startup-ui.mjs`；文档 `docs/PHASE4_BASELINE.md`、`docs/superpowers/plans/2026-12-27-phase4-worktree.md`。无产品/测试改动在 T4 中发生。 |
| 受测工作区状态 | 运行前后 `git status --porcelain` 为空；`git diff --exit-code HEAD -- .` 退出 0（§3 矩阵脚本末行）；冻结核心零差异（§4） |
| 文档提交与受测提交 | 受测源码/测试提交为 `3252627`；其后仅新增本文档，提交哈希见交付说明与 `git log`（文档不含可执行内容，文件列表见交付返回）。阶段 B 应从 `3252627` 继续（`git revert` 逆序 T3/T2/T1 亦可回到 `4f083aa`）。 |
| 稳定目录 | `/data01/shenxf/KaTan-Max`：分支 `refactor/vue-lightweight`、HEAD `332fa27290791a5ab977e3a56dad30592fe6f10b`、仅有既存的未跟踪 `docs/superpowers/plans/2026-12-27-phase4-worktree.md`、`git ls-files -s` 哈希 `253d557a955f536e9ebd7bb00cfe1807240c2c2e5c4be6af8f7184a74dcbd57f`、`.git/index` SHA-256 `3589ba838def440ce38f764ba653d610852d7472e2b6e8992f9a9f9a0ad70a29`、运行入口 `dist/client/index.html` SHA-256 `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`（与 T0 记录一致）。本轮未对其执行任何写入命令。 |

## 2. 环境

| 项目 | 值 |
|---|---|
| 主机/平台 | Linux x86_64（`6.11.0-26-generic`），开发主机 `/data01/shenxf` |
| Node.js / npm | v24.15.0 / 11.12.1 |
| 浏览器 | Google Chrome 156.0.8078.79（headless=new，CDP，独立临时 profile） |
| 锁文件 | `package-lock.json` SHA-256 `0eb5b728f5c608bc88f598d1bb220459252b9c80efb5eff3573b7efe5e1b77b0`（未改） |
| 浏览器环境变量 | `HOST=127.0.0.1 UI_CHROME_STARTUP_TIMEOUT_MS=45000`；`INTERACTION_UI_OUTPUT=<本轮>/screenshots/interaction` |
| 工具链版本 | vite 7.3.8、vue-tsc 3.4.4、Vue 3.5.x（`npm run build:client` 输出 93 modules）；postject alpha（SEA） |
| 说明 | 每个浏览器脚本自行启动临时端口上的真实 `server.js` 与独立 Chrome，不起/不连任何现有房间；真实大模型未请求（`CATAN_AI_*` 置空）。 |

## 3. 阶段 A 回归矩阵（方案 5.3，一次完整顺序运行）

命令、UTC 起止与退出码取自本轮 `checks.tsv`；原始 stdout+stderr 为 `logs/<step>.log`；`source.sha256` 为运行前 `git ls-files` 的 206 个文件哈希。

| # | 命令 | 开始 (UTC) | 结束 (UTC) | 退出码 | 实际结果 | 日志 / 证据 |
|---:|---|---|---|---:|---|---|
| 1 | `npm run typecheck`（`vue-tsc --noEmit`） | 16:19:34 | 16:19:38 | 0 | 零错误 | `logs/typecheck.log` |
| 2 | `npm run test`（`build:client` + `node --test test/*.test.js`） | 16:19:38 | 16:20:11 | 0 | **228 tests / 228 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo**（`duration_ms 30358.9`）；T0 原始 196 → 扩展 206 → 现 228（新增 `frontend-hud` 22 项等） | `logs/test.log` |
| 3 | `npm run test:ui`（ui-smoke + settlement-ui） | 16:20:11 | 16:22:21 | 0 | ui-smoke `passed:true`，`browserErrors:[]`，3 名玩家、canvasClicks 4、7 个视口 `1440×960/390×844/320×844/320×568/320×460/768×844/844×390`、6 项触屏（setup-confirm/pinch-with-pan/single-finger-pan/tap-after-pinch/discard-cards/trade-stepper）、**26 项 featureChecks**（含 T3 新增 `t3-keyed-log-window`/`t3-scroll-anchor`/`t3-bot-progress-lifecycle`）；settlement-ui `passed:true`、**23 项 featureChecks** | `logs/test:ui.log`、`screenshots/test:ui/artifacts/ui/`（62）、`screenshots/test:ui/artifacts/settlement-ui/`（5，进入 `test:ui` 窗口） |
| 4 | `npm run test:timer-ui`（action-timer-ui） | 16:22:22 | 16:23:09 | 0 | `passed:true`，`browserErrors:[]`；**H02 无条件断言通过**：`elapsed 3.2504s, advanced 3 (00:00:00→00:00:03), counted 3 (00:30→00:27), same:true, visible:true`；刷新后 deadline 不变（`1798388601436`，值 00:30→00:21），同页断线重连后 00:19 继续倒数；`S.serverNow` 就地改写不移动显示 | `logs/test:timer-ui.log`、`screenshots/test:timer-ui/artifacts/ui/action-timer-*.png`（17） |
| 5 | `npm run test:interaction-ui`（interaction-ui） | 16:23:09 | 16:24:02 | 0 | `passed:true`，**13 个场景全部 ok**（1、2、3、4、5、5b、6、7、8、9、10、11、12），`browserErrors:[]` | `logs/test:interaction-ui.log`、`screenshots/interaction/*.png`（21） |

- 退出码均 0，`failed=0`，末行 `git diff --exit-code HEAD -- .` 通过；`matrix.out` 记录本轮目录与退出码。
- 截图副本规则与 T0 相同（`find artifacts/ui artifacts/settlement-ui -newer started-<step> -exec cp --parents`）；`settlement-ui` 的 5 张 PNG 在 `test:ui` 窗口内产生（`artifacts/settlement-ui` 文件时间在 test:ui 开始之后），因此归档在 `screenshots/test:ui/artifacts/settlement-ui/`；`screenshots/test:interaction-ui/` 为空，因为交互截图由 `INTERACTION_UI_OUTPUT` 直接写入 `screenshots/interaction/`。`screenshots/typecheck/` 为空。总计 101 张截图。
- 浏览器异常：`ui-smoke` 输出 `browserErrors: []`；`settlement-ui` 未单独输出该字段（脚本以 `passed:true` 退出 0）；`action-timer-ui` `browserErrors:[]`；`interaction-ui` `browserErrors:[]`。全部无 `Runtime.exceptionThrown`。

### 3.1 H01—H09、A10 与既有交互逐项结论（全部为实测证据，未放宽/删除断言）

| 编号 | 状态 | 本轮实测证据（文件 · 断言） |
|---|---|---|
| H01 | PASS（渲染层） | `test/ui-smoke.mjs`：真实建房/8 人名单/机器人难度（`seat-difficulty`）、`#turnBanner`/`#turnTimer` 经 `notifySnapshot` 由 Vue 渲染、5 种地图（small→epic/twin 渲染截图）、`#boardSubtitle`（`19 块地形 · 9 座港口`）；`#gameGoal` 文本 `${players} 位玩家 · 目标 ${targetVP} 分`、`#hRoom`/连接文案为 `test/frontend-hud.test.js` 的 `hud:` 单元用例（`connection labels and offline class follow the reactive status`、`sidebar goal counts players and target VP`）。终局结算见 `settlement-ui` 23 项。 |
| H02 | **PASS（无条件必过，缺陷关闭）** | `test/action-timer-ui.mjs` 在首次真实摆放快照后 ~3.25 s 采样，无手动重绘：总时长 `00:00:00→00:00:03`（advanced 3）、行动倒计时 `00:30→00:27`（counted 3）、`same:true`、`visible:true`；T0 的 `PHASE4_PROBE_DURATION` 门控已在 T1 删除，断言保留。另：刷新/断线重连保持 deadline；`S.serverNow` 就地改写不移动 `#turnTimer`/`#gameDuration`。 |
| H03 | PASS | `test/interaction-ui.mjs` 场景 8/9：活动计时器下 `#turnTimer` 在两次 `notifySnapshot`、两次 `togglePick('road')` 及再发布快照后是同一节点（`#turnTimer` 计数 1）；`keyListeners()` 捕获阶段 keydown 仅 Vue 对话框/提案/结算层 2–3 个；帮助/统计重复开关后焦点回到 opener（`activeInfo().id`）；`action-timer-ui` 1024/768/640 页头无溢出、计时牌不与控件重叠、无沙漏徽章。 |
| H04 | PASS | `test/ui-smoke.mjs` T2 段：`#bankBar` 标题 `银行储备  / 每种共 29 张`，库存 `0/29/3/12/0` 原样（实际 0 不回填 29），逐资源 title；缺失 `bank` 时回填 29；`#badgeBar` 等待文案/持有者 `· 7 段`/骑士团名原样；银行图 `error` 回退 `/assets/wood.svg` 且其余仍为水彩图；`#deckLeft` 在 T3 段断言（见 H06）。 |
| H05 | PASS | `test/ui-smoke.mjs` T2 段：空 `tally` → `共 0 次`、11 行全 `0.0%`、无 NaN/Infinity/undefined、理论线存在；`{6:1,7:2,8:1}` → 11 行 2–12、`25.0%/50.0%/25.0%`、🔥标记、理论线与 `tally` 无关；关闭再打开读取最新（`共 4 次`、`100.0%`、条宽上限 100%）；新 `id` 对局清零。 |
| H06 | PASS | `test/ui-smoke.mjs` T3 段（80 条夹具、真实 `ws.onmessage`）：新在前的键控行、普通/`bot-thought`/`bot-fallback` 标记与类、工具白名单+最多 2 项、特殊字符（`<img onerror>` 不生成元素、引号/箭头原文）；3 条同毫秒重复全部保留、无重复 key 警告；`#log` 可滚动；近顶部插入保持 scrollTop 0 且窗口保持 80；历史位置锚点（首可见行文本+偏移）插入后 2px 内恢复；大滑动裁剪后回退合法边界；进度更新不重建日志行不移动 scrollTop；新局回到顶部、空日志新局回顶。单元侧 `frontend-hud` 7 个 T3 用例覆盖重叠键复用/80 窗口滑动/同毫秒/跨局。 |
| H07 | PASS | `test/ui-smoke.mjs` T3 段：`bot-progress` 实时显示座位名、阶段、白名单工具（`secretTool` 忽略）、无工具提示；旧 run 迟到 `done` 不清当前进度；异局进度忽略；当前 run `done` 隐藏；断线清空并可重连；新局/胜者清空后迟到进度仍隐藏；日志与进度文本无私有字段。 |
| H08 | PASS | `test/frontend-hud.test.js`：`idle→已连接`、`connecting→连接中+offline`、`connected→已连接`、`disconnected→连接断开+offline`、`rejected→未连接+offline`；`canEndAiGame` 仅 `started && isHost && mode==='ai-only'`（非房主/非 ai-only/未开始/空值均 false）；邀请链接保留 `&watch=1` 与剪贴板失败回退。浏览器侧 `ui-smoke` ai-only 房间/观战令牌隔离/角色切换重载；`settlement-ui` 观战视图无私有手牌。 |
| H09 | PASS | `test/ui-smoke.mjs` T2 段：390×844 下 `#statsBtn` 自动展开抽屉（`info-open`、`aria-expanded=true`、按钮文案 `收起信息 ×`、`pointer-events:auto`）；关闭统计不强制收起；`#mobileInfoBtn` 切换并同步 `aria-expanded`/文案/`pointer-events`；844×390 旋转往返无溢出且 `#playerCards .pcard`、`#board` canvas、`#side` 节点不变、`spectating/hidden/inert` 未被触碰；320/768 无溢出、触控目标 ≥39×43、关闭抽屉不遮挡控件。`action-timer-ui` 320/390 计时牌适配。 |
| A10 | PASS | `test/frontend-startup-ui.mjs`（由 `interaction-ui` 场景 10/11/12 调用）：缺 `#vueModalHost` → 0 连接、已挂载面板全部释放、大厅 `游戏加载失败`、visibility/online 不再连接；`DialogHost.onMounted` 注入异常 → 0 连接、部分挂载全部释放、`katanDialogs.open('help')===false`、无残留 overlay、`ws===null`；延迟 `board.js` 启动 → `game.js` 先于 `board.js` 求值且不查询对话框节点、`ws===null` 直至令牌恢复、恢复 1 个 socket、无经典脚本启动错误；T1 删除旧写者后新增断言：`renderHeader/renderDuration/renderTurnTimer/renderHeaderTimer/renderClock/connectionStatus/copyLink/renderStats/renderGameGoal/renderSidebar/renderBotProgress` 均不存在、`__katanTurnTimer` 为 `undefined`。Node 侧 `duration computed tracks the shared clock without any interval`（仅共享 interval + 可见性监听）。 |

**既有交互回归（未迁移区域）**：`interaction-ui` 13 个场景全部通过，覆盖：
1. 普通弹窗生命周期、焦点、Tab 陷阱、Escape、遮罩；真实点击操作栏（`#actionbar .rollbtn` 禁用说明、`openTrade()` 打开 Vue 交易面板）；
2. 交易草稿跨同局快照保留、步进器上限；
3. 银行交易一次精确 `act` 载荷并到达服务器一次；
4. 提案载荷、真实双击、overlay 关闭/重开策略、同配方再提案；
5. 发展卡对话框状态/悬停/键盘/触屏长按/清理；5b 发展卡动作最新可用性、银行选择、门闩载荷、换座换回合；
6. 弃牌对话框选择、精确载荷、不可关闭策略；
7. 抢牌对话框 Escape 不关、遮罩关、重渲染重开；
8. 显示倒计时：页头与交易输入共用快照锚定时钟；
9. 对话框归属：唯一 Vue `#modal/#modalCard`、焦点、键盘、结算、动作桥（含“经典页写入者已删”断言 `renderHeader/renderDuration/renderTurnTimer/renderHeaderTimer/renderClock` 不存在、`__katanTurnTimer` 不存在；`#turnBanner` 为 Vue 组件且 `#turnTimer` 为稳定 `ActionTimer` 子节点，同局快照与 `togglePick` 后节点不变）；
10. 缺宿主占位安全失败；11. 挂载异常释放部分挂载；12. T7 经典脚本无对话框节点也可求值、`DialogHost` 后挂载。
`ui-smoke` 另验证：交易清单/不可用原因、八人侧栏、回合卡排序动画（含 reduced-motion）、dock 悬停放大不改布局、ai-only/混合八人房、座位难度上限、角色切换重载、观战令牌隔离、观战房主重载、骰子居中/回位/去重/取消/降级动画、水彩地形/海面/海岸层/资源图标/发展卡图、资源飞行动画不干扰减动画、地形绘制耗时小样本（`terrainDrawMs`: small 0.85 / medium 0.94 / large 1.14 / epic 2.43 / twin 2.08 ms，仅记录不作性能结论）；`settlement-ui` 23 项（Vue 面板所有权、稳定更新、重开重试/断线重试、私有手牌清除、房间重置、全屏结算、木纹背景、奖杯、居中排版、冠军排名、共享名次、分项、行展开、关闭重开、Escape 焦点返回、房主等待、非房主等待、观战视图、390/320/横屏、下一局关闭）。

## 4. 范围核对：旧写入器删除与保留的过渡路径

- `git grep -nE 'renderHeader|renderDuration|__katanTurnTimer|renderSidebar|renderStats|renderBotProgress|renderHeaderTimer|renderTurnTimer|renderClock|turnTimers|turnTimerHost' -- frontend test index.html` 仅命中测试中“断言这些全局不存在”的两处（`test/frontend-startup-ui.mjs:39`、`test/interaction-ui.mjs:1238`）；`frontend/**` 与 `index.html` 零命中。`frontend/legacy/game.js` 中 `#statsBtn/#mobileInfoBtn/#endGameBtn/#shareBtn/#helpBtn` 的 `.onclick` 赋值与 `renderHeader/renderDuration/renderSidebar/renderStats/renderBotProgress/connectionStatus/copyLink/resourceIcon/BOT_TOOL_LABELS/BOT_PHASE_LABELS/BANK_SIZE` 均已删除；`frontend/main.ts` 的 `turnTimers` WeakMap/`__katanTurnTimer` 已删除；`frontend/bridge/legacy.ts` 的 `Presentation.renderBotProgress/connectionStatus/copyLink` 与 `onConnection` 的旧标签写入已删除（连接状态只写 reactive ref）；T2 的 `window.toggleStats` 过渡引用已替换为 `GameHeader` 内的 `toggleStatsPanel` 单一事件。
- `git diff 332fa27 HEAD -- frontend/legacy/board.js` 为空（`frontend/legacy/board.js` SHA-256 `0517c041a9b0683c205805b13e2dcb7bb89509baee1803705f2444425add23a9` 与基线相同）。
- `git diff --exit-code 332fa27 HEAD -- game bots bot.js config.js server.js server package-lock.json package.json` 退出 0；`git diff --check 332fa27 HEAD` 退出 0。
- `frontend/legacy/game.js` 相对基线保留的过渡路径（T4 后仍按方案属经典实现）：`renderActionBar`（操作栏模板与内联 `onclick`：`act({type:'roll'})`、`togglePick`、`openTrade()`、`act({type:'endTurn'})`、`act({type:'buyDev'})`、over 状态 `send({type:'restart'})`/`openResultScreen()`）、`window.togglePick`、`act()` 与 `let actionPending` 门闩、`beforeSnapshot/afterSnapshot/disconnected/presentError`、建造预览 IIFE（`hideBuildPreview/placeBuildPreview/showBuildPreview/queueBuildPreview` 与指针/键盘/窗口监听、长按计时器）、`renderHint`、`renderBuildConfirm`、`renderModals`（`window.katanDialogs` 转发）、`window.openCards/openYear/openMono/openTrade/closeModal`、`focusOperationEntry`、Escape 棋盘分支、骰子运动（`renderDiceStatic/startDiceMotion/stopDiceMotion`，由 `syncDiceStatic()` 在 `render()` 中驱动）、资源生产动画（`buildProductionRail/runProductionToken/finishProductionMotion`、`#productionRail/.resource-token/#productionAnnounce`）、`matchMedia('(prefers-reduced-motion: reduce)')` 监听、`icon()` 等内联 SVG（仅保留 settlement/city/cards/trade/end/wheat/mono/dice；`road`/`knight` 图标仅旧侧栏使用，已随写入器移除）。`board.js` 的 canvas、缩放/平移/捏合、触屏、强盗移动、高亮、`confirmBoardAction/cancelBoardAction` 未改动。
- 旧统计/移动监听：`game.js` 不再有 `#statsBtn.onclick`/`#mobileInfoBtn.onclick`，`#diceStats.hidden` 与 `#game.info-open` 只由 `GameSidebar`（`hud.ts` 的 `statsOpen/infoOpen` 单一写入）修改；`index.html` 的 `#gameHeader`、`#boardCaptionHost`、`#sidebarHeadingHost`、`#logBox`、`#mobileInfoBtnHost` 为固定空宿主，Vue 保持原 ID/类/无障碍属性（`ui-smoke`/`interaction-ui` 的既有断言全部通过）。

## 5. 构建、两种发布形式与启动检查（方案 8.2，在干净 `3252627` 工作区、矩阵之后执行）

本轮目录：`artifacts/phase4-delivery/3252627f2e6d986111b5e94ffca7d64d87c103be/20261227T162454Z-fLWqd7/`。命令退出码见同目录 `checks.tsv`。

| # | 命令 | 开始 (UTC) | 结束 (UTC) | 退出码 | 结果 | 日志 |
|---:|---|---|---|---:|---|---|
| 1 | `npm run build`（typecheck → vite build → `scripts/build-sea.mjs`） | 16:24:54 | 16:25:05 | 0 | `dist/katanpro-linux-x64` 生成；postject 9 行 `warning: Can't find string offset for section name '.note.100'/.note'` 原样保留（与第三阶段一致，未过滤） | `logs/build.log` |
| 2 | `node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64` | 16:25:05 | 16:25:06 | 0 | `sea smoke passed: compiled Vue assets, legacy renderer, terrain, room API and WebSocket`（stderr 为空） | `logs/sea-smoke.log` |
| 3 | `npm run release`（typecheck → vite build → `scripts/release.mjs`） | 16:25:06 | 16:25:12 | 0 | `dist/katanpro-release/` 生成，`文件总量：4.00 MiB` | `logs/release.log` |
| 4 | `du -sb --apparent-size dist/client dist/katanpro-release dist/katanpro-linux-x64` | 16:25:12 | 16:25:12 | 0 | `3945487 dist/client`、`4197819 dist/katanpro-release`、`127208640 dist/katanpro-linux-x64`（`du` 仅目录复核；普通文件字节见 §6） | `logs/du.log`、`file-list.txt` |
| 5 | `cmp dist/client/index.html dist/katanpro-release/dist/client/index.html` | 16:25:12 | 16:25:12 | 0 | 字节一致（SHA-256 `9498ebda81abb29d1d7722d643065f081625f432ef29ff11ab698f935904ac82` 两者相同） | `logs/cmp.log` |
| 6 | `sha256sum dist/katanpro-linux-x64 dist/client/index.html` | 16:25:12 | 16:25:12 | 0 | SEA `ba0b7a41…39e40`，index.html `9498ebda…4ac82` | `logs/sha256.log` |
| 7 | `cp -a` SEA/`client`/`katanpro-release`（安装前最小包）到本轮目录；`(cd run_dir && find … sha256sum) > run_dir.sha256` 并 `sha256sum --check` | 16:25:12 | 16:25:13 | 0 | 177 个文件清单 `payload.sha256` 全部 OK（`sha256-check.log`）；另生成全目录 `manifest.sha256`（127 个文件，不含 manifest 自身）并校验通过 | `payload.sha256`、`sha256-check.log`、`manifest.sha256` |
| 8 | `npm ci --omit=dev --prefix dist/katanpro-release` | 16:25:13 | 16:25:14 | 0 | `added 1 package, and audited 2 packages in 2s` + **`1 high severity vulnerability`**（原文见下） | `logs/npm-ci-prod.log` |
| 9 | `npm ls --omit=dev --prefix dist/katanpro-release` | 16:25:14 | 16:25:14 | 0 | `└── ws@8.21.3`（唯一直接生产依赖） | `logs/npm-ls-prod.log` |
| 10 | `node scripts/smoke-deployment.mjs release dist/katanpro-release` | 16:25:15 | 16:25:15 | 0 | `release smoke passed: compiled Vue assets, legacy renderer, terrain, room API and WebSocket`（stderr 为空） | `logs/release-smoke.log` |

- `npm ci` 告警原文（逐字，来自 `logs/npm-ci-prod.log`）：
  ```
  added 1 package, and audited 2 packages in 2s

  1 high severity vulnerability

  To address all issues, run:
    npm audit fix

  Run `npm audit` for details.
  ```
  该提示来自现有 `package-lock.json` 锁定的依赖元数据（与 T0/第三阶段相同），**本阶段未自动升级依赖、未运行 `npm audit fix`、未修改锁文件**，留作后续独立评估。
- 两种产物实启均使用独立临时端口与 `CATAN_AI_*` 置空；未连接现有房间。首次基线本轮未重做构建（T0 基线记录见 [docs/PHASE4_BASELINE.md](PHASE4_BASELINE.md)）。
- 安装后 `dist/katanpro-release/node_modules`：20 个文件 / 151635 字节（仅 `ws` 与其 README/LICENSE/package.json 及 `.package-lock.json`）；安装前的归档副本保留在 `katanpro-release/`（不含 `node_modules`）。
- 平台：仅 Linux x64 构建与启动；macOS/其他平台 SEA 未验证。

## 6. 体积（同口径，8.1）与产物哈希

测量对象为本轮 `3252627` 构建（`dist/client` 与 `dist/katanpro-release` 均来自同一构建，`cmp` 一致）。方法与第三阶段相同：从 `index.html` 的 `<script type=module src>` 与 `<link rel=stylesheet>` 确定入口 JS/CSS，并从入口 bundle 解析两个 `?url` 经典脚本动态块 `game-*.js`、`board-*.js`；每个文件独立使用 Python `gzip.compress(data, compresslevel=9, mtime=0)` 后求和。T0 数值取自 [docs/PHASE3_VALIDATION.md](PHASE3_VALIDATION.md) §5 的 Phase 3 最终构建（产品基线 `332fa27` 即稳定目录 `55d46cc`；本轮产品基线在改动前与其相同）。

| 指标 | T0（Phase 3 最终构建） | 阶段 A（`3252627`） | 差值 | 变化 |
|---|---:|---:|---:|---:|
| 活跃 JS/CSS 原始字节（4 个文件） | 322970 | 329754 | +6784 | +2.10% |
| 活跃 JS/CSS 逐文件 gzip | 106387 | 109145 | +2758 | +2.59% |
| `dist/client` 全部文件 | 46 个 / 3939810 字节 | 46 个 / 3945487 字节 | +5677 | +0.14% |
| 最小发布目录（不含 `node_modules`，安装前） | 65 个 / 4192142 字节 | 65 个 / 4197819 字节 | +5677 | +0.14% |
| Linux x64 SEA（含 Node 24.15.0 运行时） | 127208640 字节 | 127208640 字节 | 0 | 同版本 Node 运行时不变 |
| `index.html`（单列，不计入 JS/CSS 合计） | — | 2455 raw / 1088 gzip | — | — |

逐文件（`metrics.json` 的 `active_files`/`per_role_delta_vs_t0`）：

| 角色 | 阶段 A 文件 | 原始字节 | gzip 字节 | T0 原始 | T0 gzip | Δraw | Δgzip |
|---|---|---:|---:|---:|---:|---:|---:|
| 入口 JS | `assets/index-BbdCKVYP.js` | 168310 | 63430 | 154469（`index-BH1Hm5m3.js`） | 58018 | +13841 | +5412 |
| 入口 CSS | `assets/index-L9AtfjBw.css` | 83423 | 19619 | 83384（`index-Dfic8DKs.css`） | 19606 | +39 | +13 |
| 动态经典 `game` | `assets/game-CoyOE2QW.js` | 41152 | 13164 | 48248（`game-Cp_w9ZkT.js`） | 15831 | −7096 | −2667 |
| 动态经典 `board` | `assets/board-DSTfE57L.js` | 36869 | 12932 | 36869（同名同哈希） | 12932 | 0 | 0 |

- 结论边界：活跃 JS/CSS 原始字节与逐文件 gzip **上升**（+6784 raw / +2758 gzip；增加来自 Vue 组件与 `hud.ts`/`share.ts` 进入入口 bundle，`game.js` 经典块相应缩小，`board` 不变）；编译前端与最小发布目录字节也略增（+5677，文件数不变），SEA 不变。**阶段 A 无“体积下降”结论**；行数或构建体积不代表运行性能。
- 产物哈希（SHA-256，同时见交付归档与 `payload.sha256`）：`dist/katanpro-linux-x64` `ba0b7a41e0714fe9ff5f92b145687238c0c288d01309abb42b0601816a239e40`；`index.html`（client 与 release 内同名文件相同）`9498ebda81abb29d1d7722d643065f081625f432ef29ff11ab698f935904ac82`；`index-BbdCKVYP.js` `23781a65fb8505fd09ef87fb916c98a3e2a51ae22e34a7e4a2ff446b4c2905fc`；`index-L9AtfjBw.css` `235a7efdbbe70ecf0d62229e451440ccd5c90546d4494a9ee9d327adb16201c6`；`game-CoyOE2QW.js` `d53d9efa27af2b1066b7e01e45abbe651de5fd79195eb9021d265b0daddb47e8`；`board-DSTfE57L.js` `0517c041a9b0683c205805b13e2dcb7bb89509baee1803705f2444425add23a9`。`dist/client` 46 个文件（含 `assets/ui/` 18 个 WebP 共 1698376 字节）与 `katanpro-release/dist/client` 46 个文件逐一哈希一致（`metrics.json` → `release_dist_client.matches_client_files: true`）。
- 性能/内存/响应/并发类指标（点击→`aria-pressed` 下一帧延迟、JS 堆、监听器、CPU/帧间隔、首屏网络计时）**未测**，不据此评价性能或“轻量化”收益。

### 6.1 页面节点稳定性（8.1 节点指标，实测）

- 方法：`artifacts/verification/phase4/t4-scripts/measure-nodes.mjs`（被忽略的测试测量脚本）：真实 `server.js` + headless Chrome 156 / CDP 1440×960。先真实建房（`low` 规则机器人）并用真实会话 socket 完成摆放进入 play；再通过真实 `ws.onmessage` 状态路径安装冻结的 `test/fixtures/phase4/play-human.json` 快照（保留本局 `id`/`startedAt`/`serverNow`/`timers`，保持本人回合、已掷 3+5=8 的 `rolled:true`、`eventPending:false`、`offer:null`，为可建道路把本人手牌改为 wood4/brick4 并写入 7 个合法道路目标 `["e5","e10","e12","e15","e17","e25","e29"]`——该字面夹具木材 1/砖块 0 无可建道路，因此做了这一“已掷骰且可建道路”的固定场景构造）。对页头 `header.game-header`、`#log`、`.logbox`、`#bankBar`、`#badgeBar`、`#diceStats`、`#actionbar`、`#side`、`#turnBanner`、`#playerCards`、`#mobileInfoBtn`、`#gameDuration`、`#turnTimer` 挂 `MutationObserver({childList:true, subtree:true, characterData:true, attributes:true})`；用 `Input.dispatchMouseEvent` 真实点击 `#actionbar [data-build=road]` 进入/退出道路模式 50 轮，共 100 次点击，每轮等待下一次 rAF 后确认 `aria-pressed`（进入 `true`、退出 `false`）并记录 `pickMode`（`'road'` ↔ `null`）。结果：`node-stability.json`、`logs/measure-nodes.log`（`browserErrors: []`，100 次点击全部生效）。
- 结果（50 轮期间累计）：

| 区域 | 子节点增/删 | 文本节点变更 | 属性变更 | 说明 |
|---|---:|---:|---:|---|
| 页头 `header.game-header` | 0 / 0 | 0 | 0 | 未被重建 |
| 日志 `#log`、`.logbox` | 0 / 0 | 0 | 0 | 未被重建 |
| 银行 `#bankBar` | 0 / 0 | 0 | 0 | 未被重建 |
| 徽章 `#badgeBar` | 0 / 0 | 0 | 0 | 未被重建 |
| 骰子统计 `#diceStats` | 0 / 0 | 0 | 0 | 未被重建 |
| 侧栏 `#side`、玩家卡 `#playerCards`、移动按钮、横幅 `#turnBanner` | 0 / 0 | 0 | 0 | 未被重建 |
| 操作栏 `#actionbar`（经典 `renderActionBar`） | 1500 / 1500 | 0 | 2800 | 每次切换仍整栏重建按钮（T8 范围），符合阶段 A 的经典过渡路径 |
| `#turnTimer` | 0 / 0 | 0 | 0 | 节点同一（`turnTimerSameNode:true`），测量期间无秒数变化 |
| `#gameDuration` | 5 / 5 | 0 | 0 | 每整秒 Vue 替换一次数值文本节点（字符与节点分离统计；非结构重建） |

- 结论：阶段 A 切换道路选择不再替换页头、日志、银行、徽章、统计、侧栏/玩家卡/横幅/计时器子树；操作栏仍按旧路径重建（T8 才迁移），与方案 8.1 判读口径一致。此为单次固定场景测量，不构成性能/内存结论。

## 7. 证据与产物位置

- 矩阵证据目录（ignored，不入库）：`artifacts/verification/phase4/t4/20261227T161934Z-eBsmLJ/`
  - `environment.txt`（HEAD `3252627…`、分支、Node/npm/Chrome、锁文件哈希）、`source.sha256`（206 个跟踪文件）、`checks.tsv`、`logs/{typecheck,test,test:ui,test:timer-ui,test:interaction-ui}.log`；
  - `screenshots/test:ui/artifacts/ui/`（62）、`screenshots/test:ui/artifacts/settlement-ui/`（5）、`screenshots/test:timer-ui/artifacts/ui/`（17）、`screenshots/interaction/`（21，含 `t1-shell-1440x960/1280x720/768x844/390x844/320x568/844x390.png`、`offer-behind-dialog-desktop.png`、`action-timer-header-1024.png` 等）；共 101 张；`screenshots/typecheck/` 与 `screenshots/test:interaction-ui/` 为空；
  - `metrics.json`（体积/哈希/清单，替代交付清单要求的 `metrics.json`）、`node-stability.json`、`logs/measure-nodes.log`；
  - `scenarios.tsv`（编号、视角、局面来源、步骤、预期、实测、状态、证据相对路径）、`actions.json`（场景、目标、脱敏命令、模拟发送/真实网络、发送次数、返回状态与最终页面）、`issues.md`（本轮发现与说明）见 §10。
- 交付产物归档：`artifacts/phase4-delivery/3252627f2e6d986111b5e94ffca7d64d87c103be/20261227T162454Z-fLWqd7/`，含 `katanpro-linux-x64`、`client/`（46）、`katanpro-release/`（65，安装前最小包）、`logs/`（10）、`checks.tsv`、`environment.txt`、`file-list.txt`、`payload.sha256`（177 项，`sha256sum --check` 全部 OK）、`sha256-check.log`、`manifest.sha256`（127 项，校验通过）。被忽略、未入库。
- 脚本（被忽略）：`artifacts/verification/phase4/t4-scripts/{t4-matrix.sh,run-delivery.sh,measure_gzip.py,measure-nodes.mjs,matrix.out,delivery.out}`。矩阵使用方案 5.3 脚本正文（`stage=t4`）。
- 证据文件哈希（SHA-256）：`checks.tsv` `ea9a1c20062d6ffb9f148c7521de3ca940542f6a66a4b6ce04e4e9d6a233e05f`；`environment.txt` `eab8dcacf6e16fe4277172955bcec73835a54e5645d74ca356392677d00eb447`；`source.sha256` `326d06f6e95136dc4be4d50f8c4f705131e244676258129911952ad912a0a287`；`logs/test.log` `d3189558cf957f00d94b52254b0b052db6bca18bb1334b3b43f9cc2b68982b19`；`logs/test:ui.log` `34fb1f1f15f55e58cc02e1e0932a32dfefe62e88742582d4ac149abe89346b73`；`logs/test:timer-ui.log` `87f9342290fa33133555ed445e42428fef2550eb9f14eb3838fda206bec71989`；`logs/test:interaction-ui.log` `fd80c41795f28bd59087357294b7cd627f65f530c7bdc259c591036e36bc6583`；`logs/typecheck.log` `1ec40eed55c373b88a23b54182fe07fca5b11b7b19cb8ee4c04f36c52d78a422`；`metrics.json` `e3022de6ffe32570b485a698b17f4c265081446d06fffac109892cf83f859466`；`node-stability.json` `1b8e5446b64ddf852a06dd71b4ca3b8e0b2502d62f7b8bcb0977f0ff17a7fd23`；`logs/measure-nodes.log` `3a35e96fd4263c7d980b4ba6be989d1fd7d751e71223c5f58ade25451c61dc44`。`scenarios.tsv` `a8c34effabd0267126bfb2ee532e07960f3f6f6595d59dd0a0d65b80d4eb7004`；`actions.json` `7a6ccfbfe3bb243854e30d0ec5f50c380dcbf0f6c7790a285d2084c302bc40f1`；`issues.md` `ea33cbe71291d94b1a3c6b5d881a4316992ee146f92bd99eadef95be3fbaea43`。截图示例：`screenshots/interaction/t1-shell-1440x960.png` `6e0e69c2…7cf9`、`screenshots/test:timer-ui/artifacts/ui/action-timer-header-1024.png` `8d8bd8c6…2217`、`screenshots/test:ui/artifacts/ui/game-desktop.png` `cfcea3b7…d4ef`、`screenshots/test:ui/artifacts/settlement-ui/settlement-desktop.png` `1d10b8db…7350`。

## 8. 稳定目录未改动与“未发布”

- `/data01/shenxf/KaTan-Max` 在 T4 开始与结束时均为：分支 `refactor/vue-lightweight`，HEAD `332fa27290791a5ab977e3a56dad30592fe6f10b`，`git status --short` 仅既存未跟踪 `docs/superpowers/plans/2026-12-27-phase4-worktree.md`，`git ls-files -s` 哈希 `253d557a…bd57f`（与开跑前一致），`.git/index` `3589ba83…0a29`，`dist/client/index.html` `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991`（在线入口哈希）。稳定服务进程未被重启或停止，未向其目录写入任何文件。
- **未合并（阶段 A 停留在 `refactor/phase4`），未发布**：未更新线上 `dist/client`、未替换入口 HTML、未重启服务。`docs/PHASE4_A_VALIDATION.md` 的存在不构成发布记录。

## 9. 限制与未测项

- 仅 Linux x64 本机构建/运行；macOS/其他平台的 SEA 与发布目录未验证。远端 GitHub Actions CI 未在本会话触发。
- 浏览器回归均为单浏览器（单 CDP 页面）夹具/协议驱动路径：交易/发展卡/强制动作多数状态由 `ws.onmessage` 快照安装；节点稳定性测量同样是单次固定场景脚本，不等同两名真人经完整网络的端到端会话。
- 未测量：点击到 `aria-pressed` 下一帧延迟分布（≥5 轮中位数/P95）、JS 堆/节点/监听器计数随时间、CPU/帧间隔、首屏网络耗时与真实 gzip 传输量；`terrainDrawMs` 仅为既有 smoke 的小样本记录。
- 发布目录 `npm ci` 的 `1 high severity vulnerability` 为既有锁文件依赖提示，未升级、未细分审计；`ws` 仍为唯一直接生产依赖。
- `#actionbar` 在阶段 A 仍由经典 `renderActionBar` 每次 `render()` 整栏重建（测量到 50 轮共 1500 增/1500 删及 2800 次属性更新）；这是 T5—T8 的既定范围，不是回归。
- 可选扩展（机器人对局/多棋盘拖动 CPU、帧间隔对比）未做。
- 回退：若后续阶段 B 出现回归，起点为完整受测提交 `3252627f2e6d986111b5e94ffca7d64d87c103be`（可 `git revert` 逆序 `3252627`、`99526ea`、`a675b67` 回到 `4f083aa`）；因未发布，线上无需回退。

## 10. 场景、操作消息与问题清单（交付清单 8.3）

见本目录 `scenarios.tsv`、`actions.json`、`issues.md`；三者由 T4 从本轮日志整理，属被忽略证据，不入库。摘要：H01—H09 与 A10 全部通过；原有交互 13 场景与 26+23 项 featureChecks 全部通过；未发现回归，未删除或放宽既有断言；`actions.json` 中的「动作类」记录均为浏览器内 `window.act`/会话发送桩或真实会话 socket（标注 mock/real），smoke 与 timer 脚本使用真实本地服务器与真实 WebSocket。
