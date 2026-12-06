# 吊杆换景编排系统(FlyCue)

大剧院舞台吊杆换景的全栈编排与执行系统。舞美录入每根吊杆的挂片(景片/灯具/幕布/道具)与重量,
系统为每个换景提示(Cue)排出波次计划——哪些吊杆同波升降、哪些必须串行让位;
操作员页面随演出进度实时推送下一步动作,并对**纵深挂碰、配重跑车、电机功率、音乐时长**四类硬约束做强制校验。

## 技术栈

- Monorepo(npm workspaces)+ TypeScript 全栈严格模式
- `packages/shared`:纯 TS 领域模型与排程引擎(前后端同一份规则,零 IO 依赖,可单测)
- `packages/server`:Express + `ws`,REST 配置接口 + WebSocket 状态/日志广播 + JSON 持久化
- `packages/web`:React 18 + Vite + React Router,深色控制室风格五个工位页面

## 启动

```bash
npm install
npm run dev          # 并行启动后端(4000)与前端(5173,代理 /api 与 /ws)
# 单独启动:npm run dev:server / npm run dev:web
```

打开 http://localhost:5173 。数据首次启动自动播种(30 根吊杆 + 6 个示范提示),
持久化在 `packages/server/data/store.json`,日志页可一键恢复种子。

## 验证

```bash
npm run typecheck                 # 三个包严格类型检查
npm run build -w @flycue/web      # 前端生产构建
npx tsx scripts/smoke.mts         # 26 项端到端断言(需后端在跑)
npx tsx scripts/ws-check.mts      # WebSocket 推送链路验证(需完整 dev 环境)
```

## 四条硬约束如何落地

| 约束 | 处理策略 | 代码位置 |
| --- | --- | --- |
| 相邻吊杆景片纵深重叠,交错升降会挂住 | 挂片录入纵深包络;重叠杆**反向交错强制串行**(上升杆先清空路径,下降杆再进场),同向可同波;静止杆悬在行程内未归端位则**阻断**并提示先让位 | `shared/src/rules.ts` `scheduler.ts` |
| 配重铁按满载配,中途卸景后失衡跑车 | 以装台满载为配重基准,实时挂重偏差超容差即判失衡并**锁止**;整改签名或双人强制确认(留痕)后放行;**过载永远硬阻断,不可豁免** | `rules.ts` `evaluateBalance`、`server/src/api.ts`、`runner.ts` |
| 一个提示电机总功率有上限 | 拓扑分层(安全前驱优先)+ 层内按优先级/耗时的贪心波次装箱,单波功率 ≤ 上限,波间留安全间隔;单机超功率直接阻断 | `scheduler.ts` `packWaves` |
| 赶不上音乐时长,取舍权衡 | P0 必保、绝不裁剪;超时时逐档延后 P2→P1,每砍一个动作重排一次;只保 P0 仍超时则**如实报超时**并给改善建议,绝不静默删减;全部取舍进排程报告与日志 | `scheduler.ts` `scheduleCue` |

## 页面

1. **总览** — 挂重/配重异常/动作中统计、问题杆清单、今晚提示单、全局约束参数
2. **吊杆台账** — 30 根杆的挂片录入(重量、纵深包络、下垂点)、电机参数、配重整改签名与双人强制确认
3. **提示单编排** — Cue 编辑器(目标位、P0/P1/P2 优先级、到位卸景),一键试排看波次时间线与完整排程报告
4. **演出执行** — 操作员工位:待发(重新全量校验)→ 逐波 GO(或自动推进)→ 实时位置进度、下一步推送、暂停、急停/复位
5. **运行日志** — 全部操作、警告、阻断、安全确认、急停留痕,可筛选检索

## 目录

```
packages/shared/src/
  types.ts       领域类型与 WS 消息协议
  rules.ts       负载/配重/纵深碰撞纯规则
  scheduler.ts   排程引擎:碰撞建模 → 拓扑分层 → 功率装箱 → 超时裁剪
  seed.ts        30 杆 + 6 个示范提示的种子数据
packages/server/src/
  store.ts       JSON 持久化(运行态不落地)
  ws.ts          WebSocket 广播
  runner.ts      演出执行引擎(波次定时器、模拟位置、卸景、急停)
  api.ts         REST 路由
packages/web/src/
  pages/         五个工位页面
  components/    排程时间线、问题清单、通用 UI
scripts/         冒烟与推送验证脚本
```

## 安全模型说明

这是一套**排程决策与操作留痕系统**,不直接驱动真实电机。所有阻断/锁止判定都在服务端排程与待发闸门执行,
前端只做展示;急停在模拟引擎中表现为全部动作冻结并锁定后续 GO,真实剧场应对接 PLC/电机控制系统的硬接线急停回路。
