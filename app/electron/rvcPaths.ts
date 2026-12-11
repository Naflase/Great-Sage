import { join } from "node:path";

export interface RvcPaths {
  /** Environment override for the voice service; absent when the config default should be used. */
  serviceDir?: string;
  /** Root used by onboarding's safe folder creation. */
  onboardingRoot: string;
  /** Relative to onboardingRoot; absent means the default `voices/rvc` folder. */
  onboardingDir?: string;
}

/** Packaged builds keep model files in app user data; existing settings continue to win. */
export function rvcPaths(projectRoot: string, userData: string, packaged: boolean, configured?: string): RvcPaths {
  if (typeof configured === "string" && configured.trim()) {
    return { onboardingRoot: projectRoot, onboardingDir: configured };
  }
  if (packaged) {
    return {
      serviceDir: join(userData, "voices", "rvc"),
      onboardingRoot: userData,
      onboardingDir: join("voices", "rvc"),
    };
  }
  return { onboardingRoot: projectRoot, onboardingDir: undefined };
}
