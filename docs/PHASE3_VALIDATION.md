# 第三阶段验证、体积与交付记录

验证日期：2026-12-27 UTC（最近一次完整刷新矩阵 12:28:42–12:33:26 UTC，本地时间 20:28–20:33，受测源码 `e5144b2`，含最终代码审查修复；此前 11:43:07–11:47:49 UTC 的矩阵针对 `40922b1`，其日志作为历史保留）。环境：Linux x86_64，Node.js v24.15.0（`/home/hsd/.nvm/versions/node/v24.15.0/bin`），npm 11.12.1，Google Chrome 156.0.8078.79（headless）。未请求真实大模型。

## 1. 源码、隔离与边界

- 隔离副本：`/tmp/katan-phase3-rest-90l2mad0`，分支 `phase3-continuation`。实现基线 `6ec900dcaa8694b3e2c74a0063ead4f21fbfb0f9`（T7）；T8 提交 `40922b1a7c7bb4fbcbb48daeb2806e9315e2153a`（测试/CI/计划/说明）及其后只改 `docs/PHASE3_VALIDATION.md` 的文档提交；整分支最终审查后的修复提交 **`e5144b2c899d80f9d80862e04cdf762fcd3f624b`**（提案层位于普通弹窗之后可见但不抢焦点/按键/动作，详见 §4）是**最终受测源码**。`e5144b2` 之后仅本文档的刷新提交（最终 HEAD 见同目录 `checks.json` 的 `source.finalDocsHead` 与 `source.docsOnlyCommitsAfterTestedSource`）。相对 `6ec900d`，产品/测试/CI/文档共 12 个文件变化（+410/−70，含 T8 与最终修复；见 §4）；冻结文件、依赖、后端、原样式、Canvas 未变。
- 计划编制基线 `1e45089d9df5cfa970587332bfd4e8d14fe7f7d1` 不在隔离仓库历史中；冻结文件/依赖核对改用已记录的 T1 输入检查点 `253b3aae30c7785eb2284d8e86c00b658caf44de`（`git diff --exit-code 253b3aa -- …`，退出 0）以及只读的 `/data01/shenxf/KaTan-Max` 仓库（`git -C /data01/shenxf/KaTan-Max diff 1e45089 -- package.json frontend/style.css`）。相对 `1e45089`，全部产品增量只有：`package.json` 新增 1 条 script（`test:interaction-ui`），`frontend/style.css` 新增 10 行（T1 的 `#vueModalHost`/隐藏规则），以及隔离仓库之外的根工作区 T1 已实现内容（`index.html`、`frontend/main.ts` 等；现已由主控同步到根工作区）。
- 所有构建、回归、SEA、发布目录和 `npm ci` 只在隔离副本执行。交接前未触碰 `/data01/shenxf/KaTan-Max`、原 `/data01/shenxf/KaTan`、PID 3777436 或线上 `dist/client`；未重启、未发布。只读核对时线上 `/` 返回 200 且仍引用 `assets/index-D2NDJbkH.js`（第二阶段 hash）；PID 3777436 启动时间仍为 Dec 25 22:47:32。原 `/data01/shenxf/KaTan` 除已有 `.git` 状态（仅未跟踪 `docs/superpowers/plans/`）外，工作树中无 2026-12-26 18:55 之后修改的非忽略源文件（按 mtime 只读检查）。交付后根工作区源码与受测副本一致，运行中的 `dist/client` 与服务仍未改变。
- 最终审查通过后，主控已完成根工作区源码交接与版本化产物/证据归档：版本化可运行产物位于 `artifacts/phase3-delivery/final/`（`client`、`katanpro-release`、`katanpro-linux-x64`），证据位于 `artifacts/verification/phase3/`（含 `t8/` 日志与 `metrics.json`、`delivery-20261227T123802Z/source-handoff.json` 及回退源备份），截图位于 `artifacts/phase3-ui/`，报告/审查/检查点归档位于 `artifacts/phase3-delivery/final/reports/`。根工作区源码与受测 `e5144b2`/`f8c2db3` 内容一致；运行中的 `dist/client` 未被覆盖，服务未重启。下文所有隔离路径中的 `artifacts/` 都是 ignored 证据。

## 2. 完成范围（T0—T8）与仍为经典实现的部分

已完成并在隔离副本复核（`docs/PHASE3_REFACTOR_PLAN.md` 勾选状态）：

