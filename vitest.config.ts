import { defineConfig } from "vitest/config";
import path from "node:path";

// 判分跑在根 workspace：react/react-dom 强制解析到根 node_modules 单例，
// 否则 web/node_modules 的第二份 React 会让 UI 用例假红（Invalid hook call）。
export default defineConfig({
  resolve: {
    alias: {
      react: path.resolve(__dirname, "node_modules/react"),
      "react-dom": path.resolve(__dirname, "node_modules/react-dom")
    }
  },
  test: {
    include: ["verifier/*.test.ts"],
    globalSetup: ["verifier/global-setup.mts"],
    // 五个测试文件共用同一个 eventkit 库与同一个被测服务：必须串行，
    // 否则并发文件互相清库/撞名额（w 组还依赖 c 组留下的场次状态次序）。
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000
  }
});
