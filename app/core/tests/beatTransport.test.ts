import { createServer, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { postLocal } from "../beatTransport.js";

// Token file, link, mode and address cases stay in editors/vscode/test/client.test.ts (same code, through the re-export).
const J = "a".repeat(64);
describe("beat transport", () => {
  it("postLocal gives up at the deadline it is given (silent server), without the token", async () => {
    const server = createServer(() => {}); // accepts, never answers
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const t0 = Date.now();
    try {
      const err = await postLocal(`http://127.0.0.1:${port}/battement`, J, "{}", 300).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain(J);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
      expect(Date.now() - t0).toBeLessThan(2_000);
    } finally { server.close(); }
  });
});