- **T0/T1** 行为与所有权基线；判别联合弹窗控制器 `state/dialogs.ts`、`DialogHost.vue`、类型化动作桥 `bridge/actions.ts`（只转发单一 `window.act`），启动失败回退。历史见 [PHASE3_T1_VALIDATION.md](PHASE3_T1_VALIDATION.md)，原 T0 所有权表与日志在根 `artifacts/verification/phase3/`。
- **T2** 共享显示时钟 `state/clock.ts`（快照接收锚点 `serverNow + performance.now() - receivedAt`、唯一 250 ms tick、可见性恢复重算）、Vue `ActionTimer.vue` 计时牌；旧 `renderHeaderTimer`/`renderTurnTimer`/`renderClock` 仅剩对局时长文本兼容别名。
- **T3/T4** 银行与玩家交易草稿、提案/回应/结果生命周期、收起栏（`state/trade.ts`、`TradeComposer.vue`、`TradeOfferDialog.vue`、`TradeOfferBar.vue`）；`#offerDialog`/`#offerDialogCard`/`#offerBar` 归 Vue。
- **T5** 发展卡列表、丰收/垄断（`state/development.ts`、`DevelopmentCardsDialog.vue`、`YearOfPlentyDialog.vue`、`MonopolyDialog.vue`）及组件内说明长按。
- **T6** 弃牌、抢牌、帮助（`state/forced-actions.ts`、`DiscardDialog.vue`、`StealDialog.vue`、`HelpDialog.vue`）；强制任务由新快照收敛，不自动重发。
- **T7** 删除经典弹窗 HTML 生成器、旧监听与临时双 card：`DialogHost.vue` 直接渲染 `#modal` 与 `#modalCard`（挂载于 `#vueModalHost`）；结算互斥与 `game.inert` 只由结算生命周期管理；旧入口为薄转发。
- **T8** 本记录、测试加固、CI 接入、完整矩阵、同口径体积、产物实启与证据归档。

仍为经典实现（不在本阶段范围，未迁移）：`frontend/legacy/game.js`（916 行）中的页头/横幅/银行栏/徽章/玩家统计/Bot 进度 HTML、日志 `#log`、操作栏 `#actionbar` 与建造确认/预览/长按、骰子与资源飞行动画、行动门闩 `act`/`actionPending`、棋盘选择与指令 HTML 模板；`frontend/legacy/board.js`（743 行，阶段内未改）的原生 Canvas、缩放/平移/捏合、触屏、强盗移动动画、高亮；`frontend/style.css`（5302 行，仅 T1 的 10 行接入规则）；房间内存存储与后端无改动。新增 TS/SFC 均受严格类型检查；经典 JS 不在 `vue-tsc` 覆盖内。

## 3. 回归矩阵与精确结果（最终一次完整顺序运行）

每次运行使用独立 headless Chrome 与本地测试服务（临时端口、临时 profile），`UI_CHROME_STARTUP_TIMEOUT_MS=45000`。命令、UTC 开始时间、耗时和退出码取自 `artifacts/verification/phase3/t8/checks.json` 的 `lastRun`，原始 stdout+stderr 见同名日志。

