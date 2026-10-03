import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { reporters: process.env.RUN_E2E ? ["verbose"] : ["default"], fileParallelism: !process.env.RUN_E2E, env: { TZ: "Europe/Paris" } },
});
