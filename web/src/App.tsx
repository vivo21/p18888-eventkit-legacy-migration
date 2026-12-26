// eventkit 前端（solution-ref）：在旧界面之上补齐迁移要求的两项增量——
// 候补序号徽标（u2）与取消二次确认（u3）；防连点（u1）保持旧界面的既有行为。
// 界面只吃 /api 契约，不直连库。
import React, { useCallback, useEffect, useState } from "react";
import { EventRow, RegRow, WaitRow, mkApi } from "./api";

export interface AppProps {
  eventId: number;
}

export function App({ eventId }: AppProps) {
  const api = mkApi();
  const [evt, setEvt] = useState<EventRow | null>(null);
  const [regs, setRegs] = useState<RegRow[]>([]);
  const [wl, setWl] = useState<WaitRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [pendingCancel, setPendingCancel] = useState<number | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [e, r, w] = await Promise.all([
      api.event(eventId),
      api.registrations(eventId),
      api.waitlist(eventId)
    ]);
    if (e.body?.data) setEvt(Array.isArray(e.body.data) ? e.body.data[0] : e.body.data);
    if (r.body?.data) setRegs(r.body.data);
    if (w.body?.data) setWl(w.body.data);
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
                <button data-testid="cancel-btn" onClick={() => setPendingCancel(r.id)}>
                  取消
                </button>
                {pendingCancel === r.id && (
                  <span>
                    <button data-testid="cancel-confirm" onClick={() => void api.cancel(r.id).then(load)}>
                      确认取消
                    </button>
                    <button data-testid="cancel-abort" onClick={() => setPendingCancel(null)}>
                      放弃
                    </button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>候补（{wl.length}）</h2>
      <table>
        <tbody>
          {wl.map((w) => (
            <tr data-testid="wl-row" key={w.id}>
              <td data-testid="wl-seq">#{w.seq}</td>
              <td>{w.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
