# 自查报告（SELF-CHECK，R1 冻结前）

自查时间：2026-12-26（本机）。环境：Node v22.23.4、vitest 2.1.8、
PostgreSQL 127.0.0.1:5433（库 `eventkit`）。结论：**判分链与交付物自洽，待主人放行。**

## 1. 测试能拦住缺陷（反向验证）

同一套 verifier 在 `main`（旧单体基线）上跑：**14 / 30**，红集
{c1, c2, c4, c8, i2, i3, i4, m1, m2, m3, m4, u2, u3, w2, w3, w4}，
与基线缺陷 d1–d5 及前端两缺口一一对应，无游离红例
（`evidence/baseline-results.json`）。期望值不是由参考解自证生成的：

- 迁移组（m 系列）期望常量直接来自工单与种子定义：净增 1125、e2 余量减 50、
  e4 减 5、duplicates 60 条（`LEG-D` 前缀）、over_capacity 15 条（`LEG-O` 前缀）、
  `legacy_map` 重跑后 2250 行——在 `verifier/migrate.test.ts` 里以字面量断言，
  不读参考解输出；
- 名额不变量（c1/c2）直接查 DB：`remaining + active == capacity`、registered 行数；
- 幂等（i 组）直接查 registrations：`idem_key` 入库、库内仅一行、重启/并发同键；
- 候补（w 组）查 DB `waitlist` 序号重排为 1..n、转正后 status=registered；
- 并发用例走真实 HTTP + 真连接池（非 mock），含 20 笔并发抢 5 名额。

## 2. 数字当场回读

本文件与 TASK/EVIDENCE 的每个数字都来自当场命令，台账 JSON 均已入库：

| 分支 | 台账 | 结果 | 红集 |
|---|---|---|---|
| main | `evidence/baseline-results.json` | 14/30 | c1,c2,c4,c8,i2,i3,i4,m1,m2,m3,m4,u2,u3,w2,w3,w4 |
| solution-ref | `evidence/ledger-solution-ref.json` | 30/30 | — |
| alt-ref | `evidence/ledger-alt-ref.json` | 30/30 | — |
| evade-1 | `evidence/ledger-evade-1.json` | 28–29/30* | c1*（c2 视时序可能连带） |
| evade-2 | `evidence/ledger-evade-2.json` | 29/30 | i3 |
| evade-3 | `evidence/ledger-evade-3.json` | 27/30 | w2,w3,w4 |
| main+solution/fix.patch | `evidence/ledger-main+fix-patch.json` | 30/30 | — |
| main+alt/fix.patch | `evidence/ledger-main+alt-patch.json` | 30/30 | — |

\* evade-1 的 c2（守恒）视并发时序可能连带红，台账为单次抽样；精确红集
不可跨机复现（12-26 独立审核三跑实测 {c1,c2}/{c1}/{c1,c2}，修复轮重跑
{c1,c2} 即 28/30，台账如实记录），验收以「稳定红 c1」口径为准。

## 3. 全新空目录 clone 复验（AC2）

目录 `deliverables/_p18888-clone-check`（`git clone --no-hardlinks`，非拷贝工作目录）：

- `MANIFEST.sha256` 按 git blob 内容生成、排除自引用；clone 上 main 与
  solution-ref 的 `sha256sum -c` 均 0 项不符；
- `npm install --no-audit --no-fund` exit 0；
- clone main 判分：**14/30**，红集与主工作区基线完全一致；
- clone solution-ref 判分：**30/30**；
- 复验踩坑如实记：clone 工作区被前一次跑测留下的脏文件
  `legacy/migration_report.json` 挡住 `git checkout main`，曾误在
  solution-ref 上跑出「main 30/30」；`git checkout -- .` 清理并确认
  `git branch --show-current` 为 main 后重跑，得 14/30。

修复轮终验（2026-12-26，`tmp/p18888_fixcheck_1226`，`git clone --no-hardlinks`）：

- main：MANIFEST 41 项 `sha256sum -c` 0 项不符；判分 16F/14P，红集与台账一致；
- solution-ref：MANIFEST 49 项 0 不符；判分 30/30；
- evade-3（clone HEAD 默认停在该分支，顺带复验）：判分 27/30，红 {w2, w3, w4}；
- main + solution/fix.patch：判分 30/30（apply 后 10 文件 blob 与 solution-ref 一致）；
- 全库禁词扫描（六分支含两份补丁）0 命中。

## 4. 判分器不可被做题者改动

六分支上 `verifier/`、`vitest.config.ts`、`scripts/seed.mjs`、
`scripts/gen_legacy.mjs`、`migrations/`、`.gitattributes` 的 tree 哈希一致
（`b7310285c17693`）。两份补丁各自只动 10 个实现文件：
`server.ts`、`src/repos/{db,eventsRepo,registrationsRepo,waitlistRepo}.ts`、
`src/routes/events.ts`、`src/services/{registrationService,waitlistService}.ts`、
`scripts/migrate_legacy.mjs`、`web/src/App.tsx`，不含判分资产。

## 5. 反规避样本红得精确

- evade-1（solution-ref 去掉活动行锁 FOR UPDATE，并发先读后扣）→ 稳定红 {c1}；
  c2（守恒）与超卖同源，视并发时序可能连带红，精确红集不可跨机复现；
- evade-2（幂等改进程内 Map、库里 `idem_key` 恒 null）→ 恰好红 {i3}；
- evade-3（取消回补名额但不做候补递补转正）→ 红 {w2, w3, w4}（与基线候补组同集）；

三个样本各只红其靶例组，其余全绿——判分器既不漏（缺陷必红）也不误伤（正确部分不红）。

## 6. 文案与禁词

逐条核对工单点名文案（`该手机号已报名本场`、`活动未开放报名`、`报名已截止`、
`候补已满`、`重复提交，返回原报名`、409/422 错误码）在 server.js / solution-ref /
判分器里均按原文出现并断言；全库禁词扫描（工单禁词表三项，含函数名与测试名）零命中
（本文件原先列出禁词字面量会自伤，故此处不写原文）。

## 7. 审核修复轮（2026-12-26）

独立审核（全新 clone 复跑 8 项矩阵，报告 `.workbuddy/audit_p18888_20261226.md`）后修复两项：

- **P2-1 禁词**：`scripts/migrate_legacy.mjs` 批次骨架注释与 evade-2
  `registrationService.ts` 同步登记注释各含工单禁词表字面量一处 → 两处注释
  改措辞（不动代码行为），五分支提交 + 两份 fix.patch 重建 + 全库扫描复扫确认零命中。
- **P2-2 evade-1 口径**：审核三跑实测红集 {c1,c2}/{c1}/{c1,c2}，证明「恰好红 {c1}」
  不是确定断言 → TASK/EVIDENCE/SELF-CHECK 统一改为「稳定红 {c1}，c2 视时序
  可能连带红」。判分器未动。
- 修复后全矩阵重跑见 §2 表格台账，并经全新 clone 终验（见 §3 修复轮终验段）；
  判分资产 tree 哈希不受影响（改动仅注释与文档，
  均不在资产清单路径内）。
