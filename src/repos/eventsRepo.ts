// 活动表访问层：只写参数化 SQL，不含业务判断。
import { Tx, pool } from "./db";

export interface EventRow {
  id: number; title: string; venue: string; capacity: number;
  remaining: number; open_at: Date; close_at: Date;
}

export async function listEvents() {
  const r = await pool.query(
    `SELECT e.*, (SELECT count(*)::int FROM waitlist w WHERE w.event_id = e.id) AS waitlist_count
     FROM events e ORDER BY e.id`
  );
  return r.rows;
}

export async function getEvent(id: number): Promise<EventRow | null> {
  const r = await pool.query("SELECT * FROM events WHERE id = $1", [id]);
  return r.rows[0] ?? null;
}

// 事务内版本：register 在 withTx 里取活动，若走 pool.query 会再借第二条连接，
// 并发 20 笔时 10 连接的池被“每人持一条等第二条”占满——池级死锁。
export async function getEventTx(tx: Tx, id: number): Promise<EventRow | null> {
  const r = await tx.query("SELECT * FROM events WHERE id = $1", [id]);
  return r.rows[0] ?? null;
}

// 行锁取活动：同一活动的所有报名/取消/递补串行在这把锁上（solution 路线）。
export async function lockEvent(tx: Tx, id: number): Promise<EventRow | null> {
  const r = await tx.query("SELECT * FROM events WHERE id = $1 FOR UPDATE", [id]);
  return r.rows[0] ?? null;
}

export async function bumpRemaining(tx: Tx, id: number, delta: number) {
  await tx.query("UPDATE events SET remaining = remaining + $2 WHERE id = $1", [id, delta]);
}

// alt-ref 路线：不锁活动行，名额扣减用单条条件 UPDATE 原子完成——
// WHERE remaining > 0 让「抢名额」在数据库层排队，rowCount=0 即满员。
// 与 solution-ref 的 SELECT FOR UPDATE 行锁路线互为对照。
export async function tryDecrement(tx: Tx, id: number): Promise<boolean> {
  const r = await tx.query(
    "UPDATE events SET remaining = remaining - 1 WHERE id = $1 AND remaining > 0",
    [id]
  );
  return r.rowCount! > 0;
}
