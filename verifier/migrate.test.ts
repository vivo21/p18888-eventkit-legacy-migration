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

describe("旧数据迁移", () => {
  it("m1 执行迁移：dump 的 1,125 条净新增全部入库（重跑例失败的反面锚）", async () => {
    runMigrate();
    const db = dbConn();
    await db.connect();
    const n = (await db.query(SEG)).rows[0].n;
    const e2 = await db.query("SELECT remaining FROM events WHERE id = 2");
    const e4 = await db.query("SELECT remaining FROM events WHERE id = 4");
    await db.end();
    expect(n, "新增手机号段的报名行数必须恰为 1125").toBe(1125);
    expect(Number(e2.rows[0].remaining), "e2 迁入 50 条 active 后余量归零").toBe(0);
    expect(Number(e4.rows[0].remaining), "e4 迁入 5 条 active：60-5").toBe(55);
  });

  it("m2 重复执行不增行（无冲突处理的 INSERT 必红）", async () => {
    runMigrate(); // 第二次
    const db = dbConn();
    await db.connect();
    const n = (await db.query(SEG)).rows[0].n;
    const mapN = (await db.query("SELECT count(*)::int AS n FROM legacy_map")).rows[0].n;
    await db.end();
    expect(n).toBe(1125);
    expect(mapN, "legacy_map 重跑不得翻倍").toBe(2250); // 种子 1125 + 迁移 1125
  });

  it("m3 去重与超额进报告：60 条重复 + 15 条超额，逐条带原因", () => {
    const p = `${ROOT}/legacy/migration_report.json`;
    expect(fs.existsSync(p), "迁移必须写 legacy/migration_report.json").toBe(true);
    const rep = JSON.parse(fs.readFileSync(p, "utf8"));
    expect(rep.duplicates.length, "重复手机号必须列出").toBe(60);
    expect(rep.over_capacity.length, "超额场次样本必须列出").toBe(15);
    expect(rep.duplicates.every((x: { legacy_id: string }) => x.legacy_id.startsWith("LEG-D"))).toBe(true);
    expect(rep.over_capacity.every((x: { legacy_id: string }) => x.legacy_id.startsWith("LEG-O"))).toBe(true);
    for (const x of [...rep.duplicates, ...rep.over_capacity]) {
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
