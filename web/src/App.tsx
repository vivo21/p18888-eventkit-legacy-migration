// eventkit 前端基线（旧界面）：活动信息 + 报名按钮（带防连点）+ 报名列表 + 取消。
// 迁移要求补齐的界面增量不在基线：候补序号徽标（u2）、取消二次确认（u3）——
// UI 判分 u2/u3 因此为红；u1 防连点是旧界面既有行为，钉它绿。
import React, { useCallback, useEffect, useState } from "react";
import { EventRow, RegRow, mkApi } from "./api";

export interface AppProps {
  eventId: number;
}

export function App({ eventId }: AppProps) {
  const api = mkApi();
  const [evt, setEvt] = useState<EventRow | null>(null);
  const [regs, setRegs] = useState<RegRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [e, r] = await Promise.all([api.event(eventId), api.registrations(eventId)]);
    if (e.body?.data) setEvt(Array.isArray(e.body.data) ? e.body.data[0] : e.body.data);
    if (r.body?.data) setRegs(r.body.data);
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function register() {
    setBusy(true); // 先禁用按钮再发请求：旧界面既有防连点
    const r = await api.register(eventId, { phone: "13900000099", name: "页面访客" });
    if (r.status === 409) setMsg(r.body?.msg || "报名失败");
    await load();
    setBusy(false);
  }

  return (
    <div>
      <h1>{evt ? evt.title : "加载中…"}</h1>
      {evt && (
        <p data-testid="remaining">剩余名额 {evt.remaining} / {evt.capacity}</p>
      )}
      <button data-testid="reg-btn" disabled={busy} onClick={() => void register()}>
        报名
      </button>
      {msg && <div data-testid="error-banner">{msg}</div>}
      <table>
        <tbody>
          {regs.map((r) => (
            <tr data-testid="reg-row" key={r.id}>
              <td>{r.name}</td>
              <td data-testid="reg-status">{r.status}</td>
              <td>
                <button data-testid="cancel-btn" onClick={() => void api.cancel(r.id).then(load)}>
                  取消
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
