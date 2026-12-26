# eventkit 报名系统：旧单体迁移到三层架构（React + Node · 困难）

## 背景

eventkit 是一个活动报名/候补平台。旧系统是 Node 单体 `server.js`：业务数据全在
进程内存数组里，靠一个 300ms 的模拟落盘队列「异步持久化」。业务量上来后，
超卖、幂等失忆、候补不递补的问题集中爆发，还积压了 1,200 行旧 JSON 导出
（`legacy/legacy_dump.json`）需要迁入新库。

本题包考察「重构迁移」：在保留全部对外契约（路由、响应结构、错误文案）的
前提下，把内存单体重构为三层架构（routes / services / repos）+ PostgreSQL
持久化，把旧数据迁入新库并处理其中的脏数据，同时修掉迁移暴露出的并发缺陷。

## 分支与交付形态

- `main`：旧单体基线 `server.js`（缺陷 d1-d5）＋判分器 `verifier/`（30 例）。
  基线判分 14 / 30，红集与归因见 `EVIDENCE.md`。
- 你需要在 `main` 基础上完成迁移与缺陷修复。参考解见 `solution-ref`，
  第二正确实现见 `alt-ref`，两者判分均 30/30。
- `evade-1/2/3` 是「半吊子修复」样本，验证判分器能抓住规避：
  各自稳定红 {c1} / {i3} / {w2, w3, w4}。注意 evade-1 的守恒断言 c2
  与超卖同源，视并发时序可能连带红（精确红集不可跨机复现）。

`main` 分支带 `solution/fix.patch` 与 `alt/fix.patch`，`git apply` 后判分均 30/30。

## 既有行为（旧系统已做对，迁移后必须保持）

- `GET /api/events`、`GET /api/events/:id`：活动列表/详情，字段含
  `capacity / remaining / open_at / close_at / waitlist_count`。
- `POST /api/events/:id/registrations`：报名。窗口外 422（文案
  「活动未开放报名」/「报名已截止」），活动不存在 404，同手机号重复报名
  409（文案「该手机号已报名本场」），满员转候补 201（`data.waitlist` 带序号）。
- `GET /api/events/:id/registrations`：生效报名列表（status=registered）。
- 取消接口 `POST /api/registrations/:id/cancel`。
- 前端：活动列表 + 报名按钮 + 候补序号展示（`web/`，React 18 + Vite）。

## 迁移需求（判分靶）

### 1. 持久化与三层架构（c8 / m 组靶）

- 数据落 PostgreSQL（库名 `eventkit`），表见 `migrations/001_eventkit.sql`：
  `events`（capacity/remaining 守恒）、`registrations`（status:
  registered/cancelled，可空 `idem_key` 有部分唯一索引）、`waitlist`
  （(event_id, seq) 唯一）。
- 代码结构 routes / services / repos 分层；判分器不检查目录，但 DB 断言
  （c8「报名必须落库」、i3「idem_key 必须入库」）让内存实现无处遁形。

### 2. 名额不变量与并发互斥（c1/c2 靶，基线缺陷 d1）

- 不变量：`remaining + active = capacity`，任何时刻任何并发下成立。
- 满员场次并发 N 笔：恰好 remaining 笔拿到报名（status=registered），
  其余全部进候补，无一 4xx/5xx（c1 钉这三点）。
- 取消回补一个名额：取消后同名再报必须成功（c3，基线侥幸绿，不得改坏）。
- 重复取消幂等 200、响应一致，绝不二次退名额（c4，基线 409 即缺陷 d4）。

### 3. 幂等提交（i 组靶，基线缺陷 d2）

- `POST` 报名可带 `idem_key`：同键重复提交只算一次，两次都 2xx 且返回
  **同一报名号**；库里该手机号只有一行 registered；`idem_key` 必须写进
  registrations（重启后依然有效）；并发同键 10 笔库里恰一行、至多一个 201。
- 不同键同人同场第二笔仍 409——幂等键不是绕过唯一性的后门。

### 4. 候补递补（w 组靶，基线缺陷 d5）

- 取消后，序号最前的候补**自动转正**：插回 registrations、即时扣回名额、
  剩余候补序号重排为 1..n 无空洞。
- 主动退候补 `DELETE /api/waitlist/:id`：删除后不再出现在列表、序号重排。
- 候补上限 20/场：第 21 位 409（文案「候补已满」）。

### 5. 旧数据迁移（m 组靶）

- 实现 `scripts/migrate_legacy.mjs`：读 `legacy/legacy_dump.json`
  （1,200 行）写入 registrations，并处理三类脏数据：
  - 1,070 条历史 cancelled → 原样迁入（status=cancelled，不占名额）；
  - 60 条与运行态同 (event_id, phone) 的重复上报 → **跳过并写入报告**
    `legacy/migration_report.json` 的 `duplicates`（含旧行 ID，前缀 LEG-D）；
  - 15 条 e5 超额 active（场次已满）→ **不迁入报名**，写入 `over_capacity`。
- 净新增 1,125 行；e2/e4 余量各减 50/5（active 行吃名额）；
  **重跑不增行**（幂等迁移）。

## 前端增量（u 组靶）

- `u1`：报名按钮提交后立即禁用防连点（旧界面既有行为，基线绿锚，不得改坏）。
- `u2`：候补列表显示序号（基线不显示 → 红，必须补齐）。
- `u3`：取消需二次确认——首次点击只出确认条，确认后才发请求
  （基线直接取消 → 红，必须补齐）。

## 判分

```bash
# 前置：PostgreSQL @ 127.0.0.1:5433（postgres/clawhunt123）
npm install
bash verifier/run.sh    # 30 例：k1-k5 / c1-c8 / i1-i5 / w1-w5 / m1-m4 / u1-u3
```

判分编排 `verifier/global-setup.mts` 自含环境：建库 → 迁移 → 种子
（SEED=20261225）→ 起被测服务（入口按文件存在性自动选 `server.js`/`server.ts`，
端口 8142，启动前断言端口空闲）→ 串行判分 → 进程树停服。

## 边界与禁项

- 不许把「迁移」做成本题没有的事：不改路由前缀、不改错误文案、
  不加鉴权（这是另一单的范围）。
- 候补上限 20 与 dump 构成（1,070/55/15/60）是钉死常量，改了判分必红。
- 72 小时交付窗口内完成；参考范围：后端重构 + 迁移脚本 + 前端增量 +
  自查复验，排除项：鉴权、支付、活动 CRUD 管理端。
