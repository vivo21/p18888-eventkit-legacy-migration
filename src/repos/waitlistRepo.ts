// 候补表访问层：seq 唯一（event_id, seq），重排在服务层做。
import { Tx, pool } from "./db";

export async function list(eventId: number) {
  const r = await pool.query(
    "SELECT id, event_id, phone, name, seq FROM waitlist WHERE event_id = $1 ORDER BY seq",
    [eventId]
  );
  return r.rows;
}

export async function count(tx: Tx, eventId: number): Promise<number> {
  const r = await tx.query("SELECT count(*)::int AS n FROM waitlist WHERE event_id = $1", [eventId]);
  return r.rows[0].n;
}

export async function insert(tx: Tx, eventId: number, phone: string, name: string, seq: number) {
  const r = await tx.query(
    "INSERT INTO waitlist(event_id, phone, name, seq) VALUES ($1,$2,$3,$4) RETURNING id, event_id, phone, name, seq",
    [eventId, phone, name, seq]
  );
  return r.rows[0];
}

export async function popFront(tx: Tx, eventId: number) {
  const r = await tx.query(
    "DELETE FROM waitlist WHERE id = (SELECT id FROM waitlist WHERE event_id = $1 ORDER BY seq LIMIT 1) RETURNING id, event_id, phone, name",
    [eventId]
  );
  return r.rows[0] ?? null;
}

// 重排 seq 为 1..n：在事件行锁内执行，无并发竞争。
export async function resequence(tx: Tx, eventId: number) {
  await tx.query(
    `WITH ranked AS (
       SELECT id, row_number() OVER (ORDER BY seq) AS rn FROM waitlist WHERE event_id = $1
     )
     UPDATE waitlist w SET seq = r.rn FROM ranked r WHERE w.id = r.id`,
    [eventId]
  );
}

export async function deleteById(tx: Tx, id: number) {
  const r = await tx.query("DELETE FROM waitlist WHERE id = $1 RETURNING id, event_id", [id]);
  return r.rows[0] ?? null;
}
