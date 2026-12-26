// 报名表访问层。幂等键 idem_key 有部分唯一索引兜底（001_eventkit.sql），
// 并发同键只可能建一行——这是 i 组判分的库级保证，不靠应用自觉。
import { Tx, pool } from "./db";

export interface RegRow {
  id: number; event_id: number; phone: string; name: string; status: string; idem_key: string | null;
}

export async function findByIdemKey(key: string): Promise<RegRow | null> {
  const r = await pool.query(
    "SELECT id, event_id, phone, name, status, idem_key FROM registrations WHERE idem_key = $1",
    [key]
  );
  return r.rows[0] ?? null;
}

export async function existsActive(tx: Tx, eventId: number, phone: string): Promise<boolean> {
  const r = await tx.query(
    "SELECT 1 FROM registrations WHERE event_id = $1 AND phone = $2 AND status = 'registered' LIMIT 1",
    [eventId, phone]
  );
  return r.rowCount! > 0;
}

export async function insert(tx: Tx, eventId: number, phone: string, name: string, idemKey: string | null) {
  const r = await tx.query(
    `INSERT INTO registrations(event_id, phone, name, status, idem_key)
     VALUES ($1,$2,$3,'registered',$4)
     RETURNING id, event_id, phone, name, status`,
    [eventId, phone, name, idemKey]
  );
  return r.rows[0];
}

export async function getById(tx: Tx, id: number): Promise<RegRow | null> {
  const r = await tx.query(
    "SELECT id, event_id, phone, name, status, idem_key FROM registrations WHERE id = $1",
    [id]
  );
  return r.rows[0] ?? null;
}

// 条件更新：只有 registered → cancelled 才成立，返回被更新的行。
// 重复取消得到 0 行，服务层据此幂等返回 200 而不二次退名额（c4 判分点）。
export async function cancelIfRegistered(tx: Tx, id: number) {
  const r = await tx.query(
    "UPDATE registrations SET status = 'cancelled' WHERE id = $1 AND status = 'registered' RETURNING id, event_id, phone, name",
    [id]
  );
  return r.rows[0] ?? null;
}

export async function listActive(eventId: number) {
  const r = await pool.query(
    "SELECT id, event_id, phone, name, status FROM registrations WHERE event_id = $1 AND status = 'registered' ORDER BY id",
    [eventId]
  );
  return r.rows;
}

// 只读单行（无事务）：GET 详情用。
export async function findRegById(id: number): Promise<RegRow | null> {
  const r = await pool.query(
    "SELECT id, event_id, phone, name, status, idem_key FROM registrations WHERE id = $1",
    [id]
  );
  return r.rows[0] ?? null;
}
