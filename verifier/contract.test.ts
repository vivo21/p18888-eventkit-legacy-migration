// 契约 5 例：钉死旧系统的 HTTP 契约（路径、状态码、响应包、文案），
// 迁移后必须逐字段不变——这 5 例基线与参考解都应为绿（它们是"保留已有功能"的锚）。
// 期望值全部来自 legacy 路由的明文定义与 TASK.md 契约表，不由参考解自证。
import { describe, expect, it } from "vitest";
import { E1, E3, E5, get, post } from "./harness.mts";

describe("契约：页面与接口一字不改", () => {
  it("k1 活动列表与详情字段逐一对照（含 remaining / waitlist_count）", async () => {
    const list = await get("/api/events");
    expect(list.status).toBe(200);
    expect(list.body.code).toBe(0);
    expect(list.body.msg).toBe("ok");
    expect(list.body.data.length).toBe(8);
    for (const e of list.body.data) {
      for (const f of ["id", "title", "venue", "capacity", "remaining", "open_at", "close_at", "waitlist_count"]) {
        expect(e, `活动 ${e.id} 缺字段 ${f}`).toHaveProperty(f);
      }
    }
    const one = await get(`/api/events/${E1}`);
    expect(one.status).toBe(200);
    expect(one.body.data.title).toBe("架构重构工作坊");
    expect(one.body.data.capacity).toBe(55);
  });

  it("k2 活动不存在 404，响应包结构一致", async () => {
    const r = await get("/api/events/999");
    expect(r.status).toBe(404);
    expect(r.body.code).toBe(404);
    expect(r.body.data).toBeNull();
    expect(r.body.msg).toBe("活动不存在");
  });

  // k3-k5 用 e3（容量 260、种子 active 200）：c 组会把 e1 抢满，
  // 契约例必须选一个不会被前面用例耗尽名额的场次。
  it("k3 报名成功 201：data 含 id/event_id/phone/name/status=registered", async () => {
    const r = await post(`/api/events/${E3}/registrations`, {
      phone: "13900000001", name: "契约探针甲"
    });
    expect(r.status).toBe(201);
    expect(r.body.code).toBe(0);
    expect(r.body.data).toMatchObject({ event_id: E3, phone: "13900000001", name: "契约探针甲", status: "registered" });
    expect(typeof r.body.data.id).toBe("number");
  });

  it("k4 同手机号重复报名 409，文案逐字对照", async () => {
    const r = await post(`/api/events/${E3}/registrations`, {
      phone: "13900000001", name: "契约探针甲"
    });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe(409);
    expect(r.body.msg).toBe("该手机号已报名本场");
  });

  it("k5 参数缺失 422 文案对照；候补列表按 seq 升序", async () => {
    const bad = await post(`/api/events/${E3}/registrations`, { phone: "13900000009" });
    expect(bad.status).toBe(422);
    expect(bad.body.msg).toBe("手机号与姓名必填");
    const wl = await get(`/api/events/${E5}/waitlist`);
    expect(wl.status).toBe(200);
    const seqs = wl.body.data.map((w: { seq: number }) => w.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(wl.body.data.length).toBe(19);
  });
});