| # | 命令 | 退出码 | 耗时 | 实际结果 | 日志 |
|---:|---|---:|---:|---|---|
| 1 | `npm run typecheck` | 0 | 3.3 s | `vue-tsc --noEmit` 零错误 | `typecheck.log` |
| 2 | `node --test test/frontend-interactions.test.js test/frontend-session.test.js test/frontend-development.test.js test/frontend-forced.test.js` | 0 | 0.8 s | 49 通过 / 0 失败 / 0 跳过 / 0 取消（交互 20、会话 20、发展卡 5、强制 4；Node 报告 `duration_ms 742`） | `focused-node.log` |
| 3 | `npm test`（先 `build:client`，再 `node --test test/*.test.js`，22 个文件） | 0 | 32.8 s | **196 通过 / 0 失败 / 0 跳过 / 0 取消**（Phase 2 为 150；`40922b1` 为 193；最终修复新增 `frontend-offers` 3 项，offers 9→12）。覆盖 T2—T6 Node 文件：`frontend-interactions` 20、`frontend-session` 20、`frontend-development` 5、`frontend-forced` 4、`frontend-trade` 5、`frontend-offers` 12 | `npm-test.log` |
| 4 | `npm run test:ui`（`build:client && node test/ui-smoke.mjs && node test/settlement-ui.mjs`） | 0 | 130.7 s | 主界面 `passed:true`、`browserErrors:[]`（7 视口、6 项触屏、23 项 featureChecks 等）；结算脚本 23 项全部通过（`settlement-ui.mjs` 按 T7 已更新的当前版本运行，本阶段 T8 未改；原有检查项保留） | `ui.log` |
| 5 | `npm run test:timer-ui`（`build:client && node test/action-timer-ui.mjs`） | 0 | 45.9 s | `passed:true`，`browserErrors:[]`；刷新前后 deadline 相同，同页断线重连后继续计时 | `timer-ui.log` |
| 6 | `npm run test:interaction-ui`（先 `build:client`，再 `node test/interaction-ui.mjs`） | 0 | 51.5 s | 13 个场景（1–8、9、10、11、12）全部 ok，`browserErrors:[]`；场景 9 含最终修复的提案层位于普通弹窗之后、焦点/按键/动作守卫与收起栏断言 | `interaction-ui.log` |
| 7 | `npm run build`（typecheck + build:client + `scripts/build-sea.mjs`） | 0 | 10.7 s | 生成 `dist/katanpro-linux-x64`（127208640 字节）；postject 的 9 行 `warning: Can't find string offset for section name '.note.100'/.note'` 原样保留、未过滤 | `build.log` |
| 8 | `node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64` | 0 | 0.3 s | 真实启动 SEA：`/api/rooms`、HTML、编译 Vue 入口及两个经典脚本、地形资源、`/ws` 首条 `created` 消息全部通过，stderr 为空 | `sea-smoke.log` |
| 9 | `npm run release`（typecheck + build:client + `scripts/release.mjs`） | 0 | 5.7 s | 生成 `dist/katanpro-release/`，输出「文件总量：4.00 MiB」 | `release.log` |
| 10 | `npm ci --omit=dev --prefix dist/katanpro-release` | 0 | 1.8 s | `added 1 package, and audited 2 packages`；npm 同时报告既有依赖树的 `1 high severity vulnerability`（见 §7） | `npm-ci-prod.log` |
| 11 | `npm ls --omit=dev --prefix dist/katanpro-release` | 0 | 0.3 s | `└── ws@8.21.3`（唯一直接/已安装包；`node_modules` 下只有 `ws` 与其元数据 `.package-lock.json`，无开发依赖） | `npm-ls-prod.log` |
| 12 | `node scripts/smoke-deployment.mjs release dist/katanpro-release` | 0 | 0.4 s | 同一组真实页面/静态资源/API/WebSocket 断言通过，stderr 为空 | `release-smoke.log` |
| 13 | `python3 artifacts/verification/phase3/t8/scripts/check-ci.py`（补充） | 0 | 0.1 s | PyYAML 解析通过：12 个 step，含原有全部命令与新 `Run interaction browser regression`；`timeout-minutes: 15` 未改 | `ci-yaml-check.log` |

首次完整矩阵（11:43–11:47 UTC，源码 `40922b1`）之前曾发生两次测试侧问题并已修正（其日志在 `prev-e5144b2/` 中保存）。最终修复 `e5144b2` 合入后，按 [final-fix-report] 在 20:28–20:33 UTC 对全部 13 步再次重跑：以上表格与 §5/§8 数字、哈希均来自此次新矩阵；最终刷新矩阵无失败步骤，未修改 CI 与既有修复。历史段落如下：

