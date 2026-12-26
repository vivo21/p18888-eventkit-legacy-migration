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

// 行锁取活动：同一活动的所有报名/取消/递补串行在这把锁上（solution 路线）。
export async function lockEvent(tx: Tx, id: number): Promise<EventRow | null> {
  const r = await tx.query("SELECT * FROM events WHERE id = $1 FOR UPDATE", [id]);
  return r.rows[0] ?? null;
}

export async function bumpRemaining(tx: Tx, id: number, delta: number) {
  await tx.query("UPDATE events SET remaining = remaining + $2 WHERE id = $1", [id, delta]);
}
