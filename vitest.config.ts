import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    exclude: ["packages/postgres/test/**/*.integration.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["packages/{core,runtime}/src/**/*.ts"],
      thresholds: { lines: 80, functions: 80, statements: 80 },
    },
  },
});
