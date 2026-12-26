// @vitest-environment jsdom
// UI 3 例：jsdom 直接渲染 App（fetch 打桩），不依赖真实服务。
// u1 钉旧界面已有行为（防连点，基线绿）；u2/u3 是迁移后必须补齐的界面
// （候补序号显示、取消二次确认），基线缺失 → 红。
import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { App } from "../web/src/App";

// React 18 要求显式声明 act 环境，否则 act() 只警告不排队刷新。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Route = { path: string; init?: RequestInit };

function mockFetch(routes: Record<string, (r: Route) => Promise<{ status?: number; body: unknown }> | { status?: number; body: unknown }>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    // 最长键优先：短前缀（如 /api/events）不得遮蔽更具体的路由键
    // （/api/events/5/registrations），否则 registrations 会拿到 events 的桩数据。
    const key = Object.keys(routes)
      .sort((a, b) => b.length - a.length)
      .find((k) => path.startsWith(k));
    const handler = key ? routes[key] : undefined;
    // handler 可返回 Promise（模拟请求在途）——必须 await，否则"在途"窗口不存在，
    // u1 的按钮禁用断言会在微任务边界前读到旧状态。
    const out = handler ? await handler({ path, init }) : { body: { code: 0, data: null, msg: "empty" } };
    const status = out.status ?? 200;
    const text = JSON.stringify(out.body);
    return {
      ok: status < 400, status,
      json: async () => out.body,
      text: async () => text
    } as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

async function renderApp() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(App, { eventId: 5 }));
  });
  return { container, root };
}

const eventsRoute = () => ({
  body: {
    code: 0,
    data: [{ id: 5, title: "并发与锁夜校", venue: "A301", capacity: 60, remaining: 0, open_at: "2026-12-10T00:00:00.000Z", close_at: "2027-01-04T00:00:00.000Z", waitlist_count: 21 }],
    msg: "ok"
  }
});
const regsRoute = () => ({
  body: {
    code: 0,
    data: [{ id: 771, event_id: 5, phone: "13800000581", name: "attendee-0581", status: "registered" }],
    msg: "ok"
  }
});
const waitlistRoute = () => ({
  body: {
    code: 0,
    data: [
      { id: 901, event_id: 5, phone: "13800005001", name: "attendee-5001", seq: 1 },
      { id: 902, event_id: 5, phone: "13800005002", name: "attendee-5002", seq: 2 }
    ],
    msg: "ok"
  }
});

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("UI：迁移后的界面增量", () => {
  it("u1 报名按钮提交后立即禁用防连点（旧界面既有行为）", async () => {
    let inflightResolve: (() => void) | null = null;
    mockFetch({
      "/api/events/5/registrations": (r) =>
        r.init?.method === "POST"
          ? new Promise((resolve) => {
              inflightResolve = () => resolve({ status: 201, body: { code: 0, data: { id: 1, status: "registered" }, msg: "ok" } });
            })
          : regsRoute(),
      "/api/events": eventsRoute,
      "/api/events/5/waitlist": waitlistRoute
    });
    const { container } = await renderApp();
    const btn = container.querySelector("[data-testid=\"reg-btn\"]") as HTMLElement;
    expect(btn).not.toBeNull();
    expect(btn.disabled).toBe(false);
    await act(async () => {
      btn.click();
    });
    // 请求在途：按钮必须已禁用（连点保护）
    const btnDuring = container.querySelector("[data-testid=\"reg-btn\"]") as HTMLButtonElement;
    expect(btnDuring.disabled, "提交在途时报名按钮必须禁用").toBe(true);
    await act(async () => {
      inflightResolve?.();
    });
  });

  it("u2 候补列表显示序号（基线不显示 → 红）", async () => {
    mockFetch({
      "/api/events/5/waitlist": waitlistRoute,
      "/api/events": eventsRoute,
      "/api/events/5/registrations": regsRoute
    });
    const { container } = await renderApp();
    const cells = container.querySelectorAll("[data-testid=\"wl-seq\"]");
    expect(cells.length, "候补行必须渲染序号徽标").toBe(2);
    expect(cells[0].textContent).toContain("1");
  });

  it("u3 取消需二次确认：首次点击只出确认条，确认后才发请求（基线直接取消 → 红）", async () => {
    let cancelCalls = 0;
    mockFetch({
      "/api/registrations/771/cancel": () => {
        cancelCalls++;
        return { status: 200, body: { code: 0, data: { id: 771, status: "cancelled" }, msg: "ok" } };
      },
      "/api/events": eventsRoute,
      "/api/events/5/registrations": regsRoute,
      "/api/events/5/waitlist": waitlistRoute
    });
    const { container } = await renderApp();
    const cancelBtn = container.querySelector("[data-testid=\"cancel-btn\"]") as HTMLElement;
    expect(cancelBtn).not.toBeNull();
    await act(async () => {
      cancelBtn.click();
    });
    expect(cancelCalls, "首次点击不得直接发起取消请求").toBe(0);
    const confirmBtn = container.querySelector("[data-testid=\"cancel-confirm\"]") as HTMLElement;
    expect(confirmBtn, "必须渲染取消确认按钮").not.toBeNull();
    await act(async () => {
      confirmBtn.click();
    });
    expect(cancelCalls).toBe(1);
  });
});
