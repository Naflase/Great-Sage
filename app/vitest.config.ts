import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { fileParallelism: !process.env.RUN_E2E, env: { TZ: "Europe/Paris" } },
});
