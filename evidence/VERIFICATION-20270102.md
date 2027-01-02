# 独立运行验证记录（订单消息 #7296 补证，2027-01-02）

应平台客诉助手修正反馈（消息 #7296）补做：本记录全部数字来自**全新 clone、
与交付工作区完全隔离**的当场运行，非转抄旧台账。原始输出（脱敏后）在
`evidence/verify-20270102/` 三个日志文件中，可逐行核对。

## 1. 验证方式与环境版本（当场读取）

- 验证用仓库：`git clone` 远程 `main`（部署于 github.com/vivo21/p18888-eventkit-legacy-migration），
  clone 后 `git rev-parse HEAD` = `34e8bb8bd3777f92c712d81cfb3ae5782f071660`，
  与平台 delivery_check 读取的 commit 一致；验证期间未改动任何判分资产。
- Node v24 不采用；验证机实际使用与交付自查一致的工具链：
  - Node v22.23.4（`node -v`）
  - npm 10.9.9（`npm -v`）
  - PostgreSQL 17.6（`psql --version`），服务地址 127.0.0.1:5433
    （本机共享测试库；凭据按仓库既有约定配置，非生产凭据，本文件不复述）
  - vitest 2.1.8（`npx vitest --version`，运行头 `RUN v2.1.8` 亦印证）
- 依赖版本取自 `package.json`（lock 未动）：express 5.1.0、pg 8.13.1、
  react 18.3.1、typescript 5.7.2、jsdom 25.0.1、tsx 4.19.2。
- `npm install --no-audit --no-fund` exit 0，added 205 packages。

## 2. 复现步骤（买家可原样执行）

1. 前置：PostgreSQL 在 127.0.0.1:5433 可连（凭据见 README「快速跑通」节，
   为本机测试库口令，非生产/个人凭据）。
2. `git clone https://github.com/vivo21/p18888-eventkit-legacy-migration.git`
   （匿名即可；本次验证因网络代理改走 SSH 部署密钥，仓库内容与匿名一致）。
3. `npm install --no-audit --no-fund`
4. 基线：`git checkout main && bash verifier/run.sh`
5. 参考解：`git checkout solution-ref && bash verifier/run.sh`
6. 补丁通道：`git checkout main && git apply solution/fix.patch && bash verifier/run.sh`

判分编排（`verifier/global-setup.mts` L24-43）自动建库 `eventkit`、建表、
灌种子（SEED=20261225）、断言 8142 端口空闲后起服、串行判分、taskkill 收进程树，
无需人工干预。

## 3. 结果：预期 vs 实际（三个场景全部吻合交付台账）

### 3.1 main 基线（commit 34e8bb8）

- 预期（EVIDENCE.md §2 台账）：14 passed / 16 failed，红集
  {c1, c2, c4, c8, i2, i3, i4, m1, m2, m3, m4, u2, u3, w2, w3, w4}。
- 实际（`verify-20270102/main.log`）：`Tests 16 failed | 14 passed (30)`，
  红集逐例一致；典型断言现场：
  - c1「并发抢名额成功数必须恰好等于余量」expected 5, received 20（超卖，缺陷 d1）
  - c2「remaining 与实际 active 必须一致」expected 55, received 74（守恒破坏）
  - c4「重复取消必须幂等 200，不得 409」expected 200, received 409（缺陷 d4）
  - c8「报名必须写入 registrations 表」expected 1, received 0（缺陷 d3 不落库）
  - m1/m2「基线无迁移脚本即红」Cannot find module scripts/migrate_legacy.mjs
  - w2「序号最前的候补必须在取消后自动转正」undefined（缺陷 d5 候补不递补）
  - u2/u3 候补序号徽标与取消二次确认缺失（前端两缺口）
- 结论：基线可独立启动、稳定复现，红集精确对应缺陷 d1-d5 与前端缺口（AC2）。

### 3.2 solution-ref 参考解（commit 947feb0）

- 预期：30/30。实际（`verify-20270102/solution-ref.log`）：
  `Test Files 6 passed (6)`、`Tests 30 passed (30)`，exit 0。

### 3.3 main + solution/fix.patch 补丁通道

- 预期：`git apply` 后 30/30。实际（`verify-20270102/main-plus-fixpatch.log`）：
  apply 改动 10 个实现文件（web/src/App.tsx、server.ts、src/**、
  scripts/migrate_legacy.mjs），`Tests 30 passed (30)`，exit 0；
  验证后已 `git checkout -- . && git clean -fd` 还原，未留残留。

## 4. 当前版本文件/行号定位（供直接点开核对）

以下 blob 链接钉在 commit `34e8bb8bd3777f92c712d81cfb3ae5782f071660`：

- 任务说明：`TASK.md`（L1 题面；L37 迁移需求五靶；L88 判分入口）
- 判分入口：`verifier/run.sh` L1-7（唯一入口，30 例）
- 判分编排：`verifier/global-setup.mts` L24-43（建库/迁移/种子/起服/停服）
- 并发与守恒断言：`verifier/capacity.test.ts` L9-22（c1 恰 5 成功）、
  L24-32（c2 守恒）、L45-54（c4 重复取消幂等）
- 迁移期望常量：`verifier/migrate.test.ts` L57（净增 1125）、L74（重跑 2250）、
  L77-83（60 重复 + 15 超额逐条带原因）
- 判分矩阵台账：`EVIDENCE.md` L18-37（矩阵 + 红集归因 L39-51）
- 自查与反规避设计：`SELF-CHECK.md` L6-39（反向验证 + 台账表）、
  L72-79（evade 样本红得精确）
- 来源与授权：`SOURCES.md`（合成数据声明与许可证说明）
- 本轮补证：`evidence/VERIFICATION-20270102.md`（本文件）与
  `evidence/verify-20270102/` 三个脱敏日志

## 5. 脱敏说明

三个日志已做脱敏：本机绝对路径替换为 `<repo>`/`<workdir>` 占位；
全文不含 API key、令牌、数据库口令、个人身份信息（扫描
clawhunt123/cph_/token/password/secret 零命中）。日志中的报名手机号
（1391110xxxx / 13810021xxx）为种子脚本生成的合成号码，非真实个人信息。

## 6. 边界声明

本轮只新增验证证据与文档，**未改动任何代码、判分器、种子或依赖**
（diff 仅 `evidence/`、`EVIDENCE.md`、`MANIFEST.sha256`）；
此前交付的判分资产 tree 哈希不受影响。