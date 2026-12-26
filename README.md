# eventkit 题包（p18888）

活动报名系统的旧单体迁移题（React + Node · 困难）。
题面见 `TASK.md`，证据链见 `EVIDENCE.md`。

## 快速跑通

```bash
# 前置：PostgreSQL @ 127.0.0.1:5433（postgres/clawhunt123）
npm install
bash verifier/run.sh          # 30 例判分，全自动建库/迁移/种子/起服/停服
```

判分编排（`verifier/global-setup.mts`）幂等：建库 → 建表 → 种子
（SEED=20261225，8 场次 + 运行态报名 + 1,200 行旧库导出）→ 起服务
（端口 8142，启动前断言端口空闲；入口按 `server.js`/`server.ts` 存在性
自动切换，判分文件跨分支逐字节一致）→ 六文件串行判分 → 进程树停服。

## 分支导览

- `main`：旧单体基线（缺陷 d1-d5：先读后扣 / 内存幂等 / 不落库 /
  重复取消 409 / 候补不递补）＋判分器。判分 14 红 / 16 绿，归因见 EVIDENCE.md。
- `solution-ref`：参考解（活动行 FOR UPDATE + 先查键再插 + 应用层候补计数）。30/30。
- `alt-ref`：第二正确实现（条件 UPDATE 原子扣名额 + UPSERT 幂等 +
  SQL 现算候补序号）。30/30。
- `evade-1/2/3`：半吊子修复样本，分别恰好红 {c1} / {i3} / {w2,w3,w4}。

`main` 分支带 `solution/fix.patch` 与 `alt/fix.patch`，`git apply` 后判分均 30/30。

## 目录

```
server.js              旧单体（仅 main；缺陷都在这）
server.ts              三层入口（仅 solution-ref/alt-ref/evade-*）
src/routes|services|repos   三层实现（同上分支）
migrations/001_eventkit.sql  建表（六分支逐字节一致）
scripts/migrate.js     建库+建表
scripts/seed.mjs       运行态种子（SEED=20261225，8 场次）
scripts/gen_legacy.mjs 旧库导出生成器（legacy/legacy_dump.json，1,200 行）
scripts/migrate_legacy.mjs   旧数据迁移（仅参考解分支；m 组靶）
legacy/                data.json / legacy_dump.json / migration_report.json
web/                   React 18 前端（列表/报名/候补徽标；solution 侧 +取消交互）
verifier/              30 例判分器（contract/capacity/idem/waitlist/migrate/ui + harness + run.sh）
evidence/              各分支与补丁通道判分台账 JSON
solution/ alt/         补丁通道（main 分支）
TASK.md README.md EVIDENCE.md SOURCES.md SELF-CHECK.md trajectory.md
```
