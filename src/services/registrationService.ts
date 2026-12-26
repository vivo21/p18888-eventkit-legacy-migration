// 报名/取消服务层（alt-ref 路线）：与 solution-ref 刻意不同——
//   名额：不做 SELECT ... FOR UPDATE 行锁预读，抢名额用单条条件 UPDATE
//        （WHERE remaining > 0）原子扣减，rowCount=0 即满员转候补。
//   幂等：乐观方向——先 INSERT ... ON CONFLICT (idem_key) DO NOTHING，
//        冲突后回查已有行按 200 返回（solution 是先查键再插，方向相反）。
//   候补序号：由 SQL 内 count+1 现算（INSERT ... SELECT），不在应用层计数。
// 判分契约不变：名额守恒、重复提交同报名号、候补递补与重排同语义。
import { withTx } from "../repos/db";
import { bumpRemaining, getEventTx, tryDecrement } from "../repos/eventsRepo";
import {
  cancelIfRegistered, existsActive, findByIdemKey, findByIdemKeyTx,
  getById, insert, insertIdempotent
} from "../repos/registrationsRepo";
import { autoSeqInsert, popFront, resequence, waitlistFull } from "../repos/waitlistRepo";

export interface ApiResult {
  status: number;
  data?: unknown;
  msg?: string;
}

export async function register(eventId: number, phone: string, name: string, idemKey: string | null): Promise<ApiResult> {
  try {
    return await withTx(async (tx) => {
      const ev = await getEventTx(tx, eventId);
      if (!ev) return { status: 404, msg: "活动不存在" };
      const now = Date.now();
      if (new Date(ev.open_at).getTime() > now) return { status: 422, msg: "活动未开放报名" };
      if (new Date(ev.close_at).getTime() < now) return { status: 422, msg: "报名已截止" };
      if (await existsActive(tx, eventId, phone)) {
        // 同手机号已在场：若带幂等键且命中原报名，按 200 返回原报名号（i1 判分点）；
        // 否则是「换键重报」，409（i5 判分点）。
        if (idemKey) {
          const hit = await findByIdemKeyTx(tx, idemKey);
          if (hit && hit.event_id === eventId) return { status: 200, data: hit, msg: "重复提交，返回原报名" };
        }
        return { status: 409, msg: "该手机号已报名本场" };
      }

      // 乐观扣减：条件 UPDATE 在数据库层排队，抢不到即满员。
      if (await tryDecrement(tx, eventId)) {
        if (idemKey) {
          // 幂等落点：ON CONFLICT DO NOTHING；没插进说明并发同键已建，
          // 回查那行、把刚扣的名额还回去，按 200 返回原报名。
          const row = await insertIdempotent(tx, eventId, phone, name, idemKey);
          if (!row) {
            await bumpRemaining(tx, eventId, +1);
            const hit = await findByIdemKeyTx(tx, idemKey);
            if (hit) return { status: 200, data: hit, msg: "重复提交，返回原报名" };
            return { status: 409, msg: "该手机号已报名本场" };
          }
          return { status: 201, data: row, msg: "ok" };
        }
        const row = await insert(tx, eventId, phone, name, null);
        return { status: 201, data: row, msg: "ok" };
      }

      // 满员 → 候补：序号由 SQL 现算，上限判断也在 SQL（c7 判分点）。
      const w = await autoSeqInsert(tx, eventId, phone, name);
      if (!w) return { status: 409, msg: "候补已满" };
      return { status: 201, data: { waitlist: w }, msg: "名额已满，已入候补" };
    });
  } catch (e: unknown) {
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
      // 已是 cancelled：条件更新 0 行 → 幂等 200，不再退名额/触发递补。
      return { status: 200, data: { id: regId, status: "cancelled" }, msg: "ok" };
    }
    await bumpRemaining(tx, b.event_id, +1);
    const cand = await popFront(tx, b.event_id);
    if (cand) {
      // 递补转正：抢回名额（条件仍带上作防御），序号重排。
      await tryDecrement(tx, b.event_id);
      await insert(tx, b.event_id, cand.phone, cand.name, null);
      await resequence(tx, b.event_id);
    }
    return { status: 200, data: { id: regId, status: "cancelled" }, msg: "ok" };
  });
}

void waitlistFull; // 保留给 w 组回归对照：上限判定已并入 autoSeqInsert
