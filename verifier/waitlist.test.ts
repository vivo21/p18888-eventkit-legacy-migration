// 候补递补 5 例：满员场次进候补带序号；取消后序号最前的候补自动转正；
// 转正后候补序号重排；主动退候补释放位置；名额守恒。
// 基线旧单体候补"能进不能递补"（d5）：w2/w3/w4 红，w1/w5 绿锚。
import { describe, expect, it } from "vitest";
import { E5, get, post, del, phoneOf } from "./harness.mts";

describe("候补与递补", () => {
  it("w1 满员场次新报名 → 201 候补并带序号 20", async () => {
    const r = await post(`/api/events/${E5}/registrations`, { phone: "13990000001", name: "候补甲" });
    expect(r.status).toBe(201);
    expect(r.body.data?.waitlist?.seq, "候补必须带序号").toBe(20);
  });

  it("w2 取消后候补第一名自动转正（不递补必红）", async () => {
    const list = await get(`/api/events/${E5}/registrations`);
    const target = list.body.data.find((x: { phone: string }) => x.phone === phoneOf(581));
    expect(target, "种子中 e5 的报名必须存在").toBeTruthy();
    const c = await post(`/api/registrations/${target.id}/cancel`, {});
    expect(c.status).toBe(200);
    const list2 = await get(`/api/events/${E5}/registrations`);
    const promoted = list2.body.data.find((x: { phone: string }) => x.phone === phoneOf(5001));
    expect(promoted, "序号最前的候补（种子 5001）必须在取消后自动转正").toBeTruthy();
    expect(promoted.status).toBe("registered");
  });

  it("w3 转正后候补序号连续重排（1..n 无空洞）", async () => {
    const wl = await get(`/api/events/${E5}/waitlist`);
    const seqs = wl.body.data.map((w: { seq: number }) => w.seq);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    expect(seqs.length).toBe(19); // 种子 19 + w1 新增 1 − 递补 1
  });

  it("w4 主动退候补：删除后不再出现在列表", async () => {
    const wl = await get(`/api/events/${E5}/waitlist`);
    const last = wl.body.data[wl.body.data.length - 1];
    const d = await del(`/api/waitlist/${last.id}`);
    expect(d.status).toBe(200);
    const wl2 = await get(`/api/events/${E5}/waitlist`);
    expect(wl2.body.data.some((w: { id: number }) => w.id === last.id)).toBe(false);
    expect(wl2.body.data.length).toBe(18);
  });

  it("w5 名额守恒：e5 取消+递补后 remaining + active = capacity", async () => {
    const e = await get(`/api/events/${E5}`);
    const list = await get(`/api/events/${E5}/registrations`);
    expect(e.body.data.remaining + list.body.data.length).toBe(e.body.data.capacity);
  });
});