1. `npm run test:timer-ui` 在 `test/action-timer-ui.mjs` 的时长文本断言上失败（`00:00:08` 对 `00:00:07`；首轮 `timer-ui.log` 已由最终通过日志覆盖，原始失败输出按原记录保存为 `timer-ui-first-run-failure.log`（重建记录，非原始重定向文件），前后试跑见 `timer-ui-rerun1/2.log`）。原因：T7 后 `render()` 的时长文本改为读取共享显示时钟 `displayServerNow()`，而 T7 的断言把修改 `S.serverNow += 30000` 前的旧字符串与修改后相隔若干毫秒重绘的值比较，跨整秒时差分 1 秒。修正仅限测试：修改 `S.serverNow` 后不重设时钟锚点，按与 `clock.ts` 相同的锚点公式（`Date.parse(ISO)` 毫秒差）独立计算 `#turnTimer` 与 `#gameDuration` 的期望值并精确比较，不再比较两次墙钟采样；未改任何产品代码或断言意图。最终运行通过（`timer-ui-rerun1.log` 记录开发中一次 `NaN:NaN` 的测试计算错误，已在 `rerun2`/最终日志前修正）。
2. 首轮交互回归（`matrix-run2.out`，失败日志 `interaction-ui-failed-rerun2.log`）新增的 `#turnTimer` 同节点断言在无计时器的夹具状态下取不到可见计时牌；修正为先用同局活动计时器夹具（`actionSeconds:60`、`deadline: serverNow+40000`）等待 `你的回合` 可见计时牌，再连续两次 `renderHeader()` 并断言仍是同一节点，然后恢复无计时器的人类回合夹具。产品代码未改；`interaction-ui-rerun3.log` 与最终 `interaction-ui.log` 均 13/13 通过。

## 4. 测试、CI 变更与最终审查修复

- `test/frontend-development.test.js`：新增 T5 评审遗留用例「mixed year picks keep click order and reject after the second resource runs out」——用真实 `createYearSelection()`/`window.act` 桩依次 `pick('wood')`、`pick('brick')`，断言 `selected` 顺序、提交前 `bank.brick=0` 时 `confirmReason()/submitYear()` 均返回「银行资源不足」且没有发出任何命令，恢复库存后唯一载荷 `{type:'playYear', r1:'wood', r2:'brick'}`。发展卡定向文件 5 项通过；`npm test` 193 项。
- `.github/workflows/ci.yml`：在既有 typecheck、`npm test`、`npm run test:ui`、`npm run test:timer-ui` 之后、SEA 构建之前新增 `Run interaction browser regression`（`npm run test:interaction-ui`，`UI_CHROME_STARTUP_TIMEOUT_MS: 45000`，与主浏览器步骤一致）。脚本自带 `build:client`，无需新增依赖或锁文件变更；作业 `timeout-minutes: 15` 保持，本地以独立步骤计时估算总计约 4.6 分钟（Node 24 / ubuntu-latest 的 GitHub 托管机性能与 Chrome 版本未在本机验证）。未在 GitHub Actions 上实际触发远端流水线，仅本地解析并逐步执行相同命令。
- `test/interaction-ui.mjs`：删除场景 9 中无操作的 `(()=>{const s=document.createElement('script');return true})()` 前缀（保留其后实际的 `#modal`/`#modalCard` 无内联 style 断言）；新增 `renderHeader()` 两次重写横幅后 `#turnTimer` 仍是同一 Vue 节点且页面只有一个 `#turnTimer` 的断言（活动计时器状态下）。
- `test/action-timer-ui.mjs`：见 §3 的时长锚点断言修正（T7 后时钟口径变化带来的测试侧时序脆弱性）。
- **最终整分支审查修复（T8 之后，`e5144b2c899d80f9d80862e04cdf762fcd3f624b`）**：修复「普通弹窗打开时提案层被隐藏的回归」。`frontend/state/trade.ts` 将 `blocked()` 拆为 `suppressed()`（仅强制任务含已收起的抢牌与结算抑制提案层）与 `actionBlocked()`（普通弹窗、强制任务、结算都拒绝 `submitOffer` 的 accept/reject/cancel）；`frontend/state/dialogs.ts` 新增 `offerOwnsTop()`；`frontend/components/game/dialogs/TradeOfferDialog.vue` 仅在 `offerOwnsTop()` 时把焦点移到 `#offerDialogCard` 并处理 Tab/Escape。结果：普通弹窗打开时 `#offerDialog`/`#offerBar` 仍可见在 `#modal` 之下（z-index 38<40）但不拥有焦点、按键或动作；关闭普通弹窗后恢复；强制执行/结算仍抑制。`test/frontend-offers.test.js` 更新既有断言并新增 3 个用例（`frontend-offers` 9→12，`npm test` 193→196），`test/interaction-ui.mjs` 场景 9 更新/新增弹窗背后的整层可见性、命中、焦点与 Tab、收起栏、强制弃牌抑制等断言（13 场景）；除此之外无其他产品改动。相对 `6ec900d` 的产品差异因此是 `frontend/state/trade.ts`、`frontend/state/dialogs.ts`、`frontend/components/game/dialogs/TradeOfferDialog.vue` 三个文件（与 `40922b1` 时段的产品零差异已失效）；冻结核心、服务器、`board.js`、样式、`package.json`、锁文件仍零差异。修复报告与审查日志见 `.superpowers/sdd/final-fix-report.md` 与 `artifacts/verification/phase3/final-fix/`（其目标截图另存 `screenshots/final-fix/`）。
- 文档：本文件（新增）、`docs/PHASE3_REFACTOR_PLAN.md`（状态与 T0—T8 勾选，保留历史说明）、`docs/REFACTOR.md` 与 `README.md`（第三阶段完成边界、验证入口与命令）。未改 Phase 1/2 文档、未改 `game/`、`bots/`、`bot.js`、`config.js`、`server.js`、`server/static.js`、`frontend/legacy/board.js`、`package.json`、`package-lock.json`。未处理的可选项见 §9。

