import type { RouteDecision, Router } from "./router.js";
import type { BrainSettings } from "./settings.js";

export interface RouteGateDeps {
  /** The router once its embedder and examples are ready; null until then (no model: everything goes to the main provider). */
  router(): Router | null;
  /** Read at each request (loadBrainSettingsSafely: a broken file reads as the defaults). */
  settings(): Pick<BrainSettings, "provider" | "localSimple">;
  /** The local AI can answer now (step 3). */
  localReady(): boolean;
}

/** null = do not route (the request goes to the main provider, or to the local AI when it is the provider). Never rejects. */
export function routeGate(d: RouteGateDeps): (command: string) => Promise<RouteDecision | null> {
  return async (command) => {
    try {
      const { provider, localSimple } = d.settings();
      if (provider === "local" || !localSimple || !d.localReady()) return null;
      return await d.router()?.decide(command) ?? null;
    } catch {
      return null;
    }
  };
}
