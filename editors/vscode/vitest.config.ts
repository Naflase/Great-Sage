const { resolve } = require("node:path");

module.exports = {
  resolve: { alias: { vscode: resolve(__dirname, "test/vscodeFake.ts") } },
  test: { include: ["test/**/*.test.ts"], clearMocks: true },
};
