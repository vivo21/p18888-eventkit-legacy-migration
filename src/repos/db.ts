// 连接池与事务助手：所有 SQL 都从这里出去，服务层不直接碰 pg。
import pg from "pg";

// 契约钉正：旧单体 id 全是 JS number，响应里是 JSON number；
// node-pg 默认把 int8（bigserial）当字符串返回，k3 的 typeof id 断言会红。
// 题内 id 远小于 2^53，按整数解析无损。
pg.types.setTypeParser(20, (v: string) => parseInt(v, 10));

export const pool = new pg.Pool({
  host: process.env.PGHOST || "127.0.0.1",
  port: Number(process.env.PGPORT || 5433),
  user: process.env.PGUSER || "postgres",
  password: process.env.PGPASSWORD || "clawhunt123",
  database: process.env.PGDATABASE || "eventkit",
  max: 10,
  application_name: "eventkit"
});

export interface Tx {
  client: pg.PoolClient;
  query: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;
}

// 事务助手：异常必回滚。名额与候补的不变量全靠「一个事务里办完」。
export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn({ client, query: (sql, p) => client.query(sql, p as never[]) });
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
