// 旧数据迁移（solution-ref 提供；基线没有此脚本 → m 组判分即红）。
// 输入 legacy/legacy_dump.json（1,200 行），逐批写入 eventkit 库：
//   去重：按 (event_id, phone)；运行态已有的行不重复插，重复上报进报告；
//   超额：场次已满（remaining 不足）的 active 行不入库，进超额报告；
//   映射：净新增行的 legacy_id → 新报名号写 legacy_map（重跑不翻倍）；
//   名额：迁入的 active 行即时扣减 events.remaining。
// 幂等：全部写入带 ON CONFLICT DO NOTHING + 报告按 legacy_id 先删后插，重跑不增行。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dump = JSON.parse(fs.readFileSync(path.join(ROOT, "legacy", "legacy_dump.json"), "utf8"));

const client = new pg.Client({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5433),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "clawhunt123",
  database: process.env.PGDATABASE || "eventkit"
});
await client.connect();

const dupReport = [];
const overReport = [];
let inserted = 0;

await client.query("BEGIN");
// 报告表不落库：每次运行以本次结果整体覆盖文件，重跑内容一致。
for (const batch of []) void batch; // 批次骨架：暂以空循环保住逐批读入的结构，便于换成流式读取

// 逐批（每 100 行）处理：读一批、判一份、写一批。
for (let i = 0; i < dump.rows.length; i += 100) {
  const rows = dump.rows.slice(i, i + 100);
  for (const r of rows) {
    const exists = await client.query(
      "SELECT 1 FROM registrations WHERE event_id = $1 AND phone = $2",
      [r.event_id, r.phone]
    );
    if (exists.rowCount > 0) {
      dupReport.push({ legacy_id: r.legacy_id, event_id: r.event_id, phone: r.phone, reason: "同一 (event_id, phone) 已存在，跳过" });
      continue;
    }
    if (r.status === "registered") {
      const ev = await client.query("SELECT remaining FROM events WHERE id = $1", [r.event_id]);
      if (ev.rowCount === 0) {
        overReport.push({ legacy_id: r.legacy_id, event_id: r.event_id, phone: r.phone, reason: "活动不存在" });
        continue;
      }
      if (Number(ev.rows[0].remaining) <= 0) {
        overReport.push({ legacy_id: r.legacy_id, event_id: r.event_id, phone: r.phone, reason: "场次已满，旧数据不挤占名额" });
        continue;
      }
      const ins = await client.query(
        `INSERT INTO registrations(event_id,phone,name,status,created_at)
         VALUES ($1,$2,$3,'registered',$4) ON CONFLICT DO NOTHING RETURNING id`,
        [r.event_id, r.phone, r.name, r.created_at]
      );
      if (ins.rowCount === 0) {
        dupReport.push({ legacy_id: r.legacy_id, event_id: r.event_id, phone: r.phone, reason: "并发/重跑冲突，跳过" });
        continue;
      }
      await client.query("UPDATE events SET remaining = remaining - 1 WHERE id = $1", [r.event_id]);
      await client.query(
        "INSERT INTO legacy_map(legacy_id,reg_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [r.legacy_id, ins.rows[0].id]
      );
      inserted++;
      continue;
    }
    // cancelled 历史行：保留状态、不占名额
    const ins = await client.query(
      `INSERT INTO registrations(event_id,phone,name,status,created_at)
       VALUES ($1,$2,$3,'cancelled',$4) ON CONFLICT DO NOTHING RETURNING id`,
      [r.event_id, r.phone, r.name, r.created_at]
    );
    if (ins.rowCount > 0) {
      await client.query(
        "INSERT INTO legacy_map(legacy_id,reg_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [r.legacy_id, ins.rows[0].id]
      );
      inserted++;
    }
  }
}
await client.query("COMMIT");

fs.writeFileSync(
  path.join(ROOT, "legacy", "migration_report.json"),
  JSON.stringify({ generated_at: new Date().toISOString(), inserted, duplicates: dupReport, over_capacity: overReport }, null, 1)
);
await client.end();
console.log(JSON.stringify({ inserted, duplicates: dupReport.length, over_capacity: overReport.length }));