## 5. 轻量化实测（同口径，Phase 3 最终构建 vs Phase 2 只读基线）

基线来源：`/data01/shenxf/KaTan-Max/artifacts/verification/phase2/metrics.json`（只读，`verified_at_utc` 2026-12-26T07:46:31Z，`source_commit ed8b48a`）。本机重测该只读目录中第二阶段四个活跃文件 `index-D2NDJbkH.js`、`index-Dv82yeOn.css`、`game-5eBf3HhE.js`、`board-DSTfE57L.js`，原始 310728 字节、逐文件 gzip 100076 字节与记录完全一致。Phase 3 使用最终一次干净构建的隔离 `dist/client/`（无旧 hash 残余）、`dist/katanpro-release/`（不含 `node_modules`）与 `dist/katanpro-linux-x64`；脚本 `artifacts/verification/phase3/t8/scripts/measure.py` 生成 `metrics.json`，`check_metrics.py` 独立复算并与基线常量、差值、磁盘文件、哈希和发布副本一致性核对（退出 0，`metrics-check.log`）。

| 指标 | Phase 2 | Phase 3 | 差值（P3−P2） | 变化 |
|---|---:|---:|---:|---:|
| 活跃 JS/CSS 原始字节（同口径 4 个活跃 bundle） | 310728 | 322970 | +12242 | +3.9% |
| 活跃 JS/CSS 逐文件 gzip（Python 9 级，`mtime=0`） | 100076 | 106387 | +6311 | +6.3% |
| 编译前端 `dist/client` 全部文件 | 46 个 / 3927968 字节 | 46 个 / 3939810 字节 | − / +11842 | 文件数 0，+0.30% |
| 最小发布目录（不含 `node_modules`） | 65 个 / 4180217 字节 | 65 个 / 4192142 字节 | − / +11925 | 文件数 0，+0.28% |
| Linux x64 SEA（含 Node 24.15.0 运行时） | 127208640 字节 | 127208640 字节 | 0 | 同版本 Node 运行时不变 |

