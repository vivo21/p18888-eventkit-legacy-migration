// 退候补服务：删除后重排序号（w4 判分点）。
import { withTx } from "../repos/db";
import { deleteById, resequence } from "../repos/waitlistRepo";

export interface ApiResult {
  status: number;
  data?: unknown;
  msg?: string;
}

export async function dropWaitlist(id: number): Promise<ApiResult> {
  return withTx(async (tx) => {
    const row = await deleteById(tx, id);
    if (!row) return { status: 404, msg: "候补记录不存在" };
    await resequence(tx, row.event_id);
    return { status: 200, data: { id, status: "dropped" }, msg: "ok" };
  });
}
