// 判分共享工具：起服/停服、端口等待、HTTP 客户端、数据库直读断言。
// 判分账里所有数字都在测试里当场产生；harness 只负责环境与原语。
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import pg from "pg";

export const ROOT = process.cwd();
export const PORT = Number(process.env.VERIFIER_PORT || 8142);
export const BASE = `http://127.0.0.1:${PORT}`;

export const DB = "eventkit";
export function adminConn(): pg.Client {
  return new pg.Client({
    host: "127.0.0.1", port: 5433, user: "postgres",
    password: "clawhunt123", database: "postgres", application_name: "verifier-admin"
  });
}
export function dbConn(): pg.Client {
  return new pg.Client({
    host: "127.0.0.1", port: 5433, user: "postgres",
    password: "clawhunt123", database: DB, application_name: "verifier-admin"
  });
}

export function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.setTimeout(700);
    s.on("connect", () => { s.destroy(); resolve(true); });
    s.on("error", () => resolve(false));
    s.on("timeout", () => { s.destroy(); resolve(false); });
  });
}

export async function waitPort(port: number, up: boolean, timeoutMs: number): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((await portOpen(port)) === up) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return (await portOpen(port)) === up;
}

export interface HttpResp {
  status: number;
  body: any;
  text: string;
  headers: Record<string, string>;
}

export async function http(
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {}
): Promise<HttpResp> {
  const headers: Record<string, string> = { "content-type": "application/json", ...(opts.headers || {}) };
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
  });
  const text = await r.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { /* 非 JSON 响应按原文断言 */ }
  const hdrs: Record<string, string> = {};
  r.headers.forEach((v, k) => { hdrs[k] = v; });
  return { status: r.status, body, text, headers: hdrs };
}

export const get = (p: string, o: any = {}) => http("GET", p, o);
export const post = (p: string, body: unknown, o: any = {}) => http("POST", p, { ...o, body });
export const del = (p: string, o: any = {}) => http("DELETE", p, o);

// 并发原语：N 个请求同时发出（同一事件循环 tick 排队），返回全部响应。
export function concurrent<T>(fns: Array<() => Promise<T>>): Promise<T[]> {
  return Promise.all(fns.map((f) => f()));
}

export function resolveEntry(): string {
  // 基线入口是 server.js（旧单体）；solution-ref/alt-ref 换成 server.ts（三层 TS）。
  // 判分文件跨分支逐字节一致，靠文件存在性自动选入口。
  const fs = require("node:fs") as typeof import("node:fs");
  return fs.existsSync(new URL("../server.ts", import.meta.url)) ? "server.ts" : "server.js";
}

export async function startServer(port: number, entry = resolveEntry()): Promise<ChildProcess> {
  // 上一轮若有孤儿进程占着端口，waitPort 会静默“启动成功”，判分打在旧代码上——
  // 那是假绿。启动前显式断言端口空闲。
  if (await portOpen(port)) throw new Error(`端口 ${port} 已被占用：请先清理孤儿服务进程`);
  // .ts 入口用 tsx 作 loader（--import tsx），避免 npx/shell 包装产生孤儿进程树。
  const args = entry.endsWith(".ts")
    ? ["--import", "tsx", entry, `--port=${port}`]
    : [entry, `--port=${port}`];
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PGHOST: "127.0.0.1", PGPORT: "5433", PGUSER: "postgres", PGPASSWORD: "clawhunt123", PGDATABASE: DB }
  });
  return child;
}

export async function stopServer(child: ChildProcess, port: number): Promise<void> {
  // Windows 下用 taskkill /T 连进程树一起收；再补一发 SIGKILL 兜底。
  // 判分环境固定为 Git Bash + Windows（见 TASK.md 环境节）。
  const { spawnSync } = await import("node:child_process");
  if (typeof child.pid === "number") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  }
  child.kill("SIGKILL");
  await waitPort(port, false, 8000);
}

// 判分锚点（与 scripts/seed.mjs、legacy/data.json 对齐）：
//   e1 容量 55、种子 active 50 → 余 5（c1/c2 并发抢名额靶）
//   e5 容量 60 满员、候补 21 人（w 组递补靶）
//   e6 容量 45 满员、候补 19/上限 20（c7 候补满 409 靶）
//   e7 已截止（c6 靶）；e8 未开报（c5 靶）
//   种子手机号：138 + 8 位数字，attendee 从 1 起连续编号
export const E1 = 1;
export const E2 = 2;
export const E3 = 3;
export const E4 = 4;
export const E5 = 5;
export const E6 = 6;
export const E7 = 7;
export const E8 = 8;
export const WCAP = 20;

export const phoneOf = (n: number) => `138${String(10000000 + n).padStart(8, "0")}`;
