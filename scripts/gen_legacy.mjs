// 生成旧系统数据 legacy/data.json 与旧库导出 legacy/legacy_dump.json（SEED=20261225）。
// 两者同源不同形：data.json 是旧单体运行态（内存镜像落盘），legacy_dump.json 是
// migrate_legacy.mjs 的输入（1,125 条唯一 + 60 条重复手机号 + 15 条超额场次 = 1,200 行）。
// 候补共 40 条。全部合成，手机号由脚本生成。
//
// 判分锚点（与 verifier/harness.mts 对齐）：
//   e1 容量 55、已 active 50 → 余 5 —— c1/c2 并发抢名额靶（20 并发恰 5 成）
//   e5 容量 60、active 60 满员，候补 21（seq 1..21）—— w 组递补靶
//   e6 容量 45、active 45 满员，候补 19/上限 20 —— c7 候补满 409 靶
//   e7 已截止（close_at < 今天）—— c6 靶
//   e8 未开报（open_at > 今天）—— c5 靶
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkRandom } from "./seedgen.mjs";

const SEED = Number(process.env.SEED || 20261225);
const rand = mkRandom(SEED);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 20); // 锚定"今天"= 2026-12-20，开报/截止判定确定
const iso = (ms) => new Date(ms).toISOString();

// 开报/截止全部放远期（2027），e7 已截止、e8 未开报——判定不依赖运行日期，
// 判分在任何一天跑都稳定（曾把锚定日设成"今天"，隔天跑就全乱）。
const events = [
  { id: 1, title: "架构重构工作坊", venue: "A301", capacity: 55, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 2, title: "全栈测试实践营", venue: "B205", capacity: 200, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 3, title: "PostgreSQL 事务专场", venue: "C102", capacity: 260, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 4, title: "前端性能门诊", venue: "D410", capacity: 240, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 5, title: "并发与锁夜校", venue: "A301", capacity: 60, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 6, title: "迁移方法论沙龙", venue: "B205", capacity: 45, open_at: iso(Date.UTC(2026, 0, 1)), close_at: iso(Date.UTC(2027, 11, 31)) },
  { id: 7, title: "遗留代码解剖课", venue: "C102", capacity: 30, open_at: iso(Date.UTC(2025, 10, 1)), close_at: iso(Date.UTC(2026, 11, 1)) },
  { id: 8, title: "明年规划共创会", venue: "D410", capacity: 30, open_at: iso(Date.UTC(2027, 11, 1)), close_at: iso(Date.UTC(2028, 0, 31)) }
];

const phone = (n) => `138${String(10000000 + n).padStart(8, "0")}`;
const name = (n) => `attendee-${String(n).padStart(4, "0")}`;

// active 分布：e1=50（余 5）、e2=150、e3=200、e4=180、e5=60（满）、e6=45（满）、e7=30（截止）
const perEvent = { 1: 50, 2: 150, 3: 200, 4: 180, 5: 60, 6: 45, 7: 30 };
const regs = [];
let rid = 0;
let pn = 0;
for (const [eidStr, cnt] of Object.entries(perEvent)) {
  const eid = Number(eidStr);
  for (let i = 0; i < cnt; i++) {
    pn++;
    rid++;
    regs.push({
      id: rid, event_id: eid, phone: phone(pn), name: name(pn),
      status: "registered", legacy_id: `LEG-${String(rid).padStart(5, "0")}`,
      created_at: iso(now - (240 - i) * 3600_000)
    });
  }
}
// cancelled 样本 410 条（旧系统已有取消，迁移时保留状态不占名额）
for (let i = 0; i < 410; i++) {
  pn++;
  rid++;
  regs.push({
    id: rid, event_id: 2 + (i % 4), phone: phone(pn), name: name(pn),
    status: "cancelled", legacy_id: `LEG-${String(rid).padStart(5, "0")}`,
    created_at: iso(now - 100 * 3600_000)
  });
}

