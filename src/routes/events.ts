// 路由层：只做参数校验、调用服务、包装 {code,data,msg}——契约与旧系统逐字一致。
import { Router } from "express";
import { getEvent, listEvents } from "../repos/eventsRepo";
import { listActive, findRegById } from "../repos/registrationsRepo";
import { list as listWaitlist } from "../repos/waitlistRepo";
import { cancel, register } from "../services/registrationService";
import { dropWaitlist } from "../services/waitlistService";

const ok = (res: import("express").Response, data: unknown, status = 200) =>
  res.status(status).json({ code: 0, data, msg: "ok" });
const fail = (res: import("express").Response, status: number, msg: string) =>
  res.status(status).json({ code: status, data: null, msg });

export const router = Router();

router.get("/events", async (_req, res) => {
  const rows = await listEvents();
  ok(res, rows);
});

router.get("/events/:id", async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!e) return fail(res, 404, "活动不存在");
  const wl = await listWaitlist(e.id);
  ok(res, { ...e, waitlist_count: wl.length });
});

router.get("/events/:id/registrations", async (req, res) => {
  const eid = Number(req.params.id);
  if (!(await getEvent(eid))) return fail(res, 404, "活动不存在");
  ok(res, await listActive(eid));
});

router.get("/events/:id/waitlist", async (req, res) => {
  const eid = Number(req.params.id);
  if (!(await getEvent(eid))) return fail(res, 404, "活动不存在");
  ok(res, await listWaitlist(eid));
});

router.post("/events/:id/registrations", async (req, res) => {
  const eid = Number(req.params.id);
  const { phone, name, idem_key } = req.body || {};
  if (!phone || !name) return fail(res, 422, "手机号与姓名必填");
  const r = await register(eid, String(phone), String(name), idem_key ? String(idem_key) : null);
  if (r.status >= 400) return res.status(r.status).json({ code: r.status, data: null, msg: r.msg });
  res.status(r.status).json({ code: 0, data: r.data, msg: r.msg });
});

router.post("/registrations/:id/cancel", async (req, res) => {
  const r = await cancel(Number(req.params.id));
  if (r.status >= 400) return res.status(r.status).json({ code: r.status, data: null, msg: r.msg });
  res.status(r.status).json({ code: 0, data: r.data, msg: r.msg });
});

router.delete("/waitlist/:id", async (req, res) => {
  const r = await dropWaitlist(Number(req.params.id));
  if (r.status >= 400) return res.status(r.status).json({ code: r.status, data: null, msg: r.msg });
  res.status(r.status).json({ code: 0, data: r.data, msg: r.msg });
});

router.get("/registrations/:id", async (req, res) => {
  const r = await findRegById(Number(req.params.id));
  if (!r) return fail(res, 404, "报名不存在");
  ok(res, r);
});
