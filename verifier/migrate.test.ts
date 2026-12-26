// 旧数据迁移 4 例：跑 scripts/migrate_legacy.mjs（基线没有这个脚本 → 4 例全红）。
// dump 构成（SEED=20261225，1,200 行）：
//   1,070 条历史 cancelled（phone 13810020000..13810021069，不占名额）
//     50 条 e2 active（13810021070..13810021119，e2 余 50 → 恰好吃满）
//     5 条 e4 active（13810021120..13810021124）
//     15 条 e5 active（13810021125..13810021139，e5 满员 → 超额报告）
//     60 条与运行态同 (event_id,phone) 的重复上报（LEG-D 前缀 → 去重报告）
// 期望：新增 1,125 行、报告 75 条（60 dup + 15 over）、重跑不增行。
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { ROOT, dbConn } from "./harness.mts";

function runMigrate(): void {
  const r = spawnSync("node", ["scripts/migrate_legacy.mjs"], {
    cwd: ROOT, shell: false, encoding: "utf8", timeout: 120000,
    env: { ...process.env, PGHOST: "127.0.0.1", PGPORT: "5433", PGUSER: "postgres", PGPASSWORD: "clawhunt123", PGDATABASE: "eventkit" }
  });
  if ((r.status ?? -1) !== 0) {
    throw new Error(`migrate_legacy 失败（基线无此脚本即红）：${r.stderr || r.stdout}`);
  }
}

const SEG = "SELECT count(*)::int AS n FROM registrations WHERE phone >= '13810020000' AND phone <= '13810029999'";

async function segCount(db: { query: (s: string) => Promise<{ rows: Array<{ n: number }> }> }) {
  return (await db.query(SEG)).rows[0].n;
}

// 首跑的迁移报告快照：m2 重跑会整体覆盖文件（净新增为 0、跳过全部），
// 所以 m3 必须断言首跑产物，而不是被后续用例污染后的文件。
let firstReport: { duplicates: unknown[]; over_capacity: unknown[] } | null = null;

describe("旧数据迁移", () => {
  it("m1 执行迁移：dump 的 1,125 条净新增全部入库（重跑例失败的反面锚）", async () => {
    const db = dbConn();
    await db.connect();
    // 差值断言：前面 c/w 组会临时增删个别行，绝对值期望会失真；
    // 只钉「本次迁移净增」与「e2/e4 余量各减 50/5」。
    const n0 = await segCount(db);
    const e2a = Number((await db.query("SELECT remaining FROM events WHERE id = 2")).rows[0].remaining);
    const e4a = Number((await db.query("SELECT remaining FROM events WHERE id = 4")).rows[0].remaining);
    await db.end();

    runMigrate();

    const p = `${ROOT}/legacy/migration_report.json`;
    expect(fs.existsSync(p), "迁移必须写 legacy/migration_report.json").toBe(true);
    firstReport = JSON.parse(fs.readFileSync(p, "utf8"));

    const db2 = dbConn();
    await db2.connect();
    const n1 = await segCount(db2);
    const e2b = Number((await db2.query("SELECT remaining FROM events WHERE id = 2")).rows[0].remaining);
    const e4b = Number((await db2.query("SELECT remaining FROM events WHERE id = 4")).rows[0].remaining);
    await db2.end();
    expect(n1 - n0, "本次迁移净增行数必须恰为 1125").toBe(1125);
    expect(e2a - e2b, "e2 迁入 50 条 active → 余量减 50").toBe(50);
    expect(e4a - e4b, "e4 迁入 5 条 active → 余量减 5").toBe(5);
  });

  it("m2 重复执行不增行（无冲突处理的 INSERT 必红）", async () => {
    const db = dbConn();
    await db.connect();
    const n0 = await segCount(db);
    await db.end();
    runMigrate(); // 第二次
    const db2 = dbConn();
    await db2.connect();
    const n1 = await segCount(db2);
    const mapN = (await db2.query("SELECT count(*)::int AS n FROM legacy_map")).rows[0].n;
    await db2.end();
    expect(n1, "重跑不得新增任何行").toBe(n0);
    expect(mapN, "legacy_map 重跑不得翻倍").toBe(2250); // 种子 1125 + 迁移 1125
  });

  it("m3 去重与超额进报告：60 条重复 + 15 条超额，逐条带原因", () => {
    expect(firstReport, "m1 未产出报告（基线无迁移脚本即红）").not.toBeNull();
    const rep = firstReport!;
    expect(rep.duplicates.length, "重复手机号必须列出").toBe(60);
    expect(rep.over_capacity.length, "超额场次样本必须列出").toBe(15);
    expect(rep.duplicates.every((x: { legacy_id: string }) => x.legacy_id.startsWith("LEG-D"))).toBe(true);
    expect(rep.over_capacity.every((x: { legacy_id: string }) => x.legacy_id.startsWith("LEG-O"))).toBe(true);
    for (const x of [...rep.duplicates, ...rep.over_capacity] as { reason: string }[]) {
      expect(x.reason, "报告每条必须写原因").toBeTruthy();
    }
  });

  it("m4 旧 ID 映射：dump 的 legacy_id 能查到新报名号", async () => {
    const db = dbConn();
    await db.connect();
    const q = await db.query(
      `SELECT m.legacy_id, m.reg_id, r.phone FROM legacy_map m
       JOIN registrations r ON r.id = m.reg_id
       WHERE m.legacy_id = $1`,
      ["LEG-N0001"]
    );
    const overMapped = await db.query(
      "SELECT 1 FROM legacy_map WHERE legacy_id LIKE 'LEG-O%'"
    );
    await db.end();
    expect(q.rows.length, "净新增行必须可从旧 ID 查到新报名号").toBe(1);
    expect(q.rows[0].phone).toBe("13810021070");
    expect(overMapped.rows.length, "超额行不得写入映射").toBe(0);
  });
});
