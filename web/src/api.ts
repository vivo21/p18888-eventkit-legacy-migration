// 前端 API 客户端：路径与响应包就是契约（迁移前后不变）。
const BASE = "/api";

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const r = await fetch(`${BASE}${path}`, init);
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

export interface EventRow {
  id: number; title: string; venue: string; capacity: number;
  remaining: number; open_at: string; close_at: string; waitlist_count: number;
}
export interface RegRow {
  id: number; event_id: number; phone: string; name: string; status: string;
}
export interface WaitRow {
  id: number; event_id: number; phone: string; name: string; seq: number;
}

export function mkApi() {
  return {
    event(id: number) {
      return call<EventRow[]>(`/events/${id}`, { headers: { "content-type": "application/json" } });
    },
    registrations(id: number) {
      return call<RegRow[]>(`/events/${id}/registrations`);
    },
    waitlist(id: number) {
      return call<WaitRow[]>(`/events/${id}/waitlist`);
    },
    register(id: number, body: { phone: string; name: string; idem_key?: string }) {
      return call(`/events/${id}/registrations`, { method: "POST", body: JSON.stringify(body) });
    },
    cancel(regId: number) {
      return call(`/registrations/${regId}/cancel`, { method: "POST" });
    }
  };
}