- 活跃集合的取法（与 Phase 2 相同的 4 个活跃 bundle，含动态加载的经典 `game`/`board` 脚本）：Phase 2 基线为 `index-D2NDJbkH.js`、`index-Dv82yeOn.css`、`game-5eBf3HhE.js`、`board-DSTfE57L.js`。Phase 3 最终构建（`e5144b2`）为 `dist/client/index.html` 直接引用的 `<script type=module src>` 入口 `assets/index-BH1Hm5m3.js`（154469 raw / 58018 gzip）与 `<link rel=stylesheet>` 样式 `assets/index-Dfic8DKs.css`（83384 / 19606），加上入口 JS 内以 Vite `?url` 内嵌地址动态加载的两个经典脚本 `assets/game-Cp_w9ZkT.js`（48248 / 15831）与 `assets/board-DSTfE57L.js`（36869 / 12932）；它们不是 `index.html` 的字面标签，但由入口立即动态加载并计入活跃集合（脚本从入口 bundle 中解析出唯一 `assets/game-*.js`、`assets/board-*.js` 引用并逐一实测）。`index.html` 本身 3562 字节 / gzip 1548 列在 `metrics.json` 的 `document_html`，不计入 JS/CSS 合计；其余 42 个文件为图片/SVG/字体等美术资源。只统计入口+CSS 两个字面引用会得到 237738/77571，这不是与 Phase 2 同口径的数字，不用于结论。测量首版曾只取入口与 CSS 两个字面引用；经复核已将 `metrics.json` 与核对脚本统一为上述 4-bundle 口径，并以本表为准。相对 `40922b1` 的上一版 4-bundle 数值（322855/106334、编译 3939695、发布 4192027、SEA 127208640），最终修复只使入口 JS 略增（305/53 字节 raw/gzip），其余三文件、编译/发布的文件数与 SEA 字节未变；旧版 4-bundle 日志已保存在 `prev-e5144b2/`。
- 口径：每个文件独立调用 Python `gzip.compress(data, compresslevel=9, mtime=0)` 后求和；与 Phase 2 记录一致。Node/Vite zlib 的压缩结果不同，未混用。逐文件压缩不等于首屏网络传输量（未计 HTTP 头、TLS/压缩协商、非压缩资源与缓存），未做网络或首屏计时。
- 发布核对：`dist/katanpro-release/dist/client/index.html` 与 `dist/client/index.html` 字节一致（SHA-256 `61cf5438…c991`，见 §8），发布包含全部 46 个编译文件（含 `dist/client/assets/ui/` 18 个 WebP 美术，共 1698376 字节）；无测试/TypeScript/Vue 源码/构建配置；非前端文件为 README、LICENSE、DEPLOY、`.env.example`、`package.json`、`package-lock.json`、`server.js`、`server/static.js`、`config.js`、`bot.js`、`game/` 3 个运行时文件、`bots/` 6 个运行时文件。`node_modules` 不在上述 65/65 统计内（安装后 20 个文件 / 151635 字节，仅 `ws`）。
- 结论边界：与 Phase 2 相同的 4 个活跃 bundle 口径下，Phase 3 的 JS/CSS 原始字节与逐文件 gzip **均增加**（+12242 字节即 +3.9% raw、+6311 字节即 +6.3% gzip）；编译前端全部文件与最小发布目录字节也略增（新增 Vue 控制器/组件与样式；46/65 文件数不变，`board.js` 内容未变），SEA 不变。行数与 bundle 字节变化不代表整个项目代码量或性能变化；**未做** CPU、常驻内存、并发容量或首屏耗时测试，不断言任何性能/资源占用改善。第三阶段没有“轻量化体积下降”的结论。

## 6. 冻结文件、依赖与产物核对

- `git diff --exit-code 253b3aa -- game bots bot.js config.js server.js server/static.js frontend/legacy/board.js package-lock.json package.json`：退出 0（T1 检查点到最终受测 `e5144b2` 均未改）；`git diff --exit-code 6ec900d -- package.json package-lock.json frontend/legacy/board.js frontend/legacy/game.js frontend/style.css frontend/main.ts frontend/bridge frontend/transport frontend/types frontend/App.vue index.html public server game bots bot.js config.js server.js`：退出 0。`git diff --name-only 6ec900d e5144b2 -- frontend` 只列出 `frontend/state/trade.ts`、`frontend/state/dialogs.ts`、`frontend/components/game/dialogs/TradeOfferDialog.vue`（最终审查修复，提案层可见性/所有权）；T8 本身未改产品代码，`40922b1`..`2e0cc9f` 只改测试/CI/文档。仓库内不存在根目录的 `style.css`（共享样式为 `frontend/style.css`；T1 检查点是其现状态）。只读根仓库 `git -C /data01/shenxf/KaTan-Max diff 1e45089 -- package.json frontend/style.css` 只显示上述 1 条 script 与 10 行样式；`git -C /data01/shenxf/KaTan-Max diff --exit-code 1e45089 -- game bots bot.js config.js server.js server/static.js frontend/legacy/board.js package-lock.json` 退出 0（冻结文件零差异）。
- 生产依赖仍只有 `ws`（`package.json` 未在 T8 改动）；`npm ls --omit=dev` 显示 `ws@8.21.3`，`node_modules` 仅有 `ws`。`ws` 的可选对端依赖 `bufferutil`/`utf-8-validate` 未安装（`npm ls --all` 标记为可选缺失）。测试使用仓库已安装的 Node 原生 `node:test`、`ws`、Chrome/CDP，无新依赖或锁文件变化。
- 产物：`dist/katanpro-linux-x64` 127208640 字节，真实启动通过；`dist/katanpro-release` 安装生产依赖后真实启动通过（页面、入口 JS/经典脚本、`/assets/terrain/wood.webp`、`/api/rooms`、`/ws` 首条 `created`）。已知 postject ELF 段提示原样在 `build.log`（9 行），`sea-smoke.log`/`release-smoke.log` 为单行通过结果且脚本断言子进程 stderr 为空。`npm ci` 输出的「1 high severity vulnerability」来自 `package-lock.json` 锁定的既有依赖元数据/依赖（本阶段未改锁文件，未运行 `npm audit` 细分或修复，留作后续独立评估；不据此判断本阶段的代码安全性变化）。

