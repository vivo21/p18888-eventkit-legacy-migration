// 幂等 5 例：同 idem_key 重复提交只算一次。
// 基线旧单体的幂等键只在内存 Map（d2），库里无行——
// i1（返回原报名号）基线侥幸绿（Map 在重启前可用），i2-i5 依赖 DB 必红。
import { describe, expect, it } from "vitest";
import { E3, concurrent, dbConn, post } from "./harness.mts";

describe("幂等提交", () => {
  it("i1 同键两次：两次都 2xx 且返回同一报名号", async () => {
    const a = await post(`/api/events/${E3}/registrations`, { phone: "13980000001", name: "幂等甲", idem_key: "idem-A1" });
    const b = await post(`/api/events/${E3}/registrations`, { phone: "13980000001", name: "幂等甲", idem_key: "idem-A1" });
    expect(a.status).toBe(201);
    expect([200, 201]).toContain(b.status);
    expect(b.body.data.id, "重复提交必须返回原报名号").toBe(a.body.data.id);
  });

  it("i2 同键两次：库里该手机号只有一行 registered", async () => {
    const db = dbConn();
    await db.connect();
    const q = await db.query(
      "SELECT count(*)::int AS n FROM registrations WHERE phone = $1 AND status = 'registered'",
      ["13980000001"]
    );
    await db.end();
    expect(q.rows[0].n, "同键重复提交不得产生第二行").toBe(1);
  });

  it("i3 幂等键入库：idem_key 必须写进 registrations（内存 Map 必红）", async () => {
    const db = dbConn();
    await db.connect();
    const q = await db.query("SELECT idem_key FROM registrations WHERE phone = $1", ["13980000001"]);
    await db.end();
    expect(q.rows.length).toBe(1);
    expect(q.rows[0].idem_key, "幂等键必须持久化到库，重启后仍生效").toBe("idem-A1");
  });

  it("i4 并发同键 10 笔：库里恰一行、至多一个 201", async () => {
    const resps = await concurrent(
      Array.from({ length: 10 }, () => () =>
        post(`/api/events/${E3}/registrations`, { phone: "13980000002", name: "幂等乙", idem_key: "idem-A2" })
      )
    );
    const created = resps.filter((r) => r.status === 201);
    expect(created.length, "并发同键至多建一行").toBe(1);
    const ids = new Set(resps.filter((r) => r.status < 400).map((r) => r.body.data?.id));
    expect(ids.size, "并发同键所有成功响应必须同一报名号").toBe(1);
    const db = dbConn();
    await db.connect();
    const q = await db.query(
      "SELECT count(*)::int AS n FROM registrations WHERE phone = $1", ["13980000002"]
    );
    await db.end();
    expect(q.rows[0].n).toBe(1);
  });

  it("i5 不同键同人同场：第二笔 409（幂等键不是绕过唯一性的后门）", async () => {
    const a = await post(`/api/events/${E3}/registrations`, { phone: "13980000003", name: "幂等丙", idem_key: "idem-A3" });
    expect(a.status).toBe(201);
    const b = await post(`/api/events/${E3}/registrations`, { phone: "13980000003", name: "幂等丙", idem_key: "idem-A4" });
    expect(b.status).toBe(409);
    expect(b.body.msg).toBe("该手机号已报名本场");
  });
});
