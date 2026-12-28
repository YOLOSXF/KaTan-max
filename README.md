<div align="center">

# KaTan-Max

**开源的浏览器联机经营棋游戏 —— 开拓、交易、建造，与朋友（或 AI）一起争夺岛屿霸权。**

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-brightgreen)](https://nodejs.org)
[![Dependencies](https://img.shields.io/badge/dependencies-1-lightgrey)](package.json)

[快速开始](#快速开始) · [配置](#配置) · [玩法](#玩法) · [AI Bot](#ai-bot) · [参与贡献](#参与贡献) · [安全](#安全)

<img src="docs/images/game-desktop.jpg" alt="KatanPro 桌面端对局界面：六边形岛屿棋盘、玩家面板与操作栏" width="820">

</div>

---

KaTan-Max 是 KatanPro 的轻量渐进式重构版本：Vue 3 + TypeScript 管理大厅、房间、玩家面板、手牌、结算、计时牌、页头与回合横幅、侧栏/银行/骰子统计、日志与机器人进度、底部操作栏/建造预览/确认条/提示，以及交易、提案、发展卡、弃牌/抢牌和帮助等全部弹窗交互；通信、动作提交门闩、操作可用性与棋盘选择均为类型化单一状态。继续复用原有 Canvas 棋盘（绘制、缩放、命中与触摸手势）、骰子与资源飞行动画、棋盘 Escape 兜底和服务端规则。Vite 只负责开发与构建，生产仍是一个 Node.js + ws 服务，后端运行时仅依赖 ws。掷骰产出资源，交易与谈判换取所需，把村庄升级为城市；率先达到目标分数者获胜。支持 2–8 人房间、可加入对局的机器人、大模型驱动的 AI 对手，以及从 19 格到 73 格的多种地图。

<table>
  <tr>
    <td align="center" valign="top"><img src="docs/images/game-mobile.jpg" alt="手机竖屏对局" width="190"><br><sub>手机竖屏</sub></td>
    <td align="center" valign="top"><img src="docs/images/trade-desktop.jpg" alt="多资源交易面板" width="380"><br><sub>多资源交易</sub></td>
    <td align="center" valign="top"><img src="docs/images/map-twin-desktop.jpg" alt="73 格双岛地峡地图" width="380"><br><sub>73 格双岛地峡</sub></td>
  </tr>
</table>

## 特性

- **实时联机**：基于 WebSocket，2–8 名玩家同房间对局；支持密码房、观战席与断线恢复
- **行动倒计时**：房主可设不限时或 30–300 秒；真人摆放、回合、弃牌与交易回应超时后由服务端自动继续，刷新或重连不重置截止时间
- **本局结算排行榜**：对局结束后自动进入木质羊皮纸风格的结算面板，展示冠军、完整名次、得分构成与关键数据，并可逐人展开明细
- **断线托管**：进行中的玩家断线超过 15 秒后由规则 Bot 临时接管，玩家重连后恢复人工控制
- **AI 对手**：内置不调用外部模型的「规则 Bot」；配置任意 OpenAI 兼容接口后，可启用「大模型 Bot」，失败自动回退到规则 Bot
- **AI 观战模式**：2–8 位 AI 自动对战，人类全部以观战者身份观看，不占席位
- **多种地图**：小（19 格／9 港）、中（30 格／11 港）、大（37 格／12 港），另有 61 格超大大陆与 73 格双岛地峡两种自定义超大地图
- **完整基础规则**：正倒序初始摆放、7 点强盗与抢牌、多资源双向交易、港口 3:1／2:1、发展卡、最长路
- **移动端友好**：双指缩放、拖动、点选建造两段式确认，竖屏／横屏自适应
- **工程健全**：规则引擎服务端权威、加密随机；单元测试 + 完整对局模拟 + 无头浏览器回归，全部在 CI 中运行
- **轻量单服务**：Vue 3 + TypeScript + Vite 前端，Node.js 原生 HTTP / WebSocket 后端；编译产物与联机接口由同一个进程提供，服务器无需安装前端工具链。

> **当前限制**：房间与对局只保存在内存中，服务重启会清空进行中的游戏；5–8 人模式使用普通轮流回合，未实现实体扩展的特殊建造阶段；界面目前仅提供中文。

## 快速开始

### 环境要求

- 构建/开发：Node.js >= 22.12（推荐 Node.js 24）；Vite 7 要求该版本。
- 仅运行已发布目录：Node.js >= 22。

### 运行

```bash
cd /path/to/KaTan-Max
npm ci
npm run build:client
npm start
```

打开 <http://localhost:8787>，输入昵称并创建房间即可。邀请其他玩家访问同一地址加入；房主可在开局前逐个添加、移除机器人，并分别选择难度。真人与 AI 合计最多 8 席。

> 可选：`cp .env.example .env` 并填写 AI 配置以启用大模型 Bot（见[配置](#配置)）。不配置也完全可以游戏。

### 生产部署

支持 `HOST`／`PORT` 环境变量，例如：

```bash
HOST=0.0.0.0 PORT=52001 npm start
```

推荐在开发机执行 `npm run release`，只传输 `dist/katanpro-release/`，目标机执行 `npm ci --omit=dev && npm start`。文件传输、systemd、HTTPS 与单文件部署见 [DEPLOY.md](DEPLOY.md)。重构边界与后续迁移说明见 [docs/REFACTOR.md](docs/REFACTOR.md)，第三阶段整体验收与实测见 [docs/PHASE3_VALIDATION.md](docs/PHASE3_VALIDATION.md)，第四阶段整体验收（受测提交、同口径体积、两种产物哈希、保留适配与限制）见 [docs/PHASE4_VALIDATION.md](docs/PHASE4_VALIDATION.md)。

> 注意：房间与对局状态保存在内存中，重启服务会清空进行中的游戏。对公网开放时建议在前面加一层 HTTPS 反向代理（如 Nginx、Caddy）：房间密码通过 WebSocket 连接地址传输，页面在 HTTPS 下会自动改用 `wss://`。

### 单文件可执行程序

无需在目标机器安装 Node.js。项目内置基于 Node.js [Single Executable Application](https://nodejs.org/api/single-executable-applications.html) 的打包脚本，把 Node 运行时、服务端代码与前端资源打成**一个可执行文件**：

```bash
npm run build
# 产物：dist/katanpro-<platform>-<arch>，例如 dist/katanpro-darwin-arm64
```

把产物拷贝到目标机器，`chmod +x` 后直接运行：

```bash
./katanpro-linux-x64
# 等价于 npm start，同样读取 HOST / PORT 与同目录下的 .env
```

要点：

- 前端编译产物（`dist/client/`）已内嵌进二进制；若可执行文件旁存在 `public/` 目录，磁盘文件优先，便于免重新打包覆盖前端
- `.env` 从可执行文件所在目录读取，与源码运行行为一致
- 产物**与构建机的操作系统和 CPU 架构绑定**（Linux x64、macOS arm64 等需分别在对应环境构建，或用 CI 矩阵交叉产出）
- 二进制包含完整 Node 运行时，大小取决于构建机的 Node 可执行文件；单文件便于分发，追求应用包体积时优先使用最小发布目录。

## 配置

所有配置通过环境变量提供；服务端启动时还会读取项目根目录（单文件模式下为可执行文件所在目录）的 `.env`，已设置的环境变量优先。`.env` 已列入 `.gitignore`，请勿提交真实密钥。浏览器端不需要任何配置，模型密钥只在服务端使用、不会发送给玩家。

| 变量 | 说明 | 默认值 |
|---|---|---|
| `HOST` | 监听地址 | `0.0.0.0` |
| `PORT` | 监听端口 | `8787` |
| `CATAN_AI_API_MODE` | `chat`（Chat Completions）、`responses`（OpenAI Responses）或 `anthropic`（Anthropic Messages） | `chat` |
| `CATAN_AI_BASE_URL` | 接口根地址，通常以 `/v1` 结尾；按模式分别请求 `/chat/completions`、`/responses` 或 `/messages` | 空（禁用大模型 Bot） |
| `CATAN_AI_MODEL` | 模型名称 | 空 |
| `CATAN_AI_MODEL_MEDIUM`、`CATAN_AI_MODEL_HIGH`、`CATAN_AI_MODEL_VERY_HIGH`、`CATAN_AI_MODEL_HIGHEST` | 可选的各档模型名称；未设置时沿用 `CATAN_AI_MODEL` | 空 |
| `CATAN_AI_KEY` | 接口密钥 | 空 |
| `CATAN_AI_TIMEOUT_MS` | 模型请求超时（毫秒） | `9000` |
| `CATAN_DISCONNECT_TAKEOVER_MS` | 断线后交给规则 Bot 临时接管的等待时间（毫秒） | `15000` |
| `CATAN_UNCLAIMED_ROOM_MS` | 新建后无人加入的房间保留时间（毫秒） | `60000` |
| `CATAN_MAX_ROOMS` | 服务器同时存在的房间数上限 | `500` |
| `CATAN_BOT_ROLL_PAUSE_MS` | AI 掷骰后延迟下一步行动的毫秒数，用于完整展示骰子与资源产出动画；设为 `0` 可关闭 | `3600` |

例如 OpenAI Responses 使用 `CATAN_AI_API_MODE=responses`、`CATAN_AI_BASE_URL=https://api.openai.com/v1`；Anthropic Messages 使用 `CATAN_AI_API_MODE=anthropic`、`CATAN_AI_BASE_URL=https://api.anthropic.com/v1`。两者仍使用 `CATAN_AI_MODEL`、`CATAN_AI_KEY` 和各档模型覆盖变量。API 模式对本服务的所有模型档位统一生效；低档不请求模型。Responses 优先请求 JSON 输出，若接口明确不支持则退回文本 JSON；Anthropic Messages 要求模型输出 JSON 文本，服务端仍检查动作与工具调用是否合法。参考 [OpenAI Responses 文档](https://developers.openai.com/api/docs/guides/structured-outputs)及 [Anthropic Messages 文档](https://platform.claude.com/docs/en/api/messages/create)。

## 玩法

默认规则：19 格小地图、10 分获胜。开局前房主可在房间内调整地图、胜利分数（7／10／12／15）、开局赠送资源、行动倒计时（不限时或 30／60／90／120／180／300 秒）、房间密码与每个 AI 席位的难度。AI 名称统一为「AI」，通过席位号、玩家颜色及难度徽标区分。倒计时按服务端绝对时间计算：初始摆放每步独立计时；正常回合每位真人共用一段时限；7 点弃牌和交易回应各自计时；等待真人回应交易期间发起者回合计时暂停，回应结束后恢复剩余时间。超时由系统自动完成必要动作或结束回合，机器人行动不限时。

大厅显示真实席位数、AI 数、观众数及准备／对局／结束状态。点击「观战」不占席位，满员或已开局时也可观看；密码房仍须密码。普通房间开局前可在玩家与观众之间切换，房主转为观众后仍能管理席位，也可以组成 8 个 AI 的牌桌。纯 AI 房间默认预置 4 个中档 AI，可以逐个调整为 2–8 个混合难度 AI。开局后锁定阵容；观众看不到任何玩家的私有手牌。准备阶段主动离开立即释放席位并移交房主，意外断线则保留 45 秒供重连。

- **初始摆放**：正序、倒序各摆一个村庄和一条道路；第二个村庄领取相邻资源
- **产出与强盗**：掷骰后对应地块产出资源；掷出 7 点触发弃牌、移动强盗与抢牌（日志不公开被抢资源种类）
- **交易**：可与任意玩家发起多资源交换，或与银行／港口按 4:1、3:1、2:1 兑换；银行每种资源 29 张
- **建造上限**：每人 15 条道路、5 个村庄、4 座城市
- **发展卡**：每回合至多打出一张，当回合新购的卡不能立即打出；胜利点卡自动计分
- **获胜**：只在自己的回合达到目标分数时获胜；最长路并列时由原持有者保留

完整规则可在游戏页面右上角「玩法」中查看，或参考 [CATAN 官方规则](https://www.catan.com/understand-catan/game-rules)。

### 地图一览

| 地图 | 地块 | 港口 | 建议人数 |
|---|---|---|---|
| 小地图 | 19 | 9 | 2–4 |
| 中地图 | 30 | 11 | 3–6 |
| 大地图 | 37 | 12 | 4–8 |
| 超大大陆 | 61 | 18 | 6–8 |
| 双岛地峡 | 73 | 20 | 6–8 |

港位固定，资源地形、数字与港口类型随机；双岛地图由中央陆地通道连接，可沿常规规则修路。数字摆放保证任意相同数字与 6/8 互不相邻、沙漠与海洋无数字，并尽量让 2/12 不相邻、5/6/8/9 均匀分布、同资源的高概率数字相互分散。

## AI Bot

AI 难度分为「低／中／高／极高／最高」，默认「中」。低档保持纯本地规则；中档每步最多一次模型调用；高档最多两次调用、一次只读工具查询；极高档最多三次调用、一次查询，并获得更详细的局面；最高档最多五次调用、两次查询，关键动作可复核。模型档都能看到最近**已执行的公开动作**和自己独立的短期目标；高档起支持有限的 agent loop。只读工具可比较建造位置、资源缺口、交易收益、强盗落点和近期历史。每档另设每回合调用上限（中／高／极高／最高分别为 4／6／8／12 次），掷骰等强制动作不调用模型。模型请求优先使用 JSON 输出模式，接口不兼容时自动降级；模型提交的动作仍由规则引擎验证与执行。普通合法动作直接执行，非法动作可在预算内修正；复核失败时保留已验证的合法候选，完全没有合法候选才回退规则策略。等待模型期间，右侧「岛上动态」显示查询、修正等实时进度；高档及以上可把受限理由标签和实际动作转换为公开决策摘要，不展示原始模型推理或隐藏手牌。短期计划只在动作成功后更新，目标失效、过期或新对局时清空。默认所有模型档共用 `CATAN_AI_MODEL`；如需使用不同模型，可设置各档覆盖变量。策略目录由服务端 `/api/bot-profiles` 提供，公开目录只返回标识、名称和说明。旧配置中的 `rule` 和 `llm` 仍分别兼容映射到「低」和「中」。

每次模型决策只接收自己的资源和发展卡、对手的公开信息、压缩的合法候选、近期公开历史及自己的短期计划；提示词另附关键规则速记，最终仍由规则引擎裁定。每个 AI 的下一步路线意图在成功落子后延后预计算，不增加模型调用；道路现在按可达村庄和连续最长路收益排序，避免随地图编号或眼前地块分数盲修。同类游戏 AI 的方案比较、逐项输入说明、当前实现取舍及后续胜率评测方法见 [AI 调研与难度设计](docs/ai-research.md)。额外模型调用本身不保证胜率提升；“最高”表示更充分的决策过程及更高的时间、调用成本。

扩展新策略：在 `bots/profiles.js` 中注册一个实现 `decide({ state, config, fallback, onFallback, onDecision })` 的对象即可。`state` 只包含该 AI 有权查看的信息，`config` 仅在服务端使用；返回动作或动作 Promise。`onDecision` 可提交已验证动作的结构化公开摘要。

健壮性设计：

- 模型超时、请求失败或持续返回非法动作时，优先执行本次已验证的合法候选；若没有，则由规则 Bot 接手并记录原因
- AI 主动发起的交易默认等待 30 秒；若被邀请的真人正在使用行动倒计时，则等其回应倒计时结束并自动拒绝后再继续，撤回兜底不会抢先触发；延迟返回的模型结果不会用于已更换的提案
- 测试使用本地模拟模型服务，不需要真实 API Key

## 测试

```bash
npm test              # 单元测试 + 完整对局模拟
npm run test:ui       # 无头浏览器回归
npm run test:timer-ui # 行动倒计时浏览器回归
npm run test:interaction-ui # 交互弹窗浏览器回归（先 build:client）
```

- **单元与网络测试**：双人联机与 AI 回退、密码与观战权限、刷新恢复席位、资源短缺、抢牌隐私、发展卡、最长路并列、胜利时机、多人交易、行动倒计时与超时自动推进
- **对局模拟**：2／3／4／6／8 人完整对局，逐步检查资源守恒与建筑上限，覆盖 AI 等待人类弃牌等调度场景
- **浏览器回归**：自动启动独立测试服务与无头 Chrome，覆盖三人开局、棋盘点击、报价响应、页面刷新、移动端触摸手势、本局结算排行榜与 320–1440 像素宽度，以及倒计时和交互弹窗（交易/提案、发展卡、弃牌/抢牌、帮助、焦点与 DOM 所有权），第四阶段新增操作栏/建造预览/确认条/动作门闩/选择失效/页头与侧栏/日志与机器人进度/共享重开等回归；截图保存在 `artifacts/ui/`、`artifacts/settlement-ui/` 与 `artifacts/phase3-ui/`。macOS 自动寻找 Chrome，其他环境可设置 `CHROME_BIN`。CI 运行上述类型检查、Node 与三套浏览器回归，再构建并冒烟验证 SEA 与最小发布目录；第三阶段结果与限制见 [docs/PHASE3_VALIDATION.md](docs/PHASE3_VALIDATION.md)，第四阶段见[最终验收报告](docs/PHASE4_VALIDATION.md)。

第四阶段最终受测提交为 `ca9f190`。308 项 Node.js 测试、三套浏览器回归和两种产物本地启动验证均通过。升级到 `ws@8.23.4` 后，项目生产依赖、完整依赖和最小发布目录的 npm 审计均为 0 项告警。

## 项目结构

```text
frontend/
  main.ts                  # Vue 启动与过渡脚本按序加载；动作/棋盘/弹窗桥在恢复连接前安装
  App.vue                  # 大厅布局
  components/              # Vue 大厅、房间与 game/ 页头/横幅/时长/侧栏/统计/日志/操作栏/建造预览/确认条/提示/玩家/手牌/结算及 dialogs/ 全部交互弹窗
  state/lobby.ts           # 大厅与目录请求
  state/game.ts            # 真实游戏快照与独立动画显示计数
  state/settlement.ts      # 结算开关、重开共享等待和焦点管理
  state/clock.ts           # 唯一显示 tick：快照锚定的服务端时间与倒计时计算
  state/dialogs.ts         # 普通弹窗/强制任务的单一控制器（不生成 DOM）
  state/actions.ts、actionAvailability.ts # 唯一动作等待/提交门闩与集中可用性/提示
  state/boardSelection.ts  # 唯一棋盘选择（模式、待确认目标、最新快照失效复核）
  state/gameView.ts、hud.ts # 操作栏/提示视图模型与侧栏/统计/日志行/连接视图
  state/trade.ts、development.ts、forced-actions.ts # 交易草稿与提案、发展卡与择牌、弃牌/抢牌校验
  transport/               # 类型化消息、WebSocket、身份与重连
  bridge/legacy.ts、board.ts # 剩余经典脚本的有限适配（只读快照/动作/弹窗转发），无第二份等待或选择状态
  types/protocol.ts        # 公开消息与兼容边界类型
  types/game.ts            # 游戏快照、动作、资源和结果类型
  legacy/game.js           # 保留的骰子与资源飞行动画、骰面同步、棋盘 Escape 兜底与弹窗薄转发
  legacy/board.js          # 保留的 Canvas 绘制、缩放/平移与触摸命中；目标与确认由 state/boardSelection 提供
  style.css                # 保留原样式，后续随组件逐步整理
index.html                 # Vite 入口及过渡期游戏 DOM
public/assets/             # 实际运行美术资源
server.js                  # 现有房间管理与 WebSocket 服务
server/static.js           # 编译产物、缓存、gzip 和 SEA 资源
game/                     # 原有权威规则、地图、调度（保持行为）
bots/                      # 原有 AI 策略及工具
scripts/build-sea.mjs       # 只打包已构建前端，scratch 位于 dist/sea
scripts/release.mjs         # 按运行文件清单生成最小发布目录
dist/client/               # Vue 编译结果（自动生成）
dist/katanpro-release/      # 可部署目录（自动生成）
```

### 开发与验证

```bash
npm ci
npm run typecheck
npm run build:client
npm start                  # 生产式单服务，默认 8787
# 如需热更新，在另一终端运行：
npm run dev:client         # Vite，/api 和 /ws 代理到 Node
```

`PORT` 可设置 Node 端口；启动 Vite 时使用相同的 `PORT` 即可代理到该端口。生产环境不运行 Vite。浏览器测试命令会先构建前端，避免误测旧产物；保留全部规则、网络和触摸测试，并增加静态资源与 Vue 大厅回归。

## 参与贡献

欢迎 Issue 和 Pull Request！

- **报告问题**：请提交 [Issue](https://github.com/YOLOSXF/KaTan-max/issues)，附上复现步骤、期望行为与实际行为；UI 问题欢迎附截图
- **提交 PR**：
  1. Fork 本仓库并创建分支
  2. 本地通过 `npm test` 与 `npm run test:ui`（CI 会运行同样的检查）
  3. 新功能建议先开 Issue 讨论，或在 PR 中说明动机与替代方案
  4. 保持提交聚焦，PR 描述中关联相关 Issue
- **好上手**：欢迎从标注 `good first issue` 的任务开始（如补充测试、翻译文档、美术打磨）
- **提交信息**：遵循 [Conventional Commits](https://www.conventionalcommits.org/)，格式为 `type(scope): 小写描述`，例如 `fix(server): reject static paths containing NUL bytes`

所有贡献默认以 AGPL-3.0 许可证授予，与本项目保持一致。

## 安全

请**不要**通过公开 Issue 报告安全漏洞。请使用 GitHub 的 [私密漏洞报告](https://github.com/YOLOSXF/KaTan-max/security/advisories/new) 提交，并附上影响范围与复现步骤；我们会在修复发布后公开致谢。

## 许可

本项目以 [GNU AGPL v3](LICENSE)（`AGPL-3.0-only`）授权。依据 AGPL 第 13 条：若你修改本项目的代码并部署为网络服务，即使不分发副本，也必须向该服务的用户提供修改后的完整源代码。运行时依赖 `ws` 采用 MIT 许可证，与 AGPL 兼容。

> **免责声明**：KatanPro 是个人发起的开源游戏项目，为桌面游戏《卡坦岛》玩法的原创实现，与 CATAN、Catan GmbH 或 KOSMOS 无任何关联，也未获得其认可或授权。CATAN 为 Catan GmbH 的注册商标。游戏规则本身不受版权保护；本项目的所有代码与 `public/assets/` 下的 SVG 插画均为原创。
