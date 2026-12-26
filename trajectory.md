# trajectory — p18888 构建轨迹（真实过程记录）

按时间顺序记录关键节点与踩坑，供交叉验证时对照。

## 2026-12-25 晚：题包骨架

- 定选题：旧单体（内存数组 + 300ms 模拟落盘队列）→ 三层 + PostgreSQL。
  缺陷 d1-d5 全部在 `server.js` 注释里钉明（判分靶对照表进 TASK.md）。
- `migrations/001_eventkit.sql`：events / registrations / waitlist，
  registrations.idem_key 部分唯一索引 `WHERE idem_key IS NOT NULL`，
  waitlist (event_id, seq) 唯一。
- `scripts/gen_legacy.mjs`（SEED=20261225）：dump 1,200 行 =
  1,070 cancelled + 50(e2) + 5(e4) + 15(e5 超额) active + 60 重复上报；
  phone 段分离（运行态 / dump 13810020xxx / 候补 5001+）便于 SQL 范围断言。

## 2026-12-26 上午：判分器与基线

- 六个判分文件 30 例（k/c/i/w/m/u），`global-setup.mts` 自含建库种子起服。
- 第一版基线跑出 16 红，红集与 d1-d5 预期一致；期间修了判分器自身三缺陷：
  1. `concurrent()` 入参写成 Promise 数组（发出即执行），改函数数组；
  2. u1 fetch 桩没 await handler（handler 返回 Promise）；
  3. 用例间污染：k3 借了被 c1 抢满的 e1、m1 用绝对值被 c3 改动失真、
     m3 的首跑报告被 m2 重跑覆盖、ui 打桩 startsWith 短键遮蔽长键。
  （commit 11abca0 / 6c1feb2，判分文件跨分支逐字节一致是硬约束。）
- 时间锚坑：种子锚 now=12-20，真实时钟走到 12-26 后 e1 的 close_at 过期，
  所有活动 close_at 改到 now+30d 以上；e5/e6 候补种子上限 19（留 1 给 w1）。

## 2026-12-26 午：solution-ref（30/30）

- 路线：`SELECT ... FOR UPDATE` 活动行锁串行化同场操作；幂等先查键再插，
  撞 idem_key 唯一索引（23505）后回查按 200；候补计数在行锁内应用层做。
- 迁移脚本 `scripts/migrate_legacy.mjs`：按 (event_id,phone) 去重跳过 +
  容量闸拦超额写报告 + legacy_map 旧→新映射，重跑不增行。
- 前端补 u2（候补序号）/ u3（取消二次确认）；u1 既有防连点保持绿。

## 2026-12-26 傍晚：alt-ref（30/30，三轮才绿）

- 刻意换机制：条件 UPDATE `WHERE remaining > 0` 原子扣名额（不锁行）、
  `ON CONFLICT (idem_key) DO NOTHING` 乐观幂等、候补序号 SQL 现算。
- 首跑 23 例超时，两轮定位：
  1. **池死锁**：事务内 `getEvent`/`findByIdemKey` 走 `pool.query` 再借
     第二条连接，20 并发 × 持一借二 > 池上限 10。修：事务内一律用 tx 版本
     （getEventTx / findByIdemKeyTx）。
  2. **候补序号撞车**：SQL 现算 count+1 在 READ COMMITTED 下并发同值，
     撞 (event_id,seq) 唯一索引（c1：15 单候补只活 12）。修：autoSeqInsert
     前加 `pg_advisory_xact_lock(event_id)`，只串行化序号段，扣名额仍走
     条件 UPDATE（路线对照关系保留）。
- 期间还踩了手动起服留孤儿占 8142：harness 的「启动前断言端口空闲」闸门
  把假绿拦下（设计如此），netstat + taskkill 清理。

## 2026-12-26 傍晚：evade 分支（一次一坑）

- evade-1：去行锁（无锁先读后扣）→ 恰红 {c1}。
- evade-2：幂等改进程内 Map、库里 idem_key 恒 null → 首跑误伤 i4
  （跟随者复用首请求 Promise，10 个 201 撞「至多一个 201」断言）；
  修成跟随者 await 后包 200 → 恰红 {i3}。
- evade-3：取消回补名额但不递补 → 红 {w2,w3,w4}（w4 连带：不递补则
  w1/w2 后候补基数变了，删完剩 19≠18）。第一次 replace 锚文本没命中，
  assert 拦下防止静默跑原代码。

## 2026-12-26 晚：补丁通道与复验

- main 上生成 `solution/fix.patch`（598 行）与 `alt/fix.patch`（688 行）；
  detached worktree + junction 挂 node_modules 验证判分。
- 第一次 alt 补丁验证吃了脏工作区的假红（solution 版文件残留 + git clean
  不带 -e node_modules 差点删依赖，改用 `-fd -e node_modules`）。
