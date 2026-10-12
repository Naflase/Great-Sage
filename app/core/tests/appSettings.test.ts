import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadAppSettings, saveAgents } from "../appSettings.js";

it("app.agents: off by default, keeps safe projects only, saves without touching other keys", () => {
  const p = join(mkdtempSync(join(tmpdir(), "sage-settings-")), "settings.json");
  writeFileSync(p, JSON.stringify({ app: { theme: "nuit", agents: { pause: true, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } } }));
  expect(loadAppSettings(p)).toMatchObject({ agentsPause: true, surveillance: ["/Users/u/proj"] });
  saveAgents({ pause: false }, p);
  expect(JSON.parse(readFileSync(p, "utf8")).app).toEqual({ theme: "nuit", agents: { pause: false, surveillance: ["/Users/u/proj", "relatif", "/Users/u/.ssh/x"] } });
  expect(() => saveAgents({ surveillance: ["relatif"] }, p)).toThrow(RangeError);
  expect(loadAppSettings(join(p, "..", "absent.json"))).toMatchObject({ agentsPause: false, surveillance: [] });
});
