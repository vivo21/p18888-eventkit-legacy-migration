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

// alt-ref：序号与上限判定都在 SQL 内现算（INSERT ... SELECT + WHERE 守卫），
// 服务层不做「先 count 再 insert」的两步——抢不到位（0 行）即候补已满。
// 与 solution-ref 的「行锁内应用层计数」互为对照。
// 序号现算在 READ COMMITTED 下并发会同值撞 (event_id,seq) 唯一索引
// （实测 c1：20 并发候补只有 12 成功），故插入前持该活动的
// pg_advisory_xact_lock——只串行化候补序号这一小段，
// 名额扣减仍走条件 UPDATE，不锁活动行。
export async function autoSeqInsert(tx: Tx, eventId: number, phone: string, name: string) {
  await tx.query("SELECT pg_advisory_xact_lock($1)", [eventId]);
  const r = await tx.query(
    `INSERT INTO waitlist(event_id, phone, name, seq)
     SELECT $1, $2, $3, count(*)::int + 1 FROM waitlist WHERE event_id = $1
     HAVING count(*) < 20
     RETURNING id, event_id, phone, name, seq`,
    [eventId, phone, name]
  );
  return r.rows[0] ?? null;
}

// 上限判定独立版（留给 w/c 组回归对照）。
export async function waitlistFull(tx: Tx, eventId: number): Promise<boolean> {
  const r = await tx.query("SELECT (count(*) >= 20) AS full FROM waitlist WHERE event_id = $1", [eventId]);
  return r.rows[0].full;
}
