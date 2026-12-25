# KaTan-Max 渐进式重构说明

本目录是 `/data01/shenxf/KaTan` 的独立 Git 副本，起点为 `d7ee64c`。原目录不参与写入。此版本采用 Vue 3 + TypeScript + Vite，生产仍只启动一个 Node.js + ws 服务。

## 已迁移的边界

| 模块 | 当前责任 | 说明 |
|---|---|---|
| `frontend/App.vue` | 大厅布局、Vue 与游戏边界 | Vue 只挂载到 `#lobby` |
| `frontend/components/LobbyView.vue` | 昵称、建房、加入、观战、大厅列表 | 使用模板绑定和组件事件，不通过 `v-html` 包装旧页面 |
| `frontend/components/RoomView.vue` | 玩家席位、AI 难度、身份切换、房间设置 | 以服务端回传的公开房间快照为准 |
| `frontend/state/lobby.ts` | 公开列表、AI 目录、房间快照与回退状态 | 原生 Vue ref/shallowRef，无额外状态库 |
| `frontend/types/protocol.ts` | 房间、设置、目录、命令和适配接口 | 严格检查新增 TS/SFC；不声称旧 JS 已全部类型化 |
| `frontend/legacy/game.js` | WebSocket、断线恢复、对局面板、动画、交易和结算 | 保留行为的过渡层 |
| `frontend/legacy/board.js` | Canvas、海岸、缩放、点击、触摸 | 从原前端中独立拆出；不改绘制算法 |
| `server/static.js` | 编译产物、路径限制、ETag、gzip、缓存和 SEA 回退 | 只使用 Node 标准库 |
| `game/`、`bot.js`、`bots/` | 规则与 AI | 与原版保持相同实现 |

`window.katanLobby` 接收公开房间快照、目录与界面请求；`window.katanGame` 提供建房、加入、发送房间命令、恢复连接等有限动作。重连 token 和完整对局展示仍由过渡层管理。任何建造、交易、计时、AI 动作都通过原有服务端规则裁定，前端不会代替服务端执行规则。

Vue 不管理对局 DOM，旧代码不再修改 Vue 大厅的子节点。两个过渡脚本通过 Vite `?url` 输出带 hash 的资源，以 classic script 按序加载，保留旧游戏内联事件和回归测试所依赖的词法作用域。该边界是有意保留的渐进迁移步骤，并非所有前端逻辑已完成 Vue 化。

## 构建与运行

```bash
npm ci
npm run typecheck
npm run build:client
npm start
```

构建工具需要 Node.js >=22.12（本次验证使用 24）；仅运行编译后的发布目录仍支持项目声明的 Node.js >=22。输出位于 `dist/client/`。页面、`/api/rooms`、`/api/bot-profiles` 与 `/ws` 由同一个 Node 进程提供。Vue 和前端工具均安装在开发依赖中：Vue 代码已经编入浏览器产物，部署 `npm ci --omit=dev` 只安装 `ws`。

可选开发热更新：先启动 Node，再在另一终端运行 `npm run dev:client`；Vite 将 `/api` 和 `/ws` 代理到 `127.0.0.1:${PORT || 8787}`。若共享 Linux 主机耗尽 inotify 监听配额，可用 `CHOKIDAR_USEPOLLING=1 npm run dev:client` 临时回退到轮询，这只影响开发热更新。

前端 HTML 不缓存；带 hash 的编译脚本和样式使用长期不可变缓存；稳定路径美术资源通过 ETag 重新验证。较大的文本响应可协商 gzip，WebP/PNG 不重复压缩。压缩缓存限定条目数及可缓存原文大小。

## 发布

- `npm run release`：构建并输出 `dist/katanpro-release/`，文件清单明确，不包含设计素材、测试、源码仓库或真实密钥。部署过程见 `DEPLOY.md`。
- `npm run build`：类型检查、前端构建、SEA 单文件打包。输出保持 `dist/katanpro-<platform>-<arch>`；临时文件位于 `dist/sea/`，不会删除前端构建结果。
- 单文件打包包含 Node 运行时，便利性不等于更小的文件体积。最低应用分发体积优先选最小运行目录。

## 保留的行为与后续边界

房间容量、游戏规则、地图、AI 难度与回退、行动倒计时、观战脱敏、交易、动画、结算、键盘和触摸交互均沿用原协议与原规则。房间仍只保存在内存，重启清空；未引入持久化、分布式服务或新增基础设施。

后续可按交易、手牌、玩家面板、结算的顺序迁移 Vue 组件。每次迁移应先确定 DOM 独占责任和类型边界，再移除对应旧渲染逻辑；现有浏览器用例继续验证真实行为。样式暂保持原规则与选择器，避免在框架迁移同时改变视觉效果。

## 验证命令

```bash
npm run typecheck
npm test
npm run test:ui
npm run test:timer-ui
npm run build
node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64
npm run release
npm ci --omit=dev --prefix dist/katanpro-release
node scripts/smoke-deployment.mjs release dist/katanpro-release
```

测试的模型服务由本地模拟器提供，不使用真实 AI Key。浏览器测试显式在 CDP 连接后导航，避免当前 Chrome 新标签页异步导航导致的初始空白页超时。截图输出于 `artifacts/`，不进入正式发布目录。最终执行结果和当前平台体积记录在 `docs/VALIDATION.md`。
