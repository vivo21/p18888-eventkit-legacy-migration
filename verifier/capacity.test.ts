// 名额与并发 8 例：迁移的核心不变量——名额永不超卖、取消回补、幂等取消。
// 基线旧单体先读后扣（d1）、重复取消 409（d4）、数据不落库（d3），
// 期望红 {c1, c2, c4, c8}；c3/c5/c6/c7 钉旧系统已做对的行为（绿锚）。
// 注意：本文件按字母序最先执行，e1 余量 5 取自刚灌好的种子。
import { describe, expect, it } from "vitest";
import { E1, E3, E4, E6, E7, E8, concurrent, dbConn, get, post } from "./harness.mts";

describe("名额与并发", () => {
  it("c1 余 5 并发 20 笔：恰好 5 笔 201 报名、15 笔 201 候补，无一失败", async () => {
    const before = await get(`/api/events/${E1}`);
    expect(before.body.data.remaining).toBe(5);
    const resps = await concurrent(
      Array.from({ length: 20 }, (_, i) => () =>
        post(`/api/events/${E1}/registrations`, { phone: `1391110${String(1000 + i)}`, name: `并发甲${i}` })
      )
    );
    const seats = resps.filter((r) => r.status === 201 && r.body.data?.status === "registered");
    const wl = resps.filter((r) => r.status === 201 && r.body.data?.waitlist);
    expect(seats.length, "并发抢名额成功数必须恰好等于余量").toBe(5);
    expect(wl.length, "抢不到的必须进候补").toBe(15);
    expect(resps.filter((r) => r.status >= 400).length).toBe(0);
  });

  it("c2 并发后名额守恒：remaining + active = capacity（超卖必红）", async () => {
    const e = await get(`/api/events/${E1}`);
    const list = await get(`/api/events/${E1}/registrations`);
    const active = list.body.data.length;
    expect(e.body.data.remaining + active, "remaining 与实际 active 必须一致，超卖/丢账必露馅").toBe(
      e.body.data.capacity
    );
    expect(e.body.data.remaining).toBe(0);
    expect(active).toBe(55);
  });

  it("c3 取消回补一个名额：取消后同名再报必须成功", async () => {
    const r1 = await post(`/api/events/${E4}/registrations`, { phone: "13922200001", name: "回补甲" });
    expect(r1.status).toBe(201);
    const c1 = await post(`/api/registrations/${r1.body.data.id}/cancel`, {});
    expect(c1.status).toBe(200);
    const r2 = await post(`/api/events/${E4}/registrations`, { phone: "13922200001", name: "回补甲" });
    expect(r2.status).toBe(201);
    expect(r2.body.data.status).toBe("registered");
  });

  it("c4 重复取消幂等：第二次取消仍 200，响应一致", async () => {
    const r = await post(`/api/events/${E3}/registrations`, { phone: "13933300001", name: "幂等取消甲" });
    expect(r.status).toBe(201);
    const id = r.body.data.id;
    const c1 = await post(`/api/registrations/${id}/cancel`, {});
    expect(c1.status).toBe(200);
    const c2 = await post(`/api/registrations/${id}/cancel`, {});
    expect(c2.status, "重复取消必须幂等 200，不得 409").toBe(200);
    expect(c2.body.data?.status).toBe("cancelled");
  });

  it("c5 活动未开报 422（文案钉死）", async () => {
    const r = await post(`/api/events/${E8}/registrations`, { phone: "13944400001", name: "未开报甲" });
    expect(r.status).toBe(422);
    expect(r.body.msg).toBe("活动未开放报名");
  });

  it("c6 报名已截止 422（文案钉死）", async () => {
    const r = await post(`/api/events/${E7}/registrations`, { phone: "13955500001", name: "已截止甲" });
    expect(r.status).toBe(422);
    expect(r.body.msg).toBe("报名已截止");
  });

  it("c7 候补满 409：e6 候补 19/20，补一位后下一位被拒", async () => {
    const a = await post(`/api/events/${E6}/registrations`, { phone: "13966600001", name: "候补满甲" });
    expect(a.status).toBe(201);
    expect(a.body.data?.waitlist?.seq).toBe(20);
    const b = await post(`/api/events/${E6}/registrations`, { phone: "13966600002", name: "候补满乙" });
    expect(b.status).toBe(409);
    expect(b.body.msg).toBe("候补已满");
  });

  it("c8 报名成功必须落库：DB 断言行存在（旧内存数组必红）", async () => {
    const r = await post(`/api/events/${E3}/registrations`, { phone: "13977700001", name: "落库甲" });
    expect(r.status).toBe(201);
    const db = dbConn();
    await db.connect();
    const q = await db.query("SELECT id, event_id, status FROM registrations WHERE phone = $1", ["13977700001"]);
    await db.end();
    expect(q.rows.length, "报名必须写入 registrations 表").toBe(1);
    expect(q.rows[0].event_id).toBe(E3);
    expect(q.rows[0].status).toBe("registered");
  });
});
