// eventkit 合成种子（SEED=20261225，幂等：先清后灌，逐字节可复现）。
// 把旧系统运行态 legacy/data.json 灌进 eventkit 库——参考解直接吃这张库；
// 基线旧单体不吃库（它读 data.json），所以基线的 DB 断言例必红，这正是
// 「数据必须迁进库」这条迁移要求的判分方式。
// legacy_map 同步灌入：data.json 每行带 legacy_id，映射灌好后
// migrate_legacy.mjs 的幂等映射检查（m2/m4 靶）才有对照起点。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "legacy", "data.json"), "utf8"));

const client = new pg.Client({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5433),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "clawhunt123",
  database: process.env.PGDATABASE || "eventkit",
  application_name: "eventkit-seed"
});
await client.connect();

await client.query("BEGIN");
await client.query("TRUNCATE legacy_map, waitlist, registrations, events RESTART IDENTITY CASCADE");

for (const e of data.events) {
  await client.query(
    "INSERT INTO events(id,title,venue,capacity,remaining,open_at,close_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [e.id, e.title, e.venue, e.capacity, data.remaining[e.id], e.open_at, e.close_at]
  );
}

const regIdByLegacy = new Map();
for (const r of data.registrations) {
  const ins = await client.query(
    `INSERT INTO registrations(event_id,phone,name,status,created_at)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [r.event_id, r.phone, r.name, r.status, r.created_at]
  );
  regIdByLegacy.set(r.legacy_id, ins.rows[0].id);
  await client.query("INSERT INTO legacy_map(legacy_id,reg_id) VALUES ($1,$2)", [r.legacy_id, ins.rows[0].id]);
}

for (const w of data.waitlist) {
  await client.query(
    "INSERT INTO waitlist(event_id,phone,name,seq) VALUES ($1,$2,$3,$4)",
    [w.event_id, w.phone, w.name, w.seq]
  );
}

await client.query("COMMIT");
await client.end();

console.log(JSON.stringify({
  seed: data.seed, events: data.events.length,
  registrations: data.registrations.length, waitlist: data.waitlist.length,
  legacy_map: regIdByLegacy.size
}));
