# KaTan-Max 第四阶段开发方案｜对局界面、动作提交与棋盘交互

> **2026-12-28 已完成 W0—W3、T0—T9 与 F1—F7 复验。** `3841f04` 单独升级到 `ws@8.23.4`，`ca9f190` 修复第二席测试漏收消息并通过最终回归。308 项 Node.js 测试、三套浏览器回归和两种产物实启通过，三项 npm 审计均为 0 项告警。详见[最终验收报告](../../PHASE4_VALIDATION.md)。**未合并、未部署。** 下列命令保留为分阶段核验记录。

**交付目标**　保留已有玩法、视觉和单服务部署。让对局信息独立更新，修复静止时总时长停滞，统一玩家动作的提交和恢复逻辑，让桌面点击、手机确认与操作栏共用同一份棋盘选择状态。

**技术路线**　沿用 Vue 3、严格 TypeScript、Vite、Node.js 24、ws、原生 Canvas 和现有浏览器测试工具。保留通信、权威快照和第三阶段弹窗。先迁移只读展示，再迁移会产生游戏动作的交互。第四阶段 A 和 B 各有可独立验证、可回退的版本。

## 阅读与执行顺序

| 步骤 | 本步交付 | 可以进入下一步的条件 |
|---|---|---|
| [准备环境](#workspace) W0—W3 | 长期开发目录、第四阶段分支、本文开发分支副本 | 工作树、依赖、构建目录隔离，稳定服务入口不变 |
| [建立基线](#baseline) T0 | 原始回归、补充场景、已知缺陷、截图与测量 | 每个必测行为都有预期和实测，已知失败可单独复现 |
| [阶段 A](#phase-a) T1—T4 | 页头、对局时长、侧栏、日志及机器人进度 | 静止计时修复，操作栏和棋盘仍按旧路径正常工作，通过 A 版整体验收 |
| [阶段 B](#phase-b) T5—T9 | 单一动作入口、可用性、建造选择、操作栏和确认 | 全部交互通过，旧实现已退出，产物可启动 |
| [交付与恢复](#delivery) | 验收报告、版本化产物、回退依据 | 单独决定合并与部署，默认保持稳定服务原状 |

**本阶段不做**　不改变服务器规则、房间存储、网络协议、角色权限、AI 决策及计时截止策略。不改棋盘几何、绘图和手势算法，不重写骰子与资源飞行动画，不全面整理 CSS，不引入路由、状态库、数据库、测试框架或额外服务。统一整个对局的根组件留到动画与棋盘生命周期明确之后评估。

**证据边界**　下文“现有”指编制时的源码或第三阶段记录，“拟新增”指第四阶段目标。每个任务先增加或确认行为断言，再改实现、跑定向验证、检查差异并独立提交。只有实际结果及证据归档后才勾选。执行时可按 `executing-plans` 逐步推进。

<a id="workspace"></a>

## 一、目录分工与操作边界

| 位置 | 分支 | 用途 | 端口 |
|---|---|---|---|
| `/data01/shenxf/KaTan` | 保持原状 | 原始项目，本方案不操作 | 不涉及 |
| `/data01/shenxf/KaTan-Max` | `refactor/vue-lightweight` | 保留第三阶段运行环境，创建工作树时只更新 Git 管理信息 | 保留现有 8787 |
| `/data01/shenxf/KaTan-Max-dev` | `refactor/phase4` | 第四阶段开发、测试、构建与结果归档 | 手动预览建议使用 127.0.0.1 的 8788 端口 |

**隔离原因**　[package.json](../../../package.json) 中的 `npm test` 和各项浏览器回归都会先构建前端。[Vite 配置](../../../vite.config.ts) 将产物写入 `dist/client`，[服务端静态资源模块](../../../server/static.js) 从同一路径读取页面。原目录直接切换分支仍会共用该目录，构建可能影响正在使用的页面。

- 不切换稳定目录分支，不在该目录执行安装、构建或测试，不重启服务，不操作现有房间。
- 两个目录各自维护 `node_modules/`、`dist/`、`artifacts/`。不做软链接，不复制真实 `.env`、`ai.config.local.js` 或运行凭据。
- 建立环境、采集 T0 基线、修改产品代码、合并与部署分开验收。创建开发分支不会自动发布。
- 本方案以完整提交号固定起点。无需额外建立 `phase3-stable` 标签。若以后使用标签，须区分第三阶段源码提交与包含新增测试的 T0 提交。

## 二、审阅时的现场记录

| 检查项 | 2026-12-27 核对结果 |
|---|---|
| 稳定分支及提交 | `refactor/vue-lightweight` · `332fa27290791a5ab977e3a56dad30592fe6f10b` |
| 仓库状态 | 仅本稿为未跟踪文件，Git 只登记了主工作树 |
| 目标目录及分支 | 未发现 `KaTan-Max-dev` 或本地 `refactor/phase4` |
| 稳定目录页面入口 | `dist/client/index.html` 的 SHA-256 为 `61cf5438fbcbe043ffca898b53fd222ec0cff973333a924ca9de985f7741c991` |
| 构建目录 | `node_modules/`、`dist/`、`artifacts/` 均已由现有 `.gitignore` 排除 |

以上为编制时记录。执行时重新检查，保留用户此后所做的修改。执行时本稿若仍为未跟踪文件，Git 不会自动将它带入新工作树。

## 三、建好长期开发环境

以下命令按顺序在同一个 Bash 会话中执行。每步通过后再继续。命令块供分步核验，任一检查不通过时停止本步，不要把多个命令块拼成脚本直接运行。发现目录已存在、分支重名、版本变化或检查失败时，先按第九节核对，禁止强制覆盖。

### W0　确认起点并保存稳定目录检查值

- [x] 在稳定目录核对分支、提交记录、工作区差异、工作树和目标路径。记录既有本地修改，不执行清理。

```bash
stable=/data01/shenxf/KaTan-Max
dev=/data01/shenxf/KaTan-Max-dev
base=332fa27290791a5ab977e3a56dad30592fe6f10b
branch=refactor/phase4
plan=docs/superpowers/plans/2026-12-27-phase4-worktree.md

git -C "$stable" status --short --branch --untracked-files=all
git -C "$stable" worktree list --porcelain
git -C "$stable" branch --list "$branch"
git -C "$stable" rev-parse HEAD
test "$(git -C "$stable" branch --show-current)" = refactor/vue-lightweight
test "$(git -C "$stable" rev-parse HEAD)" = "$base"
test ! -e "$dev" && test ! -L "$dev"
test -z "$(git -C "$stable" branch --list "$branch")"
stable_index=$(sha256sum "$stable/dist/client/index.html")
printf '%s\n' "$stable_index"
```

**通过条件**　稳定分支和提交与表格一致，目标路径空缺且未被 Git 登记，分支查询为空，入口校验值已记录。如果稳定提交有更新，先比较差异并明确是否更新计划起点。

### W1　创建长期工作树和第四阶段分支

- [x] 仅在首次创建时执行一次 `worktree add`。这一步会写入主仓库的 Git 管理目录和同级新目录，执行环境需要对两处有写权限。

```bash
git -C "$stable" worktree add -b "$branch" "$dev" "$base"
```

- [x] 复核两个工作树的分支、起点和共享仓库。

```bash
git -C "$stable" worktree list
git -C "$dev" status --short --branch
test "$(git -C "$dev" branch --show-current)" = "$branch"
test "$(git -C "$dev" rev-parse HEAD)" = "$base"
test -z "$(git -C "$dev" status --porcelain)"
test "$(git -C "$dev" rev-parse --path-format=absolute --git-common-dir)" = \
     "$(git -C "$stable" rev-parse --path-format=absolute --git-common-dir)"
```

**通过条件**　两个路径分别检出各自分支，初始提交相同，新工作树干净。此时已经完成目录和分支创建，可单独交付。不执行 `git init`、`git clone` 或整仓复制。

### W2　初始化开发依赖并验证隔离

- [x] 确认开发目录无共享依赖、构建目录或真实配置。每次进入新终端，先确认所在工作树和当前分支。

```bash
cd "$dev"
pwd -P
git status --short --branch
for path in node_modules dist artifacts .env ai.config.local.js; do
  if test -e "$path" || test -L "$path"; then
    printf '首次安装前需检查已有路径 %s\n' "$path"
  fi
done
node --version
npm --version
```

- [x] 首次安装前，上述路径检查应无提示。按锁文件安装依赖，检查类型并独立构建一次。

```bash
npm ci
npm run typecheck
npm run build:client
test -f "$dev/dist/client/index.html"
test "$(realpath "$dev/dist/client")" != "$(realpath "$stable/dist/client")"
git -C "$dev" status --short --branch
git -C "$stable" status --short --branch --untracked-files=all
test "$(git -C "$stable" rev-parse HEAD)" = "$base"
test "$(git -C "$stable" branch --show-current)" = refactor/vue-lightweight
printf '%s\n' "$stable_index" | sha256sum --check -
```

**通过条件**　依赖安装、类型检查和构建成功，开发目录生成自己的入口。稳定分支、提交、已有工作区差异及页面入口校验值不变。若安装报告安全告警，单独记录并评估，避免自动更改锁文件。

- [x] 如需人工预览，在开发目录单独启动本地服务。先确认 8788 可用，若被占用则选其他空闲端口。结束时仅关闭本次创建的进程。

```bash
HOST=127.0.0.1 PORT=8788 npm start
```

浏览器访问 `http://127.0.0.1:8788/`。可选的 Vite 热更新应在开发目录的另一终端使用 `PORT=8788 npm run dev:client`，使 `/api` 和 `/ws` 代理到开发服务。省略 `PORT` 会使用 8787。自动化浏览器测试会启动独立测试服务，无需常驻 8788。

### W3　将审阅通过的方案纳入开发分支

- [x] 若本稿尚未纳入起点提交，仅复制这一份文档到开发目录，保留原稿，核对内容一致。若目标已有不同内容，先查看差异。

```bash
cd "$dev"
test -e "$plan" || cp -n "$stable/$plan" "$dev/$plan"
cmp "$stable/$plan" "$dev/$plan"
git status --short --branch
```

- [x] 后续需要版本化时，仅在开发分支提交审核通过的文档。将该提交与建基线、业务修改分开记录。

```bash
git add -- "$plan"
git diff --cached --check
git diff --cached --stat
git commit -m "docs: plan phase 4 game UI and interaction migration" -- "$plan"
```

**通过条件**　文档提交仅涉及本稿。稳定目录保留原有文件，产品源码与 `332fa27` 一致。提交文档后两个分支的 HEAD 可以不同。

## 四、架构和文件责任

### 4.1 当前风险与迁移方式

| 当前实现 | 风险 | 第四阶段处理 |
|---|---|---|
| [game.js](../../../frontend/legacy/game.js) 的 `render()` 同时更新页头、侧栏、命令栏、棋盘与弹窗 | 切换选择模式也会重建整段页面，可能丢失阅读位置与键盘焦点 | 展示由对应组件订阅状态，局部操作只改变选择和必要的棋盘绘制 |
| [main.ts](../../../frontend/main.ts) 用 `WeakMap` 恢复旧横幅里的 Vue 计时牌 | 页头每次重写都需要拼回节点 | 计时牌作为横幅的稳定子组件，删除专用宿主 |
| [时钟](../../../frontend/state/clock.ts) 更新显示时间，旧 `renderDuration()` 依赖重绘 | 没有快照或操作时总时长可能停住 | 时长组件直接读取共享时钟，不增加周期任务 |
| [动作桥](../../../frontend/bridge/actions.ts) 转发到 `window.act`，旧脚本管理等待状态和掷骰动效 | 两个入口并存时容易重复发送或误释放 | 先建立唯一的类型化提交函数，再将旧入口改成单向转发，最后移除 |
| [board.js](../../../frontend/legacy/board.js) 既做命中计算又创建确认按钮 | 触屏确认可能使用已经失效的目标 | Canvas 输出命中，选择模块从最新快照生成动作，Vue 展示确认 |
| [玩家面板](../../../frontend/components/game/PlayerPanel.vue) 在挂载时读取 `#playerCards`，动画还会测量手牌、头像和提示 | 替换整个父节点会让旧引用失效 | 保留稳定容器，逐块迁移，同一节点只由一方写入 |

### 4.2 数据流与生命周期

```text
房间、连接事件 ──────────────────→ room / connection ──→ 页头、权限
服务端 state → session → legacy.ts → 旧快照动画准备 → 记录时钟锚点
                                      ↓
                               setSnapshot(next) 一次
                                      ├→ Vue 展示、弹窗、结算
                                      ├→ 选择有效性核对 → Canvas 绘制
                                      └→ 骰子与资源动画读取新快照
用户交互 → 可用性及目标复核 → submitGameAction → session.send → 服务端
房间操作 → sendCommand ─────────────────────────→ session.send
```

1. [session.ts](../../../frontend/transport/session.ts) 继续独占连接、身份和重连。[legacy.ts](../../../frontend/bridge/legacy.ts) 负责将事件交给对应模块。保持 `beforeSnapshot → recordClockSnapshot → setSnapshot → afterSnapshot` 顺序，强盗动画读取旧棋盘，骰子和资源动画读取新快照。新选择在下一次绘制前完成核对。
2. [game.ts](../../../frontend/state/game.ts) 保留唯一 `snapshot`。只读展示使用 `computed`。生产流程中禁止每次点击都调用 `notifySnapshot()` 强制刷新全部订阅者。测试中需要改变快照时优先通过消息安装新对象，单独标明原地改写夹具的兼容用例。
3. [类型定义](../../../frontend/types/game.ts) 中 `legal` 可为 `null`，摆放期和正常回合字段不同。先判断阶段、视角和联合类型。观众没有私有资源，禁止补造手牌。资源可用性读取真实 `res`，资源动画只影响显示数量。
4. 保留 `game.js → board.js` 经典脚本顺序。新组件使用现有 `mountPanel` 和逆序销毁队列，所有必需挂载点初始化成功后再启动会话。失败时清理已装组件、计时器、监听器和会话，显示大厅加载错误。禁止经典脚本在模块求值期间查询已经交给 Vue 创建的按钮。
5. 结算继续独占 `#game.inert` 的设置与解除。普通弹窗、提案层、强制弃牌和抢牌沿用 [dialogs.ts](../../../frontend/state/dialogs.ts) 的互斥规则。键盘事件只由最上方可交互层消费，已处理的 Escape 不再取消棋盘选择。
6. 保持原有 ID、类名、文字、图标、辅助技术标签、减少动态效果偏好和键盘可访问性。动态玩家名和日志使用文本插值。`frontend/style.css` 限于组件接入和明确的布局回归修复。

### 4.3 目标文件与页面节点所有权

路径前缀 `C/` 表示 `frontend/components/game/`，`S/` 表示 `frontend/state/`。下列新增文件为建议拆分，简单子组件可以合并到上级，但状态和写入责任保持唯一。

| 阶段 | 新增或复用文件 | 唯一的写入范围与过渡安排 |
|---|---|---|
| T1 | `C/GameHeader.vue`、`C/TurnBanner.vue`、`C/GameDuration.vue`、现有 `C/ActionTimer.vue` | 固定 `header.game-header` 宿主，Vue 管理内部按钮、`#turnBanner` 与 `#turnTimer`。在棋盘标题区独立更新 `#boardSubtitle` 和 `#gameDuration`，保留 `#boardwrap` |
| T1—T2 | `S/hud.ts`、`C/GameSidebar.vue`、`C/AchievementBar.vue`、`C/BankBar.vue`、`C/DiceStats.vue` | 共享统计面板和移动侧栏开关。保留 `#side`、`#playerCards` 与既有独立挂载。用固定目标或 Vue Teleport 写入信息区，禁止挂载到整个 `#side` 覆盖玩家面板 |
| T3 | `C/GameLog.vue`、`C/BotProgress.vue` | 现有 `.logbox` 下的 `#deckLeft`、`#log`、`#botProgress`，保留滚动容器和实时提示 |
| T5—T6 | `S/actions.ts`、`S/actionAvailability.ts`、`frontend/bridge/actions.ts` | 仅状态模块拥有动作等待和提示判断。桥只适配调用，不保留第二个等待变量 |
| T7 | `S/boardSelection.ts`、`frontend/bridge/board.ts` | 选择模式、待确认目标及失效处理。适配层提供只读选择与操作方法，经典脚本保留视口、悬停、触点及命中算法 |
| T8 | `C/ActionBar.vue`、`C/BuildButton.vue`、`C/BuildPreview.vue`、`C/BuildConfirm.vue`、`C/GameHint.vue` | `footer#actionbar`、`#buildCardPreview`、`#buildConfirm`、`#hint`。保留预览的外层位置、棋盘尺寸和可测量目标 |
| 全阶段保留 | `frontend/legacy/game.js`、`frontend/legacy/board.js` | 骰子舞台、资源飞行动画、Canvas、缩放与平移。动画可测量 Vue 节点并增加瞬时效果，不重写其文本和子树 |

**切换规则**　每个区域在同一提交中完成宿主接入、移除旧写入器、移除对应旧监听和更新测试。挂载在现有元素上时，Vue 默认只接管内部内容。若宿主自身有 `hidden`、`aria-expanded` 或动态类，必须通过该组件的唯一宿主适配器同步，或由父模板直接生成该元素。避免重复 ID 和多余布局包装层。

<a id="baseline"></a>
## 五、回归基线

### T0　冻结重构前的行为与证据

**允许范围**　只增加或修改测试、测试数据、归档说明及必要的测试命令。现有产品、引擎、依赖和构建配置保持原样。第三阶段 [验收记录](../../PHASE3_VALIDATION.md) 的 196 项 Node 测试、13 个浏览器交互场景和 23 项结算检查属于历史结果。第三阶段约 106,387 字节的活跃脚本和样式 gzip 总量是体积参照，不能证明运行速度。

### 5.1 先测原始版本，再补专项场景

- [x] **T0.1** 在开发目录核对 `git diff "$base" -- frontend index.html game server server.js bots bot.js config.js package.json package-lock.json`。首次采集时应无差异，额外检查未跟踪文件。按本节命令执行 `baseline-original`。
- [x] **T0.2** 用当前测试入口建立下表行为清单，标明实际用例位置。已有断言直接复用，缺口优先补在 `test/ui-smoke.mjs`、`test/action-timer-ui.mjs`、`test/interaction-ui.mjs` 和 `test/settlement-ui.mjs`。不另起 Chrome 调度框架。
- [x] **T0.3** 拟新增 `test/fixtures/phase4/` 存放可重复的公开测试快照和说明。用现有引擎创建局面，经 `serialize` 输出对应玩家或观众的视图。固定或记录地图、目标 ID、玩家、库存、日志和骰子，倒计时按接收时刻重定位。使用虚构名称，不保存令牌、密码、密钥或未过滤的通信记录。
- [x] **T0.4** 对新增测试单独提交，记录测试提交号，再采集 `baseline-extended`。将当前总时长缺陷作为单独的失败用例运行，正常回归保持可用。失败用例写入独立结果，不能改成断言“时长停住才通过”。T1 修复时并入常规计时回归。
- [x] **T0.5** 在 `docs/PHASE4_BASELINE.md` 记录源码、测试版本、环境、场景编号、预期、实测、证据路径、差异原因和负责人可继续执行的复现步骤。附页面节点和监听器迁移表。每项标记 `PASS`、`KNOWN_FAILURE`、`UNVERIFIED` 或 `REGRESSION`。未验证不能计为通过。

### 5.2 展示与交互测试矩阵

| 编号 | 固定条件或操作 | 检查结果 |
|---|---|---|
| H01 | 创建房间，经历摆放、换人、普通回合与结束 | 房间号、玩家颜色、机器人席位、回合、目标分数、地形与港口数正确 |
| H02 | 30 秒摆放，前台静止约 3.25 秒，再测不限时、切后台、刷新与重连 | 总时长独立增长，倒计时使用原截止点。不限时隐藏倒计时，结束后总时长冻结 |
| H03 | 同局更新和反复打开帮助、统计 | `#turnTimer` 只有一个且节点稳定，焦点返回原入口，页头控件互不遮挡 |
| H04 | 五种银行库存分别包含 0 和 29，牌堆耗尽，徽章获得、并列及失去 | 正确显示零值、剩余张数、道路长度和服务端持有者，图标失败有回退 |
| H05 | 空统计及 `{6:1,7:2,8:1}` | 总数 0 时没有无效数字。第二组共 4 次，6、7、8 分别为 25.0%、50.0%、25.0%，理论线独立 |
| H06 | 置顶、滚到历史记录、插入日志、80 条窗口滚动、同毫秒重复记录 | 新消息在前，浏览历史时仍可看到原锚点，无重复键警告或丢行 |
| H07 | 机器人思考、工具、规则接管、旧运行完成消息、断线和新局 | 进度属于当前局与正确席位，过期消息不清空新进度，不泄露私有数据 |
| H08 | 玩家、观众、纯 AI 房主和非房主，连接断开再恢复 | 邀请链接视角、结束权限、连接文案正确，观众无私有手牌 |
| H09 | 320—1440 像素宽度，手机展开、统计联动、收起和旋转 | 无页面横向溢出，按钮可点击，`aria-expanded` 与可见性一致，棋盘节点稳定 |
| A01 | 暂扣第一次响应，真实双击掷骰，再尝试购买发展卡 | 等待期间总计只有一条 `roll`，无第二个本地掷骰动画 |
| A02 | 银行交易、提案、发展卡、弃牌、抢牌继续走既有入口 | 逐条核对动作类型、目标和资源。普通弹窗在前时，后方提案仍可见但不能抢焦点、按键或动作 |
| A03 | 正常结束回合，另测有未结束提案、资源不足、非本人回合、观战 | 可执行时一次 `endTurn`，受阻时零消息且原因可读 |
| A04 | 响应失败、发送返回 false、断线、旧连接回调、重连后主动重试 | 无自动重发；当前动作能恢复，旧会话不能解除新会话等待 |
| A05 | 切换或取消建造模式，依次测桌面直接建造、手机预览、取消和确认 | 切换、预览、取消均零消息；有效桌面点击和手机确认各发送一次正确动作 |
| A06 | 初始村庄和道路、正常建造、城市升级、两段免费道路、强盗移动 | 分别核对 `placeSettlement / placeRoad / buildSettlement / buildRoad / buildCity / moveRobber` 和目标字段 |
| A07 | 点击缺资源的村庄路口，另点相邻道路圆点；拖动、双指缩放、长按后释放 | 路口只提示缺口，明确点击道路仍可建造；手势与长按均无误提交 |
| A08 | 确认前目标失效、换局、换视角、换回合、强制事件；弹窗上按 Escape | 旧确认失效且不能发包，关闭上层弹窗不会同时清除下层有效选择 |
| A09 | 结算弹窗及底栏发起重开，等待时切换入口、断线后重试 | 同一等待期只发一条房间 `restart`，非房主无权限。T0 如发现现状差异须单列，T8 验证修复 |
| A10 | 挂载点缺失、组件抛错、部分挂载后销毁 | 不恢复连接，不遗留重复全局监听、时钟或半个可操作界面 |

**测试分层**　Node 测试使用 [load-frontend.js](../../../test/load-frontend.js) 加载真实 TypeScript 模块，校验状态和消息。浏览器测试复用 Chrome DevTools Protocol（CDP，浏览器调试协议）。固定快照可验证渲染及边界条件，真实房间至少覆盖创建、入局、摆放、动作往返和重连。记录实际发出的 WebSocket 帧，区分按钮点击、进入提交函数、实际发包和收到服务器结果。测试替身只证明其观察到的层次，单页面注入不算双客户端交易闭环。

**静止时长缺陷 H02**　此前实际观察到行动计时从 `00:30` 降到 `00:27`，而总时长保持 `00:00:00`。旧测试显式调用 `render()` 后才读取总时长，无法覆盖静止路径。在 [计时浏览器脚本](../../../test/action-timer-ui.mjs) 的首个真实摆放快照后、任何改写夹具前加入下列采样。先确认前台可见、开局仍有足够时间，采样间禁止手动重绘。若快照变化则本次样本不成立，重新采集并记录原因。

```js
const sample = await run(`(async () => {
  const state = S
  const read = () => ({
    now: performance.now(),
    duration: document.querySelector('#gameDuration').textContent,
    left: document.querySelector('#turnTimer .timer-value').textContent
  })
  const first = read()
  await new Promise(resolve => setTimeout(resolve, 3250))
  return { first, last: read(), same: state === S, visible: !document.hidden }
})()`)
const secondsOf = text => text.split(':').reduce((total, n) => total * 60 + Number(n), 0)
const elapsed = (sample.last.now - sample.first.now) / 1000
const advanced = secondsOf(sample.last.duration) - secondsOf(sample.first.duration)
const counted = secondsOf(sample.first.left) - secondsOf(sample.last.left)
console.log(JSON.stringify({ caseId: 'H02', sample, elapsed, advanced, counted }))
assert.ok(sample.same && sample.visible && elapsed >= 3 && elapsed < 10)
assert.ok(counted >= 2 && Math.abs(counted - elapsed) <= 1.25)
assert.ok(advanced >= 2 && Math.abs(advanced - elapsed) <= 1.25)
```

另用确定时间戳验证 `startedAt=1000`、`endedAt=66000` 持续显示 `00:01:05`。上述 1.25 秒容差仅用于真实浏览器整秒显示与 250 毫秒刷新相位，单元测试用注入时间精确断言。重连后另查绝对截止时间，不以此容差允许重置。

### 5.3 可重跑的采集流程

在开发工作树用 Bash 运行。按实际轮次将 `stage` 设为 `baseline-original`、`baseline-extended`、`t4` 或 `t9`。每轮使用新目录并在提交后执行，旧失败日志保留。原始脚本会写固定截图位置，禁止并发运行。先归档尚未保存的旧结果。

```bash
(
  set -euo pipefail
  cd /data01/shenxf/KaTan-Max-dev
  test "$(git branch --show-current)" = refactor/phase4
  test -z "$(git status --porcelain)"
  stage=baseline-original
  parent="$PWD/artifacts/verification/phase4/$stage"
  mkdir -p "$parent"
  out=$(mktemp -d "$parent/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
  mkdir -p "$out/logs" "$out/screenshots"
  printf '本轮证据 %s\n' "$out"
  export HOST=127.0.0.1 UI_CHROME_STARTUP_TIMEOUT_MS=45000
  export INTERACTION_UI_OUTPUT="$out/screenshots/interaction"
  {
    git rev-parse HEAD
    git status --short --branch
    node --version
    npm --version
    "${CHROME_BIN:-google-chrome}" --version
    sha256sum package-lock.json
  } > "$out/environment.txt"
  git ls-files -z | xargs -0 sha256sum > "$out/source.sha256"
  failed=0
  for step in typecheck test test:ui test:timer-ui test:interaction-ui; do
    started=$(date -u +%FT%TZ)
    touch "$out/started-$step"
    if npm run "$step" > "$out/logs/$step.log" 2>&1; then
      code=0
    else
      code=$?
      failed=1
    fi
    printf '%s\t%s\t%s\t%s\n' "$step" "$started" "$(date -u +%FT%TZ)" "$code" >> "$out/checks.tsv"
    for src in artifacts/ui artifacts/settlement-ui; do
      if test -d "$src"; then
        mkdir -p "$out/screenshots/$step"
        find "$src" -type f -newer "$out/started-$step" \
          -exec cp --parents -t "$out/screenshots/$step" -- {} +
      fi
    done
  done
  cat "$out/checks.tsv"
  git diff --exit-code HEAD -- .
  test "$failed" = 0
)
```

- [x] 核对各轮日志中的实际用例数、跳过数、浏览器异常和截图覆盖。若测试脚本拆出独立命令，更新本循环和持续集成（CI）清单。T0 将上述 H02 采样放在 `if (process.env.PHASE4_PROBE_DURATION === '1')` 内，单独执行 `PHASE4_PROBE_DURATION=1 npm run test:timer-ui`，保存输出和退出码。只有采样有效且最后一项增长断言失败才匹配已知缺陷。T1 删除条件、保留断言。其他失败单独诊断。
- [x] 桌面 1440×960、手机 390×844 留同场景对照图，另在 1280×800、1024×768、768×1024、360×800、320×568 检查溢出、遮挡与触控命中。固定浏览器、缩放、设备像素比、数据和动画阶段。动态计时文字单独断言，截图差异要解释原因。
- [x] T0 退出条件是基线材料可重跑，所有必测场景有实测或明确的阻塞说明。存在未验证的关键路径时，不将其标成已通过，先补齐相应测试再迁移该区域。性能测试方法见第八节。

<a id="phase-a"></a>
## 六、阶段 A　对局信息独立更新

### T1　页头、回合横幅与对局时长

**改动**　`index.html`、`frontend/main.ts`、`frontend/bridge/legacy.ts`、`frontend/legacy/game.js`、`S/hud.ts` 和表 4.3 的页头组件。复用现有时钟、`ActionTimer.vue`、房间状态及复制邀请逻辑。

- [x] 先用 H02 在旧版本上复现失败，保存两次采样。为 `test/frontend-hud.test.js` 增加空快照、初始摆放玩家、正常回合、结束显示和连接状态的测试。设置阶段通过 `legal.setupPlayer` 取实际摆放者，其他阶段保持原页头的 `current` 语义。
- [x] 先将时长独立接入 `gameDurationDisplay(snapshot.value)`。使用组件计算属性直接读共享 `displayTime`，无快照时显示初值。`endedAt` 冻结后不再推进。回前台按共享锚点恢复，不通过 `setInterval`、强制重绘或本地逐秒累加刷新。
- [x] 接入 `GameHeader` 和 `TurnBanner`，直接渲染 `<ActionTimer id="turnTimer" />`。删除 `__katanTurnTimer`、旧横幅字符串与计时宿主缓存。把旧 `renderHeader` 中基于 `lastDiceStamp` 的静态骰面刷新单独保留，避免丢失重连后的骰面或打断骰子动画。
- [x] 迁移房间号、地图说明、连接文案、玩法、邀请、返回大厅、结束纯 AI 对局。结束按钮仍需 `started && isHost && mode === 'ai-only'`，确认后发送房间命令。分享保留观战参数和剪贴板失败回退。统计开关在 T1 暂调旧统计函数，T2 切到共享界面状态，全程只保留一个按钮事件。
- [x] 更新 `test/action-timer-ui.mjs`、`test/ui-smoke.mjs`、`test/interaction-ui.mjs`、`test/frontend-startup-ui.mjs`。将直接调用 `renderHeader/Duration/Clock/TurnTimer` 的断言改成快照或真实控件驱动，仍验证同一计时节点、启动失败不恢复连接、没有双重计时。删除兼容函数前核对所有调用点。

**验收**　H01—H03、H08—H09、A10。运行 `npm run typecheck`、`node --test test/frontend-hud.test.js test/frontend-interactions.test.js`、`npm run test:timer-ui`、`npm run test:ui` 和 `npm run test:interaction-ui`。H02 从已知失败转为常规必过项。统计按钮在过渡版本仍能使用。

### T2　侧栏、徽章、银行与骰子统计

**改动**　`index.html`、`frontend/main.ts`、`S/hud.ts`、`C/GameHeader.vue`、表 4.3 的侧栏组件及 `frontend/legacy/game.js`。扩展 `test/frontend-hud.test.js` 和 `test/ui-smoke.mjs`。

- [x] 先固定 H04、H05、H09。分别测试银行库存 0、资源图加载失败、无徽章、持有者变更、零次掷骰、非零分布和新局重置。按 `snapshot.longest`、`army`、`bank`、`tally` 和 `settings.targetVP` 展示，不重新裁定得主。
- [x] 保留 `#side > *` 原有布局与 `#playerCards` 根。将侧栏标题、徽章、银行和统计交给组件，旧 `renderSidebar` 暂只保留日志、牌堆和机器人进度。`BankBar` 复用资源顺序和名称，缺省库存使用现有 29 张口径，实际 0 不能回填默认值。
- [x] `diceRows(tally)` 生成 2—12 共 11 项。实际百分比为计数除以总数乘 100，总数 0 时为 0，展示一位小数。保留原有理论概率标记和条宽上限。关闭面板后继续接收状态，再打开时读取最新值。
- [x] `statsOpen` 与 `infoOpen` 各只有一处写入。宽度不超过 900 像素时打开统计会展开侧栏，关闭统计不强制收起侧栏。只切换 `#game.info-open`，不覆盖 `spectating`、`hidden` 或 `inert`。移除旧按钮监听及直接设置 `#diceStats.hidden` 的测试方式。

**验收**　H04、H05、H09 全通过。运行类型检查、`node --test test/frontend-hud.test.js` 和 `npm run test:ui`。切换统计后玩家卡片节点仍可测量，八人对局及资源飞行动画目标正确。

### T3　游戏日志与机器人进度

**改动**　`C/GameLog.vue`、`C/BotProgress.vue`、`S/hud.ts`、`frontend/main.ts`、`frontend/bridge/legacy.ts`、`frontend/legacy/game.js`、`test/frontend-hud.test.js`、`test/ui-smoke.mjs`。

- [x] 使用 [引擎序列化结果](../../../game/engine.js) 的最近 80 条 `log`，按最新在前的顺序展示。先测同毫秒重复日志和窗口从 80 条滑到下一批。不要就地反转快照，不把时间戳单独当唯一键。对相邻快照的重叠记录复用键，对新增记录分配局内唯一键。
- [x] 更新前记录 `scrollTop < 45` 和第一条可见记录的键与相对位置。Vue 提交后，原来靠顶部则置顶，浏览历史时恢复可见锚点。锚点被裁掉时退到最接近的保留记录或合法边界。新对局清零，跨局过时回调不滚动新列表。
- [x] 牌堆余量随快照变化。区分普通日志、`bot-thought`、`bot-fallback`，仅显示已有公开工具白名单，保留摘要工具数限制。机器人状态直接订阅 `botProgress`，沿用 `gameId / runId` 过滤，使迟到的完成通知不清空当前进度。
- [x] 删除旧日志 HTML、`renderBotProgress` 和桥接层主动渲染调用。保留断线、换局和结束时的状态清理。测试进度更新不会重建日志或移动阅读位置。

**验收**　H06—H09，另测特殊字符按原文显示、新局不残留旧信息、移动侧栏隐藏再打开时可阅读。运行类型检查、`node --test test/frontend-hud.test.js test/frontend-session.test.js` 和 `npm run test:ui`。

### T4　阶段 A 独立交付

- [x] 检查原页头、统计和日志写入器已删除。`board.js`、操作栏、旧动作等待机制和动画算法在 A 阶段保持原有行为。使用 `git diff "$base" -- frontend/legacy/board.js` 核对棋盘脚本无改动。
- [x] 重跑第 5.3 节完整矩阵与第八节构建、测量和两种发布包启动检查。核查 H01—H09、A10 和所有原有交互，确认没有通过移除旧断言取得通过。
- [x] 生成 `docs/PHASE4_A_VALIDATION.md`，保存受测提交、环境、逐项结果、截图及产物哈希。记录 A 版最后通过的完整提交号，作为阶段 B 的回退起点。未实施正式发布时明确写“未发布”。

**退出条件**　总时长缺陷已经关闭，展示区无双重写入，既有规则、网络、交互与动画回归通过，独立版本可启动。A 版可保持在开发分支，进入 B 无需合并或切换稳定服务。

<a id="phase-b"></a>
## 七、阶段 B　统一动作提交和棋盘选择

### T5　将提交与等待状态迁入 TypeScript

**改动**　新增 `S/actions.ts`、`test/frontend-actions.test.js`。修改 `frontend/bridge/actions.ts`、`frontend/bridge/legacy.ts`、`frontend/main.ts`、`frontend/legacy/game.js`，同步调整现有交易、提案、发展卡、强制操作及交互测试的发送替身。

**目标接口**　下列为拟定签名。复用 [GameAction](../../../frontend/types/game.ts) 和 [ClientMessage](../../../frontend/types/protocol.ts)。由启动入口注入当前会话的发送函数和本地掷骰动画通知，状态模块不直接引用 DOM 或反向导入启动模块。

```ts
import type { GameAction } from '../types/game'
import type { ClientMessage } from '../types/protocol'

export interface ActionGate {
  readonly pending: boolean
  submit(action: GameAction): boolean
  release(): void
}
export declare function createActionGate(
  send: (command: ClientMessage) => boolean,
  onLocalRoll: () => void,
): ActionGate
export declare function submitGameAction(action: GameAction): boolean
```

| 输入事件 | 行为 | 等待状态 |
|---|---|---|
| 空闲时提交，发送成功 | 仅传一次 `{type:'action', action}`；合法本地掷骰且允许动态效果时启动一次动画 | 等待 |
| 已在等待，收到第二次提交 | 返回 false，禁止再次发送或启动动画 | 仍等待 |
| 未初始化、发送失败或连接不可用 | 返回 false，沿用原提示，无自动重试 | 空闲 |
| 当前会话收到新 `state`、操作错误或断线 | 按既有生命周期释放，错误和断线保持原动画清理 | 空闲 |
| 机器人进度、普通房间更新、旧连接回调 | 不作为当前动作的完成信号 | 不变 |
| 退回准备房间、会话销毁 | 主动清空，卸载旧绑定，不重放任何动作 | 空闲 |

- [x] 先注入记录消息的发送函数，单测成功、快速重复、拒绝、错误、断线、重入、销毁后调用及失败后手动重试。组件内不增加第二份 `pending`。真实发送返回 true 只代表已交给连接，协议没有逐动作确认编号，不承诺服务端恰好执行一次。
- [x] 让 `submitGameAction` 指向唯一实例。原有 `bridge/actions.ts` 作为稳定导入入口。过渡期旧 `act` 仅转发给新函数；移除旧 `let actionPending` 和全部旧赋值，禁止新函数再反向调用 `window.act`。实例在恢复会话前可用且在启动失败时销毁。
- [x] 原 `act` 对本地掷骰的条件继续保留，等待释放与骰子结果动画分开。新的合法性判断在 T6 接入。原先通过 `window.act` 打桩的测试改为注入提交依赖或观测实际发送帧，逐条保留原载荷、拒绝返回值和次数校验，含 `test/*-entry.js` 测试入口。
- [x] `restart`、`endGame` 以及大厅管理消息仍走 `sendCommand`，直接复用同一会话发送能力。不要把它们包装为 `action`，也不要通过玩家回合限制拦截合法的交易回应、弃牌或抢牌。

**验收**　A01—A04。运行 `npm run typecheck`、`node --test test/frontend-*.test.js`、`npm run test:interaction-ui`、`npm run test:ui`。检查第三阶段交易、提案反馈、发展卡及强制操作仍在同一个等待周期内互斥。断线或服务器拒绝后可人工重试。

### T6　集中操作可用性和提示

**改动**　新增 `S/actionAvailability.ts`、`test/frontend-availability.test.js`。整合 `S/game.ts` 的 `turnActionReason` 和旧 `actionReason / resourceShortage`。修改 `S/trade.ts`、`frontend/bridge/legacy.ts`、`frontend/legacy/game.js` 及相应用例。

```ts
import type { GameSnapshot } from '../types/game'

export type BarAction = 'roll' | 'road' | 'settlement' | 'city'
  | 'buyDev' | 'trade' | 'endTurn'
export type Availability = { enabled: true, reason: '' }
  | { enabled: false, reason: string }
export declare function availability(
  state: GameSnapshot | null, action: BarAction,
): Availability
```

- [x] 从基线抽取表驱动测试，先按旧逻辑确认多个条件同时成立时的提示顺序。依次检查视角与阶段、当前行动者、弃牌或强盗事件、免费道路、掷骰状态，再处理操作特有条件。页面和点击处理都从最新快照调用同一函数。
- [x] 保留原有成本、上限、牌堆、缺口数量和具体提示。道路 15、村庄 5、城市 4，免费道路免资源成本但仍需可用路段。购买发展卡检查牌堆与资源，不把已拥有发展卡的使用条件混入购买。优先使用服务端 `legal` 给出的可建位置。
- [x] 有提案时保留结束回合限制；交易编辑沿用已有草稿及提交校验。不得将“当前玩家且已掷骰”全局套到他人回应、强制事件或可在掷骰前使用的发展卡。玩家资源以 `res` 为准，不读 `displayOwnRes`。
- [x] 保留可聚焦按钮、`aria-disabled`、`data-disabled-reason`、标题和触屏提示。对同一次激活只出现一条提示，不能先进入选择再撤销。旧脚本通过适配器读取同一结果，删除重复判断。

**验收**　以空快照、旁观、非本人回合、未掷骰、资源刚好足够或差一张、达到上限、无可用位置、牌堆空、免费道路及提案未结束为用例。运行 `node --test test/frontend-availability.test.js test/frontend-trade.test.js test/frontend-development.test.js`、类型检查和主界面及交互回归。

### T7　拆分命中、选择、确认与失效处理

**改动**　新增 `S/boardSelection.ts`、`frontend/bridge/board.ts`、`test/frontend-board-selection.test.js`。修改 `frontend/legacy/game.js`、`frontend/legacy/board.js`、`frontend/bridge/legacy.ts`、`frontend/main.ts`。本步保留旧确认条作为只读展示，T8 再移交 Vue。

```ts
import type { GameSnapshot } from '../types/game'

export type PickMode = 'road' | 'settlement' | 'city' | null
export type BoardHit = { kind: 'vert' | 'edge' | 'hex', id: string }
export interface BoardSelection {
  readonly mode: PickMode
  readonly pending: { target: BoardHit, label: string } | null
  toggle(mode: NonNullable<PickMode>): void
  choose(hit: BoardHit, confirmFirst: boolean): void
  confirm(): boolean
  cancelPending(): void
  clear(): void
  reconcile(previous: GameSnapshot | null, next: GameSnapshot | null): void
}
```

**边界**　`pickAt`、坐标换算、最近路口与道路圆点的距离比较、缩放、拖动、捏合、悬停、脉动和强盗插值继续在 Canvas 层。将 `targets()` 中非几何条件提取为可复用的目标选择函数，绘制和确认读取同一个合法目标集合。`blocked` 命中只走缺口提示，不进入普通 `choose`。不把高频鼠标坐标放入响应式全局状态。

| 局面与命中 | 允许的动作 | 发出的目标字段 |
|---|---|---|
| 摆放者选中 `legal.setup` 内村庄交点或道路边 | `placeSettlement` / `placeRoad` | `vertex` / `edge` |
| 当前玩家按要求移动强盗，选中非当前强盗地形 | `moveRobber` | `hex` |
| 当前玩家选中合法道路，含免费道路 | `buildRoad` | `edge` |
| 当前玩家选中可升级村庄 | `buildCity` | `vertex` |
| 当前玩家选中可建村庄交点 | `buildSettlement` | `vertex` |

- [x] 先测模式切换、再次选择取消、未指定模式直接点棋盘、点击空白、右键、Esc、移动端确认和取消。保留“仅取消确认”和“同时清空选择模式”两种行为。正常轮次检查 `phase`、`current`、`viewer`、`rolled`、`eventPending` 与 `roadBuildLeft`；初始摆放和强盗使用各自分支。
- [x] 选择模块内部记录对局、视角、回合、目标、动作种类及免费或付费语义。每次快照更新在绘制前复核。目标失效、换局、换座、权限丢失、阶段变化或断线时撤销过期确认。强盗移动本身属于待处理事件，不能用一个无条件的 `eventPending` 判断把合法移动拦掉。
- [x] 触屏首次点击只预览，确认时按最新快照重算动作，与原意图逐项比较。即使目标 ID 相同，免费转付费、摆放转普通建造或村庄转城市也要求重新选择。发送失败时不自动重试，仍合法且连接有效的预览允许再次手动确认。成功后清空待确认项。
- [x] 桌面路径直接提交同一动作。打出筑路工后由新快照驱动免费道路模式，第一段完成后根据最新剩余数和位置继续。强制事件、提案层、普通弹窗与结算层已消费的输入不传给棋盘。
- [x] 移除两份经典脚本对 `pickMode / pendingBuild` 的直接写入。将 `togglePick`、确认与取消暂时转发给选择模块，测试改为实际点击、按键、可见确认条、目标和发包断言。选择变化只请求必要的棋盘重绘和过渡期确认条更新，不触发整页 `render()`。

**验收**　A05—A08 所有动作类型、目标与次数正确。运行 `node --test test/frontend-board-selection.test.js test/frontend-actions.test.js`、类型检查、主界面与交互回归。对照 `git diff` 核查绘图、坐标、手势参数及动画没有被连带改写。

### T8　迁移底部操作栏、建造预览、确认条与提示

**改动**　表 4.3 的五个组件、`S/settlement.ts`、`C/dockHover.ts`、`frontend/main.ts`、`index.html`、两份经典脚本和浏览器回归。样式仅按必要的宿主差异局部调整。

- [x] `ActionBar` 按结束、摆放、观战、正常回合四种分支渲染，保留冠军信息、查看结算、房主重开、等待文案、掷骰、建设、买卡、交易和结束回合。交易入口打开现有控制器。动作按钮用 Vue 事件，保留 `data-build`、`aria-pressed` 和禁用原因。
- [x] `BuildButton / BuildPreview` 复用既有图标与成本卡，鼠标与键盘预览延迟 140 毫秒，触屏长按 480 毫秒，移动超过 10 个 CSS 像素取消，长按释放后抑制同按钮合成点击的原窗口为 700 毫秒。测取消、滚动、切换模式、窗口尺寸变化与卸载，清理定时器和监听。`bindDockHover` 只绑定一次。
- [x] `BuildConfirm` 读取选择模块，不保存第二份目标。`GameHint` 保留摆放、大地图双指放大、弃牌、强盗、抢牌、免费道路、建造模式、结束及等待提示优先级。保留 `#hint` 供资源动画测量。`#buildCardPreview` 在游戏区域外，结算打开时也须隐藏。
- [x] 底栏与结算共用一份重开等待状态。在 `S/settlement.ts` 中抽出共用房主校验与发送逻辑，焦点返回只由当前可见入口负责。关闭结算弹层不应解除已发出的重开等待；新局、退回准备房间、错误或断线后恢复。保持 `#resultOpenBtn` 供关闭结算后返焦。
- [x] 删除原有操作栏字符串、内联事件、全局长按监听和 `renderBuildConfirm` 的 DOM 写入。先查明页面其他区域是否仍依赖全局禁用点击拦截，再精确缩小范围。预览隐藏、弹窗关闭和棋盘取消互不穿透。

**验收**　A01—A10 及 H03、H09。执行类型检查、全部前端单测、主界面、结算、计时和交互回归。真实触摸模拟需验证先捏合再点击、拖动后首次有效点击、长按后短按正常。保留骰子与资源动画、低动态效果及观战界面断言。

### T9　旧入口清理与最终交付

- [x] 核对生产调用、浏览器夹具、启动探针和测试替身。退出 `window.act`、`togglePick`、`confirmBoardAction`、`cancelBoardAction`、重复等待变量和废弃计时别名。移除旧入口时同步清理全局类型声明。测试不再依赖 `onclick*=` 选择器，改为 `[data-build="city"]` 等稳定属性。
- [x] 保留仍被动画和棋盘实际使用的最小适配接口，例如只读快照、测量与重绘入口。记录每个保留项的调用方和撤除条件。保留 [发布冒烟脚本](../../../scripts/smoke-deployment.mjs) 对两个经典资源的检查。无需为追求零全局变量改变构建格式。
- [x] 在 `.github/workflows/ci.yml` 核对全部新测试已由现有通配符或浏览器入口执行。若新增独立命令，显式接入 CI，记录本机运行和远端运行的区别。
- [x] 使用最终代码提交重新运行第 5.3 节及第八节。更新 `docs/REFACTOR.md`、`README.md`、`docs/PHASE4_VALIDATION.md` 和本文任务状态。若验收后又变更产品或测试，重新验证，并记录文档提交与真正受测提交的差异。

```bash
git grep -nE 'window\.act\b|actionPending|togglePick|pendingBuild|pickMode|confirmBoardAction|cancelBoardAction|__katanTurnTimer|renderClock|renderDuration|renderSidebar|renderActionBar|renderBuildConfirm' -- frontend test index.html
git diff --check 332fa27 HEAD
git diff --exit-code 332fa27 HEAD -- game bots bot.js config.js server.js server scripts .github
git diff --exit-code 332fa27 a34aae0 -- package.json package-lock.json
git diff 332fa27 3841f04 -- package.json package-lock.json
git diff --exit-code 3841f04 HEAD -- package.json package-lock.json
git diff 332fa27 HEAD -- frontend/legacy/board.js frontend/style.css
```

第一条是人工核查清单，无匹配时 Git 返回 1。逐条判定保留项，不以字符串数量作为完成标准。F1—F7 验收时依赖仍与基线一致。后续独立安全修复仅变更 ws 的声明、锁定版本、下载地址及完整性摘要。最后一条仅检查棋盘交互适配和局部样式变化。

**退出条件**　两项交付均有明确的受测提交。全部必测场景通过，已知缺陷有关闭记录，无新增未处置回归，所有冻结文件无差异，稳定环境未被开发构建覆盖。

<a id="delivery"></a>
## 八、测量、构建、交付和回退

### 8.1 可比较的轻量化测量

T0、T4、T9 采用同一套方法。核心检查为产物体积、关键节点稳定和交互正确性。若运行性能数据不足，报告写明未测项，避免将代码行数或构建体积作为提速证据。

| 指标 | 采集口径 | 判读 |
|---|---|---|
| 前端体积 | 从当次 HTML 入口及其引用确定活跃 JS/CSS，包含动态加载的 `game-*.js`、`board-*.js` 和新增依赖块。每个文件按 Python `gzip.compress(data, compresslevel=9, mtime=0)` 后求和 | 同时报文件名、原始字节、gzip 字节及相对 T0 的变化。旧 hash 资源与 HTML 单列 |
| 发布体积 | 统计 `dist/client`、安装生产依赖前的 `dist/katanpro-release` 和包含 Node 运行时的单文件程序 | 三者分列，注明平台与 Node 版本。安装依赖前后不可混用 |
| 页面节点 | 固定一局本人已掷骰且可建道路的场景，在道路模式进入与退出之间切换 50 轮，共 100 次点击。用 `MutationObserver` 记录页头、日志、银行、操作栏的子节点增删 | T8 后仅切换选择不应替换无关页头、日志或银行子树。计时文字变化与节点替换分开统计 |
| 响应与内存 | 同一浏览器、设备、视口与固定快照，预热后独立重复至少 5 轮。测点击至目标 `aria-pressed` 更新后的下一帧，记录每轮中位数和第 95 百分位数。相同采样点记录 JS 堆、节点及监听器数量 | 报具体数值和波动，定位持续增长或慢样本。帧回调时间不等于物理屏幕呈现时间，单个堆样本无法认定内存泄漏 |
| 可选扩展 | 静止、机器人对局、19/37/73 格棋盘拖动，按固定时段采 CPU 与帧间隔 | 仅在同硬件、同动画设置和可复现负载下比较。未测量时不评价并发能力 |

### 8.2 两种发布形式都要验证

在干净开发工作树执行，先完成第 5.3 节。下面以 Linux x64 为例，其他平台记录真实命名与验证范围。首次基线建议也执行一次。每条命令的输出、退出码和版本信息归档到当轮目录。产物实启用独立临时端口，不连接现有房间。

```bash
(
  set -euo pipefail
  cd /data01/shenxf/KaTan-Max-dev
  test "$(git branch --show-current)" = refactor/phase4
  test -z "$(git status --porcelain)"
  archive="$PWD/artifacts/phase4-delivery/$(git rev-parse HEAD)"
  mkdir -p "$archive"
  run_dir=$(mktemp -d "$archive/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
  printf '本轮产物 %s\n' "$run_dir"
  npm run build
  bin="dist/katanpro-$(node -p "process.platform+'-'+process.arch")"
  node scripts/smoke-deployment.mjs sea "$bin"
  npm run release
  du -sb --apparent-size dist/client dist/katanpro-release "$bin"
  find dist/client dist/katanpro-release -type f -printf '%s %p\n' | sort -k2
  cmp dist/client/index.html dist/katanpro-release/dist/client/index.html
  sha256sum "$bin" dist/client/index.html
  cp -a "$bin" dist/client dist/katanpro-release "$run_dir/"
  (cd "$run_dir" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$run_dir.sha256"
  (cd "$run_dir" && sha256sum --check "$run_dir.sha256")
  npm ci --omit=dev --prefix dist/katanpro-release
  npm ls --omit=dev --prefix dist/katanpro-release
  node scripts/smoke-deployment.mjs release dist/katanpro-release
)
```

- [x] 体积报告按上面 `find` 输出的普通文件字节求和，`du` 仅用于目录复核。发布目录仅安装 `ws` 作为直接生产依赖。保留安装告警原文。基线的一项 ws 高危告警已在独立提交 `3841f04` 中修复，最终目录的生产依赖审计为 0 项告警。
- [x] 单文件可执行程序（Single Executable Application，SEA）和最小运行目录分别验证 HTTP 页面、`/api/rooms`、前端模块与经典资源、地形素材和 `/ws` 首条消息。核查 `assets/ui` 美术未漏打包。构建警告、启动异常和未验证平台写入报告。
- [x] 复制产物到按阶段和完整提交号区分的归档位置，保留文件清单与 SHA-256。最小包在安装依赖前留档。实际启动验证记录与同一构建对应，避免用后续重建结果替代受测文件。

### 8.3 证据目录与交付清单

```text
docs/PHASE4_BASELINE.md                 T0 预期、实测、缺陷和覆盖范围
docs/PHASE4_A_VALIDATION.md             阶段 A 验收与回退提交
docs/PHASE4_VALIDATION.md               最终验收、差异与限制
artifacts/verification/phase4/
  baseline-original/                    原始回归
  baseline-extended/                    新行为断言与缺陷复现
  t1/ 至 t9/                            每次运行独立的 UTC 时间目录
    每轮包含 environment.txt、source.sha256、checks.tsv、logs/、screenshots/
    另存 scenarios.tsv、actions.json、metrics.json、issues.md
artifacts/phase4-delivery/
  完整提交号/运行时间与随机后缀/          保存可运行产物，同级保存 .sha256 清单
```

| 交付记录 | 最低内容 |
|---|---|
| 场景结果 | 编号、视角、局面来源、步骤、预期、实测、状态、证据相对路径。失败重跑保留首次结果 |
| 操作消息 | 场景、目标、脱敏后的命令、发送次数、返回状态与最终页面。标明使用模拟发送还是真实网络 |
| 度量结果 | 受测提交、设备和环境、采样方法与次数、原始值、相对 T0 变化、未测项目 |
| 版本边界 | 受测源码、测试与文档提交、工作区状态、冻结文件差异、服务入口校验、是否合并及是否发布 |

<a id="premerge-backup"></a>
### 8.4 出错时的恢复顺序

1. **开发任务失败**　保留失败日志、工作区改动和复现数据，先检查当前任务差异。需要撤回已提交的单项改动时，核对依赖后按逆序使用 Git 反向提交，避免强制重置、覆盖未提交文件或保留两套渲染器。
2. **A 或 B 版本未通过**　A 对照 T0，B 对照最后通过的 T4。回查提交与归档产物，不将未通过的版本交给稳定环境。未发布时线上无需回退。
3. **后续获准合并**　稳定目录的原未跟踪审阅稿已核对、备份并移出冲突路径。备份位于稳定工作树 `artifacts/phase4-premerge-20261228T073620Z-K4OVdF/2026-12-27-phase4-worktree.md`，可在该目录执行 `sha256sum -c SHA256SUMS`。原文与提交 `94c28c8` 中的同路径文件一致。合并前复核两个分支的提交、工作区状态及同路径文件。使用最终合并候选重新回归。合并和发布分别记录。
4. **后续获准发布**　按 [部署说明](../../../DEPLOY.md) 和第三阶段静态切换方式，先备份当时的稳定入口及资源清单，先发布并校验新哈希文件，再原子替换 HTML，保留旧哈希供已打开页面使用。核对响应头、首页、资源、现有连接和桌面及手机启动。仅前端更新不重启内存房间服务。此次还包含 ws 修复，须另行安排服务端更新和内存房间保护，单独切换静态资源无法更新运行中的 ws。
5. **发布后异常**　比对当前入口是否仍是此次发布版本，恢复本次切换前备份的入口和必要资源，再核对页面与连接。不得沿用绑定第三阶段旧版本哈希的回退脚本直接覆盖新环境。

### 8.5 最终完成检查

- [x] W0—W3 完成，开发树可长期复用，稳定目录的运行资源未被开发操作修改。
- [x] T0、T4、T9 各有可追溯的测试版本与结果，H01—H09、A01—A10 均能定位到实测证据。没有用跳过或放宽断言掩盖回归。
- [x] 展示区域只有一个写入者，游戏动作只有一个等待状态，待确认动作基于最新快照。保留的经典脚本职责和适配接口已记录。
- [x] 前端类型检查、完整 Node 和浏览器回归、两种产物实启均通过。报告逐项注明已知限制、性能证据、未执行的可选项以及合并和发布状态。

## 九、重复执行、故障恢复与长期复用

| 情况 | 处理方法 |
|---|---|
| 目录已登记且已检出目标分支 | 用 `git worktree list --porcelain` 和 `git -C "$dev" status` 核对当前进度，从未完成步骤继续 |
| 分支存在而目标目录不存在 | 用 `git -C "$stable" log -1 --oneline "$branch"` 核对提交和占用情况。确认分支正确且未在其他目录检出后，用 `git -C "$stable" worktree add "$dev" "$branch"` |
| 目标目录非空、路径为软链接或分支在别处检出 | 保留现有内容，查清来源。避免使用 `-B`、`--force` 或覆盖目录 |
| 依赖安装或构建失败 | 保留新工作树和错误日志，在开发目录排查版本、依赖或权限。无需重新创建分支 |
| 暂停开发 | 关闭开发预览进程，保留开发目录与分支。稳定服务继续使用原入口 |
| 进入第五阶段 | 先确认第四阶段已验收并确定下一阶段起点。检查开发目录的未提交文件和忽略目录，归档证据后在开发目录切换分支，按锁文件重新安装和构建 |
| 确需撤销工作树 | 先核对并备份未提交文件和被忽略的配置、测试证据。单独确认后从主目录执行 `git worktree remove /data01/shenxf/KaTan-Max-dev`。该操作会移除目录，保留分支；默认不执行 |

**长期维护约定**　日常开发只进入 `KaTan-Max-dev`。切换分支时被忽略的目录仍会保留，测试证据按阶段和时间分开归档。稳定目录仅用于已审查的版本交付与运行维护。
