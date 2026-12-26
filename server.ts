// eventkit 参考解入口（solution-ref）：Express 5 + TypeScript 三层架构。
// 与旧单体 server.js 的 HTTP 契约逐字段一致（路径、状态码、{code,data,msg}、文案），
// 内部完全重写：routes 只做校验与包装，services 管事务边界，repos 只写参数化 SQL。
// 名额不变量（remaining + active = capacity）由「events 行锁 + 同事务扣减」保证；
// 幂等由 registrations.idem_key 部分唯一索引保证（重启不丢，并发不重）。
import express from "express";
import { router } from "./src/routes/events";

const PORT = Number((process.argv.find((a) => a.startsWith("--port=")) || "--port=8142").split("=")[1]);

const app = express();
app.use(express.json());

app.get("/api/healthz", (_req, res) =>
  res.json({ code: 0, data: { ok: true, version: "ref-1.0.0" }, msg: "ok" })
);

app.use("/api", router);

// 兜底：未捕获异常按旧系统的 500 语义返回（旧系统无全局错误处理，
// 判分不依赖此形状，仅保证不裸崩）。
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ code: 500, data: null, msg: "内部错误" });
});

app.listen(PORT, () => console.log(`eventkit ref on ${PORT}`));
