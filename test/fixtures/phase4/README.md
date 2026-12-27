# Phase 4 公开快照夹具 / Phase 4 public snapshot fixtures

重构第四阶段使用的可重复公开对局快照。全部由真实引擎
（`game/engine.js` 的 `createGame` / `playerAct` / `serialize`）生成，
不手工编辑 JSON。校验测试：`node --test test/phase4-fixtures.test.js`。

## 场景 / Scenarios

| 文件 | 视角 | 阶段 | 覆盖点 |
|---|---|---|---|
| `setup-human.json` | viewer 0（艾拉） | setup | `legal.setupPlayer`、合法摆放目标、30 秒摆放倒计时（deadline = serverNow + 30000） |
| `play-human.json` | viewer 0（艾拉） | play | 已掷骰（3+5=8）、银行边界值 ore=0 与 sheep=29、tally `{6:1,7:2,8:1}`、含特殊字符与同毫秒重复时间戳的日志、本人 res/dev/ports/cards 可见 |
| `play-spectator.json` | viewer -1（观众） | play | 同一局面的观众视图：所有玩家 `res`/`dev`/`ports` 为 null、`cards` 为 null、`legal` 为 null；公开聚合数据（total/devCount/日志/骰子）完整 |
| `over-human.json` | viewer 0（艾拉） | over | `endedAt` 冻结、winner=0、最终 `result.ranking`、倒计时清空、全员最终 VP 公开 |

虚构角色（fictional cast）：艾拉（seat 0，human）、博恩（seat 1，bot）、卡珊（seat 2，human）。
不含任何真实姓名、令牌（token）、密码（password）、密钥或未过滤的私人通信；
`serialize` 按视角脱敏，测试额外扫描敏感字样。

## 生成 / Generation

```bash
node test/fixtures/phase4/generate.mjs
```

- 种子 PRNG（mulberry32，seed 20261227）。引擎在模块链接时快照
  `node:crypto` 的具名导入，因此生成器用 `module.registerHooks`
  在加载 `game/engine.js` 之前把该导入替换为读取共享确定性状态的
  shim（`randomInt`/`randomUUID`）；`Date.now` 与 `Math.random` 同样受控。
- 每个场景开始时重置时钟、PRNG 与 id 计数器，因此四个夹具的玩家 id
  完全一致，跨夹具比较稳定。
- 时间全部从固定基准 `1767225600000`（2026-01-01T00:00:00Z）派生并逐步推进；
  地图、目标 ID、玩家、库存、日志、骰子、计时全部冻结。
- 骰子通过队列强制：前三回合 6、7、7，第四回合（seat 0）掷 8 后在
  回合中途截取快照，保证 tally 恰为 `{6:1,7:2,8:1}` 且 `rolled=true`。
- 银行边界值在生产结算后钉住：ore 全部转入 seat 2 手牌（银行=0），
  sheep 差额在手牌与银行间回补至恰好 29；总卡数守恒（145）。
- 特殊字符日志行经引擎自身 `addLog` 追加，与前一条共享同一冻结毫秒，
  用于校验同毫秒重复时间戳的排序稳定性。
- 重复运行输出逐字节一致；如引擎行为变化导致夹具漂移，先审查差异再重新生成。

## 计时重定位 / Timer re-anchoring

JSON 中的 `serverNow` 与每个 `timers[].deadline` 都是冻结的绝对服务端时间戳。
接收方必须在接收时刻重定位（re-anchor）：

```
displayNow = serverNow + (localNow - receivedAt)
remaining  = deadline - displayNow
```

即倒计时以原截止点为准继续走，不因加载夹具而重置。夹具测试用任意
接收锚点验证该公式；浏览器端对应 `frontend/state/clock.ts` 的
`recordClockSnapshot` / `serverNowAt`。`over-human.json` 无计时器，
总时长应冻结在 `endedAt - startedAt`。

## 隐私 / Privacy

只保存公开视图。观众夹具不得出现任何私有手牌、发展卡明细或港口费率；
人类视图只含本人私有字段。禁止把真实房间导出直接放入本目录。
