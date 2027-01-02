# EVIDENCE — p18888 eventkit 判分证据链

所有数字来自当场执行的 `npx vitest run --reporter=json` 台账（`evidence/*.json`），
环境与命令见 README。原始输出可逐文件复算，不存在转抄数字。

## 1. 环境与版本（判分当场）

- Node 22.x / npm；TypeScript 5.7.2；vitest 2.1.8；Express 5.1.0；pg 8.13.1；
  React 18.3.1（UI 判分 jsdom 25.0.1，根 resolve alias 强制 React 单例）。
- PostgreSQL @ 127.0.0.1:5433（postgres/clawhunt123），判分编排自动建库
  `eventkit` + 建表 + 种子（SEED=20261225：8 场次、运行态报名、候补
  e5=19/e6=19、旧库导出 1,200 行）。
- 起服前 harness 显式断言 8142 端口空闲（防孤儿进程假绿；实测拦下过一次
  手动起服残留）；停服用 `taskkill /T` 收整个进程树。
- 被测入口由 `resolveEntry()` 按文件存在性选 `server.js`（基线）或
  `server.ts`（三层解），判分文件跨分支逐字节一致。

## 2. 判分矩阵（台账 JSON 可回读）

| 分支 | 结果 | 红集（当场从 JSON 提取） |
|---|---|---|
| main（基线） | 14 / 30 | c1, c2, c4, c8, i2, i3, i4, m1-m4, u2, u3, w2, w3, w4（16 例） |
| solution-ref | 30 / 30 | — |
| alt-ref | 30 / 30 | — |
| evade-1 | 28–29 / 30* | c1*（c2 可能连带） |
| evade-2 | 29 / 30 | i3 |
| evade-3 | 27 / 30 | w2, w3, w4 |
| main + solution/fix.patch | 30 / 30 | — |
| main + alt/fix.patch | 30 / 30 | — |

\* evade-1 的 c2（守恒）视并发时序可能连带红（超卖与守恒破坏同源），
台账记录的是单次抽样；精确红集不可跨机复现，验收以「稳定红 c1」口径为准
（12-26 审核三跑 {c1,c2}/{c1}/{c1,c2}，修复轮重跑 {c1,c2}=28/30）。

台账文件：`evidence/baseline-results.json`（main）、各分支
`evidence/ledger-<branch>.json`、main 上
`evidence/ledger-main+fix-patch.json`、`evidence/ledger-main+alt-patch.json`。

## 3. 基线红集归因（每例红得可解释）

- **c1, c2**（并发超卖 / 名额守恒）← d1：先读后扣间隔 300ms 无锁。
  对照 c3（取消回补）/ c5-c7（窗口与上限语义）绿：单线程语义本来就对，红在互斥缺失。
- **c4**（重复取消幂等 200）← d4：基线第二次取消 409。
- **c8**（报名必须落库）← d3：数据全在内存，库里零行。
- **i2, i3, i4**（幂等落库面）← d2：idem 只在内存 Map。
  i1（同键两次同报名号）基线侥幸绿——Map 重启前可用，钉「行为对不等于持久对」。
- **m1-m4**（迁移全家）← 基线没有 `scripts/migrate_legacy.mjs`。
- **w2, w3, w4**（递补/重排/退候补）← d5：候补能进不能出。
  w1（进候补带序号）/ w5（守恒）绿作锚。
- **u2, u3**（候补序号显示 / 取消二次确认）← 基线前端缺失；u1（防连点）绿钉既有行为。
- 14 例绿全部是「旧行为钉桩」或「行为面侥幸」，证明基线可运行，红集精确对应迁移缺口。

## 4. 反规避样本设计（AC4：不完整实现与规避测试不通过）

每个 evade 分支从 solution-ref 派生，只植入一处「看似合理」的偷懒，
其余用例保持绿——证明判分器对这些点是单点敏感的：

- evade-1「包了事务就并发安全」：去活动行锁。稳定红 c1
  （300ms 窗口内两事务互不可见 → 超卖）；c2（守恒）与超卖同源，
  视并发时序可能连带红——12-26 独立审核三跑实测 {c1,c2}/{c1}/{c1,c2}，
  精确红集不可跨机复现，故口径写「稳定红」不写「恰好红」。
- evade-2「幂等行为全对」：键只存进程内 Map，库里 idem_key 恒 null。
  恰红 i3；i1/i2/i4/i5 仍绿，证明「行为面」与「持久面」断言分离——
  内存幂等冒充入库被单点抓出。
- evade-3「名额回补但递补以后做」：取消不转正候补。红 w2（不递补）、
  w3（序号不重排）、w4（候补基数连带失真）；c 组守恒仍绿——
  守恒查不出不递补，行为断言才是有效闸门。

## 5. 不同正确实现均通过（AC4 后半）

solution-ref 与 alt-ref 机制完全不同（行锁 vs 条件 UPDATE 原子扣减；
先查键再插 vs UPSERT 乐观幂等；行锁内应用层计数 vs SQL 现算序号 +
advisory 锁），判分均 30/30；两条补丁通道 `git apply` 后也均 30/30。

## 6. 复验（全新空目录 clone）

见 `SELF-CHECK.md` §复验：`git clone` 到全新目录 → `npm install` →
`bash verifier/run.sh`，main 基线 14 红 / solution-ref 30 绿当场复现。

## 7. 独立运行验证（2027-01-02，订单消息 #7296 补证）

应平台客诉助手反馈补做：全新 clone（HEAD=34e8bb8）上重跑三场景——
main 基线 16 红/14 绿（红集与本文件 §2 台账逐例一致）、solution-ref 30/30、
main+solution/fix.patch 30/30；环境 Node v22.23.4 / npm 10.9.9 /
PostgreSQL 17.6 / vitest 2.1.8。环境版本、复现步骤、预期 vs 实际与
文件/行号定位见 `evidence/VERIFICATION-20270102.md`，
脱敏原始输出在 `evidence/verify-20270102/`（main.log / solution-ref.log /
main-plus-fixpatch.log）。本轮未改动任何代码与判分资产。