## 7. 产物与证据位置

- 原始矩阵日志、`checks.json`（含历次试跑运行记录 `runs` 与最终刷新 `lastRun`，最终记录 13 步）、上一版 `40922b1` 的矩阵日志/哈希副本在 `prev-e5144b2/`、`metrics.json`、`metrics-check.log`、`measure.py`/`check_metrics.py`/`check-ci.py`/`run-matrix.py`：隔离副本 `artifacts/verification/phase3/t8/`（ignored，不入库）。
- 交互回归截图（最终刷新矩阵 `npm run test:interaction-ui` 默认输出到 `artifacts/phase3-ui/baseline/`，21 个 PNG，含固定 `offer-behind-dialog-desktop.png` 与多视口/状态截图；随后原样复制到 `artifacts/verification/phase3/t8/screenshots/interaction/` 与 `artifacts/phase3-ui/t8/interaction/`；`prev-e5144b2/interaction-screens/` 保存上一版 20 张）。最终修复的独立证据截图另在 `artifacts/verification/phase3/t8/screenshots/final-fix/` 与 `artifacts/phase3-ui/t8/final-fix/`（21 个，来自 `artifacts/verification/phase3/final-fix/screenshots/`）。
- 主界面/计时/结算截图：脚本固定输出 `artifacts/ui/`（74 个本轮文件含计时截图）与 `artifacts/settlement-ui/`（5 个）；最终刷新矩阵的副本在 `artifacts/phase3-ui/t8/main/`（74 个，含 `action-timer-*`）、`artifacts/phase3-ui/t8/timer/`（17 个 `action-timer-*`）与 `artifacts/phase3-ui/t8/settlement/`（5 个）。原输出目录与根仓库已归档的 T2—T7 证据（`artifacts/verification/phase3/t2…t7`、`artifacts/phase3-ui/`）未删除或改动。
- 根工作区交接与版本化归档已由主控在最终审查通过后完成：产物 `artifacts/phase3-delivery/final/…`、证据 `artifacts/verification/phase3/…`、报告/审查归档 `artifacts/phase3-delivery/final/reports/`（见 §1）。运行中的线上 `dist/client` 与服务保持未变。

## 8. 源码与受测产物哈希（SHA-256）

| 对象 | 值 |
|---|---|
| 受测/最终源码提交 | 最终受测源码提交 `e5144b2c899d80f9d80862e04cdf762fcd3f624b`（父 `2e0cc9f`，含最终审查修复；其后只有本文档刷新提交，最终 HEAD 见同目录 `checks.json` 的 `source.finalDocsHead`） |
| `dist/client/index.html` 与发布内同名文件 | `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991` |
| `dist/client/assets/index-BH1Hm5m3.js` | `366b5c490d659c8fcad6b0381c3df5c7a7bf13797daf38d3ef7087eab0cb6757` |
| `dist/client/assets/index-Dfic8DKs.css` | `593d29125df856872868b1b03a30aea884bb656f74bd3e24b3410cf85b93713f` |
| `dist/client/assets/game-Cp_w9ZkT.js` | `f1b682708732b80970e7a39d78b63768a59c3fc65e86eb5ceeae4de2891cc3bc` |
| `dist/client/assets/board-DSTfE57L.js` | `0517c041a9b0683c205805b13e2dcb7bb89509baee1803705f2444425add23a9` |
| `dist/katanpro-linux-x64` | `e9afd89c1028437b10a90929ca2cdf75407a160869e122a39cb6512650862e05` |

