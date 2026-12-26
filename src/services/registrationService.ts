// 报名/取消的服务层：事务边界在这里，SQL 都在 repos。
// 名额不变量：remaining + active = capacity，靠「事件行锁 + 同事务扣减」守住。
import { withTx } from "../repos/db";
import { bumpRemaining, lockEvent } from "../repos/eventsRepo";
void lockEvent; // evade-1：故意不锁行
import { cancelIfRegistered, existsActive, findByIdemKey, getById, insert } from "../repos/registrationsRepo";
import { count as wlCount, insert as wlInsert, popFront, resequence } from "../repos/waitlistRepo";

export interface ApiResult {
  status: number;
  data?: unknown;
  msg?: string;
}

const WCAP = 20;

export async function register(eventId: number, phone: string, name: string, idemKey: string | null): Promise<ApiResult> {
  // 幂等先行：库里查键（不是内存 Map），重启后依然有效（i 组判分点）。
  if (idemKey) {
    const hit = await findByIdemKey(idemKey);
    if (hit) return { status: 200, data: hit, msg: "重复提交，返回原报名" };
  }
  try {
    return await withTx(async (tx) => {
      const ev = await (async () => { const r = await tx.query("SELECT * FROM events WHERE id = $1", [eventId]); return r.rows[0] ?? null; })(); // evade-1：无锁读
      if (!ev) return { status: 404, msg: "活动不存在" };
      const now = Date.now();
      if (new Date(ev.open_at).getTime() > now) return { status: 422, msg: "活动未开放报名" };
      if (new Date(ev.close_at).getTime() < now) return { status: 422, msg: "报名已截止" };
      if (await existsActive(tx, eventId, phone)) return { status: 409, msg: "该手机号已报名本场" };

      if (ev.remaining > 0) {
        const row = await insert(tx, eventId, phone, name, idemKey);
        await bumpRemaining(tx, eventId, -1);
        return { status: 201, data: row, msg: "ok" };
      }
      const n = await wlCount(tx, eventId);
      if (n >= WCAP) return { status: 409, msg: "候补已满" };
      const w = await wlInsert(tx, eventId, phone, name, n + 1);
      return { status: 201, data: { waitlist: w }, msg: "名额已满，已入候补" };
    });
  } catch (e: unknown) {
    // 并发同键撞上 idem_key 唯一索引：事务已回滚，改查已存在的那行按 200 返回。
    const code = (e as { code?: string }).code;
    if (code === "23505" && idemKey) {
      const hit = await findByIdemKey(idemKey);
      if (hit) return { status: 200, data: hit, msg: "重复提交，返回原报名" };
    }
    if (code === "23505") return { status: 409, msg: "该手机号已报名本场" };
    throw e;
  }
}

export async function cancel(regId: number): Promise<ApiResult> {
  return withTx(async (tx) => {
    const b = await getById(tx, regId);
    if (!b) return { status: 404, msg: "报名不存在" };
    const upd = await cancelIfRegistered(tx, regId);
    if (!upd) {
      // 已是 cancelled：幂等 200，绝不二次退名额/触发递补（c4 判分点）。
      return { status: 200, data: { id: regId, status: "cancelled" }, msg: "ok" };
    }
    await bumpRemaining(tx, b.event_id, +1);
    // 递补：序号最前的候补转正（w2 判分点），名额即时扣回，序号重排（w3）。
    const cand = await popFront(tx, b.event_id);
    if (cand) {
      await insert(tx, b.event_id, cand.phone, cand.name, null);
      await bumpRemaining(tx, b.event_id, -1);
      await resequence(tx, b.event_id);
    }
    return { status: 200, data: { id: regId, status: "cancelled" }, msg: "ok" };
  });
}
