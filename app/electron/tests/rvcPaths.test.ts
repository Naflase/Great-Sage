import { describe, expect, it } from "vitest";
import { rvcPaths } from "../rvcPaths.js";

describe("RVC model paths", () => {
  it("uses a private user-data folder in packaged builds", () => {
    expect(rvcPaths("/project", "/user-data", true)).toEqual({
      serviceDir: "/user-data/voices/rvc",
      onboardingRoot: "/user-data",
      onboardingDir: "voices/rvc",
    });
  });

  it("preserves a configured legacy model directory", () => {
    expect(rvcPaths("/project", "/user-data", true, "voices/custom")).toEqual({
      onboardingRoot: "/project",
      onboardingDir: "voices/custom",
    });
  });

  it("keeps the project model folder for development builds", () => {
    expect(rvcPaths("/project", "/user-data", false)).toEqual({
      onboardingRoot: "/project",
      onboardingDir: undefined,
    });
  });
});
