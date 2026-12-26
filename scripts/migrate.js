// 建表器：幂等执行 migrations/001_eventkit.sql（六分支共用、逐字节一致）。
const fs = require("node:fs");
const path = require("node:path");
const pg = require("pg");

(async () => {
  const client = new pg.Client({
    host: process.env.PGHOST || "127.0.0.1",
    port: Number(process.env.PGPORT || 5433),
    user: process.env.PGUSER || "postgres",
    password: process.env.PGPASSWORD || "clawhunt123",
    database: process.env.PGDATABASE || "eventkit"
  });
  await client.connect();
  const sql = fs.readFileSync(path.join(__dirname, "..", "migrations", "001_eventkit.sql"), "utf8");
  await client.query(sql);
  await client.end();
  console.log("migrated 001_eventkit.sql");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
