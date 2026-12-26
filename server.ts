// eventkit 参考解入口（alt-ref）：同为 Express 5 + TypeScript 三层架构，
// 但并发路线与 solution-ref 刻意不同：
//   名额：条件 UPDATE（WHERE remaining > 0）原子扣减，不做 SELECT FOR UPDATE；
//   幂等：乐观 INSERT ON CONFLICT DO NOTHING + 冲突回查（非先查后插）；
//   候补序号：SQL 内 count+1 现算 + HAVING 上限守卫（非应用层计数）。
// HTTP 契约与旧单体逐字段一致（路径、状态码、{code,data,msg}、文案）。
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
