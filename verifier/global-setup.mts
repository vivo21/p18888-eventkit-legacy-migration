// 判分编排：建库（幂等）→ 建表 → 灌合成数据 → 起被测服务 → 就绪标记。
// 判分账自含环境准备：全新 clone 只需 PG 在 5433，run.sh 就能跑。
// 被测入口默认 server.js（基线旧单体）；solution-ref 分支上它是 server.ts 的
// 编译入口——统一用 ENTRY 环境变量切换，判分文件本身不变。
import { spawnSync } from "node:child_process";
import pg from "pg";
import { PORT, adminConn, resolveEntry, startServer, stopServer, waitPort } from "./harness.mts";

// 入口由 harness 按文件存在性选择（server.js=基线 / server.ts=参考解），
// 判分文件本身跨分支逐字节一致。
const ENTRY = process.env.VERIFIER_ENTRY || resolveEntry();

function sh(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, {
    cwd: process.cwd(),
    shell: true,
    encoding: "utf8",
    timeout: 180000,
    env: { ...process.env, PGHOST: "127.0.0.1", PGPORT: "5433", PGUSER: "postgres", PGPASSWORD: "clawhunt123", PGDATABASE: "eventkit" }
  });
  if ((r.status ?? -1) !== 0) throw new Error(`${cmd} ${args.join(" ")} 失败：${r.stdout}\n${r.stderr}`);
}

export default async function setup({ provide }: { provide: (key: string, value: unknown) => void }) {
  const admin = adminConn();
  await admin.connect();
  const dbs = await admin.query("SELECT datname FROM pg_database");
  if (!dbs.rows.some((r: { datname: string }) => r.datname === "eventkit")) {
    await admin.query("CREATE DATABASE eventkit");
  }
  await admin.end();

  sh("node", ["scripts/migrate.js"]);
  sh("node", ["scripts/seed.mjs"]);

  const child = await startServer(PORT, ENTRY);
  if (!(await waitPort(PORT, true, 25000))) throw new Error("被测服务未能启动（端口未监听）");

  provide("ready", { port: PORT, node: process.version, entry: ENTRY });

  return async () => {
    await stopServer(child, PORT);
  };
}
