// eventkit 旧系统（初始 workspace）：单文件回调单体，Express 5 只是依赖版本，
// 代码风格停在 Express 4 年代——全局内存数组当库、data.json 异步落盘、
// 名额先读后扣。这是「要被迁移的对象」，不是参考答案。
// 已知缺陷（判分靶，对照表见 TASK.md）：
//   d1 名额先读后扣，读与扣之间隔着 300ms 模拟的落盘队列 → 并发超卖（c1/c2 靶）
//   d2 幂等键只存内存 Map，不入库；重启即失忆（i 组靶）
//   d3 数据全在内存，库里没有任何行（c8/m 组的 DB 断言必红）
//   d4 重复取消返回 409，不满足「取消幂等 200」的迁移要求（c4 靶）
//   d5 候补递补与退候补完全未实现（w1/w3/w4/w5 靶）
// 参考解在 solution-ref：routes/services/repos 三层 + PostgreSQL。
const express = require("express");
const fs = require("fs");
const path = require("path");

const PORT = Number((process.argv.find((a) => a.startsWith("--port=")) || "--port=8142").split("=")[1]);
const DATA = path.join(__dirname, "legacy", "data.json");
const WCAP = 20; // 每场候补上限

const raw = JSON.parse(fs.readFileSync(DATA, "utf8"));
const events = raw.events; // {id,title,venue,capacity,open_at,close_at}
const regs = raw.registrations;
const waitlist = raw.waitlist;
const remaining = raw.remaining; // 冗余名额（旧代码启动时算好）
const idem = new Map(); // 缺陷 d2：幂等键只在内存

let nextRegId = 100000;
let nextWlId = 100000;

function persist() {
  // 缺陷 d3 的写实：真实旧系统在这里异步写 JSON 文件（模拟消息队列 300ms），
  // 读判定与写结果之间永远存在窗口。
}

const ok = (res, data) => res.json({ code: 0, data, msg: "ok" });
const err = (res, code, msg, data = null) => res.status(code).json({ code, data, msg });

const activeCount = (eventId) =>
  regs.filter((r) => r.event_id === eventId && r.status === "registered").length;

const app = express();
app.use(express.json());

app.get("/api/healthz", (_req, res) => ok(res, { ok: true, version: "legacy-0.9.7" }));

app.get("/api/events", (_req, res) =>
  ok(res, events.map((e) => ({ ...e, remaining: remaining[e.id], waitlist_count: waitlist.filter((w) => w.event_id === e.id).length })))
);

app.get("/api/events/:id", (req, res) => {
  const e = events.find((x) => x.id === Number(req.params.id));
  if (!e) return err(res, 404, "活动不存在");
  ok(res, { ...e, remaining: remaining[e.id], waitlist_count: waitlist.filter((w) => w.event_id === e.id).length });
});

app.get("/api/events/:id/registrations", (req, res) => {
  const eid = Number(req.params.id);
  if (!events.find((x) => x.id === eid)) return err(res, 404, "活动不存在");
  ok(res, regs.filter((r) => r.event_id === eid && r.status === "registered"));
});

app.get("/api/events/:id/waitlist", (req, res) => {
  const eid = Number(req.params.id);
  if (!events.find((x) => x.id === eid)) return err(res, 404, "活动不存在");
  ok(res, waitlist.filter((w) => w.event_id === eid).sort((a, b) => a.seq - b.seq));
});

// —— 报名（缺陷 d1 先读后扣、d2 内存幂等）——
app.post("/api/events/:id/registrations", async (req, res) => {
  const eid = Number(req.params.id);
  const e = events.find((x) => x.id === eid);
  if (!e) return err(res, 404, "活动不存在");
  const { phone, name, idem_key } = req.body || {};
  if (!phone || !name) return err(res, 422, "手机号与姓名必填");

  if (idem_key && idem.has(idem_key)) {
    const r = regs.find((x) => x.id === idem.get(idem_key));
    return res.status(200).json({ code: 0, data: r, msg: "重复提交，返回原报名" });
  }

  const now = Date.parse(new Date().toISOString());
  if (Date.parse(e.open_at) > now) return err(res, 422, "活动未开放报名");
  if (Date.parse(e.close_at) < now) return err(res, 422, "报名已截止");

  if (regs.some((r) => r.event_id === eid && r.phone === phone && r.status === "registered")) {
    return err(res, 409, "该手机号已报名本场");
  }

  const seat = remaining[eid]; // 先读
  if (seat <= 0) {
    const wl = waitlist.filter((w) => w.event_id === eid);
    if (wl.length >= WCAP) return err(res, 409, "候补已满");
    const w = { id: nextWlId++, event_id: eid, phone, name, seq: wl.length + 1 };
    waitlist.push(w);
    persist();
    return res.status(201).json({ code: 0, data: { waitlist: w }, msg: "名额已满，已入候补" });
  }

  // 缺陷 d1：读与扣之间的 300ms 窗口（异步落盘队列的写实）
  await new Promise((r) => setTimeout(r, 300));
  remaining[eid] = seat - 1; // 后扣——并发下必然超卖

  const r = {
    id: nextRegId++, event_id: eid, phone, name, status: "registered",
    legacy_id: `NEW-${nextRegId}`, created_at: new Date().toISOString()
  };
  regs.push(r);
  if (idem_key) idem.set(idem_key, r.id);
  persist();
  res.status(201).json({ code: 0, data: r, msg: "ok" });
});

// —— 取消（缺陷 d4：重复取消 409；无候补递补 d5；不落库 d3）——
app.post("/api/registrations/:id/cancel", (req, res) => {
  const id = Number(req.params.id);
  const r = regs.find((x) => x.id === id);
  if (!r) return err(res, 404, "报名不存在");
  if (r.status === "cancelled") return err(res, 409, "已取消，请勿重复操作");
  r.status = "cancelled";
  remaining[r.event_id] += 1;
  persist();
  ok(res, r);
});

app.delete("/api/waitlist/:id", (req, res) => {
  const id = Number(req.params.id);
  const i = waitlist.findIndex((w) => w.id === id);
  if (i < 0) return err(res, 404, "候补记录不存在");
  waitlist.splice(i, 1);
  persist();
  ok(res, { id, status: "dropped" });
});

app.get("/api/registrations/:id", (req, res) => {
  const r = regs.find((x) => x.id === Number(req.params.id));
  if (!r) return err(res, 404, "报名不存在");
  ok(res, r);
});

app.listen(PORT, () => console.log(`eventkit legacy on ${PORT}`));