`metrics.json` 含全部 46 个编译文件、65 个发布文件（不含 `node_modules`）与 `node_modules` 清单及字节数、各活跃文件哈希、`release_index_matches_client: true`、UI 资源清单；源码清单与哈希见隔离副本 `artifacts/verification/phase3/t8/source-manifest.sha256`（183 个受测跟踪文件）与 `source-manifest.git.txt`（对比 `40922b1` 与最终 HEAD 的产品文件 `git diff --exit-code e5144b2 HEAD -- . ':!docs/PHASE3_VALIDATION.md'` 无差异，即相对 `e5144b2` 仅本文件不同；相对 `6ec900d` 的产品差异为 §4 所述三个提案层文件）。证据日志文件哈希见 `artifacts/verification/phase3/t8/manifest.sha256`。

## 9. 限制、未做项与回退说明

- 浏览器回归是夹具驱动的单浏览器（单 CDP 页面）路径：使用真实 Node 服务、真实编译页面与真实 `window.act`/session，但交易/发展卡/强制操作的多数状态由 `ws.onmessage` 同局快照安装，不替代两名真人经完整网络流程的下单/回应；规则与网络正确性由 Node/网络/模拟测试另行覆盖。**可选的两份真实浏览器/两个隔离 Chrome profile 的随机 2 资源开局交易端到端检查未实施**，因此不声称两个真实客户端（或两名真人）的完整 UI 交易闭合覆盖；该限制沿用 T5–T7 评审记录，列为后续独立增强项。
- 仅验证 Linux x64（本机 Node 24.15.0、Chrome 156）构建与启动；macOS/其他平台 SEA 未验证。postject 已知 ELF 警告未过滤，产物可运行且 smoke 断言 stderr 为空。CI 远端运行未在本会话触发；本地各命令与 CI 中相同，但托管机耗时/Chrome 版本未实测。
- 仅做同口径 4-bundle 体积与文件数核对（见 §5，结论为体积上升；无性能/容量/内存结论）；`npm ci` 的安全元数据显示既有依赖树 1 个 high 提示，未在 T8 处理。
- 可选的 T7 评审小项（如 `window.onSettlementKeydown` 冗余等）与 T6 附带小项本 T8 未逐项处理，留作后续（不影响已验证路径）。T5 混合资源、T7 无操作包装/同节点检查已按 §4 完成；offer overlay 在普通弹窗背后可见且不抢焦点/按键/动作的最终修复已合入 `e5144b2` 并重跑矩阵（§4）。
- 回退：线上服务尚未切换，因此线上无需回退。隔离分支若需回退最终修复，`e5144b2` 为最后一个代码提交（`git revert e5144b2` 会恢复普通弹窗打开时隐藏提案层的旧行为，不建议无替代修复时回退）；如回退全部 T8+最终修复，回到 `6ec900d`（即不交付 `40922b1` 及其后提交）。根工作区源码交接与归档已完成，但未执行线上发布；若后续审查要求回退产品迁移，按任务提交逆序 revert 到 T7/T6 等检查点并重新验证受影响的代码路径，不保留两套长期渲染器。如后续获准发布，按计划先复制新 hash 静态资源、最后原子替换 HTML，保留旧 hash 与旧入口备份；后端不变则不重启、不清空房间。本轮不执行这些动作。

## 10. 最终交付记录（主控）

- 根工作区 `/data01/shenxf/KaTan-Max`、分支 `refactor/vue-lightweight` 的第三阶段交付提交：`55d46cce6e8545fadd7527c4ac6e0158e24b9ba6`（在 T0 提交 `4aca9c4` 之后，包含 T1–T8 全部源码、测试、CI 与文档；源码与受测隔离分支 `f8c2db3` 的 183 个文件一致，仅本文件追加了交付记录）。
- 源码交接记录与回退源备份：`artifacts/verification/phase3/delivery-20261227T123802Z/source-handoff.json` 与同目录 `rollback-source/`。
- 版本化可运行产物：`artifacts/phase3-delivery/final/`（`client/`、`katanpro-release/`、`katanpro-linux-x64`），完整源码补丁 `phase3-source.patch`，提交清单 `commits.txt`，报告/审查归档 `reports/`。
- 交付后复核：主工作区 `npm run typecheck` 退出 0；归档 SEA 与最小发布目录分别运行 `node scripts/smoke-deployment.mjs sea|release` 均退出 0；`dist/client` 的现有 49 个文件清单哈希仍为 `c29ef1ec39fa7aed98dedcc12bb23e506cb0bb87edb0960f6752ac82c50abae5`，运行中 PID `3777436` 未重启，未向线上发布或切换服务。
