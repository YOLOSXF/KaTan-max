# KaTan-Max 单服务部署

生产只启动一个 Node.js + ws 服务，同时提供 `dist/client/` 编译页面、HTTP API 和 WebSocket。不需要运行 Vite 开发服务，不需要数据库。

## 推荐：最小运行目录

在开发机或 CI（安装 Node.js >=22.12，推荐 24）执行：

```bash
npm ci
npm run release
```

得到 `dist/katanpro-release/`，包含服务端、规则、AI、编译后的前端、锁定依赖清单、许可和 `.env.example`。设计素材 `ui/`、测试、构建工具代码和真实 `.env` 不进入发布目录。

将该目录传输到目标服务器，例如 `/opt/katanpro`。目标机准备 Node.js >=22，然后执行：

```bash
cd /opt/katanpro
npm ci --omit=dev
# 可选 AI 配置：复制 .env.example 为 .env 后填写
cp .env.example .env
chmod 600 .env
HOST=0.0.0.0 PORT=52001 npm start
```

服务器只安装 `ws` 运行依赖；Vue 已打包进前端 JavaScript。修改前端后要在开发机重新构建并发布；生产目录不包含用于现场构建的源码与工具。

## systemd 常驻服务

将下方 `User` 和 `ExecStart` 中 Node 的绝对路径改成服务器实际值（可用 `command -v node` 查看）：

```ini
[Unit]
Description=KaTan-Max game server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=YOUR_DEPLOY_USER
WorkingDirectory=/opt/katanpro
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=52001
ExecStart=/usr/bin/node /opt/katanpro/server.js
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

保存为 `/etc/systemd/system/katanpro.service` 后执行：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now katanpro
sudo journalctl -u katanpro -f
```

公网访问建议使用支持 WebSocket 的 HTTPS 反向代理，页面、`/api/*`、`/ws` 都代理到同一个端口。页面在 HTTPS 下自动使用 `wss://`。如果直接暴露 HTTP 端口，应将 `HOST` 改为 `0.0.0.0` 并在服务器防火墙与云安全组放行相应 TCP 端口。

房间与对局仍在内存中，重启会清空进行中的游戏。此轮重构保持原有规则与该存储行为。

## 可选：单文件可执行程序

在与目标平台、CPU 架构相同的构建机上执行：

```bash
npm ci
npm run build
```

输出 `dist/katanpro-<platform>-<arch>`，例如 `dist/katanpro-linux-x64`。类型检查和前端构建先执行；SEA 仅清理 `dist/sea/` 工作目录，不删除 `dist/client/`。

将二进制及可选 `.env` 放在目标服务器同一目录：

```bash
chmod +x katanpro-linux-x64
HOST=0.0.0.0 PORT=52001 ./katanpro-linux-x64
```

单文件包含完整 Node 运行时，因此通常比最小源码运行包大。前端已内嵌，不需要外置目录；如需覆盖资源，在二进制旁放 `public/`，路径与 `dist/client/` 内一致（包括带 hash 的文件名），磁盘文件优先。发布时应整体更新，避免混用旧 HTML 和新脚本。

## 验证发布结果

在项目根目录执行（路径按当前平台替换）：

```bash
node scripts/smoke-deployment.mjs sea dist/katanpro-linux-x64
npm run release
npm ci --omit=dev --prefix dist/katanpro-release
node scripts/smoke-deployment.mjs release dist/katanpro-release
```

冒烟检查会启动临时本地服务，验证 Vue 入口、过渡脚本、地形资源、房间 API 与 WebSocket，不请求真实模型。