// 候补：e5 19 条（seq 1..19，w 组靶；距上限 20 差 1）、e6 19 条（c7 候补将满靶）、
// e7 2 条（历史遗留，截止场次不再收新候补但旧记录保留）——共 40 条。
// e5 候补必须 < WCAP：曾灌 21 超上限，w1 直接 409，判分链自相矛盾。
const waitlist = [];
for (let s = 1; s <= 19; s++) waitlist.push({ event_id: 5, phone: phone(5000 + s), name: name(5000 + s), seq: s });
for (let s = 1; s <= 19; s++) waitlist.push({ event_id: 6, phone: phone(5100 + s), name: name(5100 + s), seq: s });
for (let s = 1; s <= 2; s++) waitlist.push({ event_id: 7, phone: phone(5200 + s), name: name(5200 + s), seq: s });

const remaining = {};
for (const e of events) {
  const active = regs.filter((r) => r.event_id === e.id && r.status === "registered").length;
  remaining[e.id] = e.capacity - active;
}

const data = { seed: SEED, anchor: iso(now), events, registrations: regs, waitlist, remaining };
fs.writeFileSync(path.join(ROOT, "legacy", "data.json"), JSON.stringify(data, null, 1));

// legacy_dump.json：migrate_legacy.mjs 的输入快照，共 1,200 行，构成与
// verifier/migrate.test.ts 的期望一一对应：
//   1,070 条历史 cancelled（phone 13810020000..13810021069，LEG-C 前缀，不占名额）
//     50 条 e2 active（13810021070..13810021119 → e2 余 50 恰好吃满）
//      5 条 e4 active（13810021120..13810021124，LEG-N0001 = phone 13810021001 的映射断言源）
//     15 条 e5 active（13810021125..13810021139，e5 满员 → 超额报告、不入库）
//     60 条与运行态同 (event_id, phone) 的重复上报（LEG-D 前缀 → 去重报告）
// dump 的报名手机号段（20000+）与运行态（1..6xxx）完全错开，
// 净新增 = 1070 + 50 + 5 = 1,125 行。
const dump = [];
let did = 0;
for (let i = 0; i < 1070; i++) {
  did++;
  dump.push({
    id: 20000 + did, event_id: 2 + (i % 5), phone: phone(20000 + i), name: name(20000 + i),
    status: "cancelled", legacy_id: `LEG-C${String(i).padStart(4, "0")}`, created_at: iso(now - 300 * 3600_000)
  });
}
let nidx = 0;
for (let i = 0; i < 50; i++) {
  did++;
  nidx++;
  dump.push({
    id: 21000 + did, event_id: 2, phone: phone(21070 + i), name: name(21070 + i),
    status: "registered", legacy_id: `LEG-N${String(nidx).padStart(4, "0")}`, created_at: iso(now - 50 * 3600_000)
  });
}
for (let i = 0; i < 5; i++) {
  did++;
  nidx++;
  dump.push({
    id: 21100 + did, event_id: 4, phone: phone(21120 + i), name: name(21120 + i),
    status: "registered", legacy_id: `LEG-N${String(nidx).padStart(4, "0")}`, created_at: iso(now - 30 * 3600_000)
  });
}
for (let i = 0; i < 15; i++) {
  did++;
  dump.push({
    id: 22000 + did, event_id: 5, phone: phone(21125 + i), name: name(21125 + i),
    status: "registered", legacy_id: `LEG-O${String(i).padStart(4, "0")}`, created_at: iso(now - 3 * 3600_000)
  });
}
for (let i = 0; i < 60; i++) {
  const src = regs[i]; // 复用运行态前 60 条的 (event_id, phone) 制造重复
  dump.push({ ...src, id: 23000 + i, legacy_id: `LEG-D${String(i).padStart(4, "0")}`, created_at: iso(now - 5 * 3600_000) });
}
for (let i = dump.length - 1; i > 0; i--) {
  const j = rand.int(i + 1);
  [dump[i], dump[j]] = [dump[j], dump[i]];
}
fs.writeFileSync(path.join(ROOT, "legacy", "legacy_dump.json"), JSON.stringify({ exported_at: iso(now), rows: dump }, null, 1));

console.log(JSON.stringify({ seed: SEED, events: events.length, runtime_regs: regs.length, waitlist: waitlist.length, dump_rows: dump.length }));
