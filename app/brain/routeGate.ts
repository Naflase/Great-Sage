import type { RouteDecision, Router } from "./router.js";
import type { BrainSettings } from "./settings.js";

export interface RouteGateDeps {
  /** The router once its embedder and examples are ready; null until then (no model: everything goes to the main provider). */
  router(): Router | null;
  /** Read at each request and again after its decision (loadBrainSettingsSafely: a broken file turns localSimple off). */
  settings(): Pick<BrainSettings, "provider" | "localSimple">;
  /** The local AI can answer now (step 3). */
  localReady(): boolean;
}

/** null = do not route (the request goes to the main provider, or to the local AI when it is the provider). Never rejects. */
export function routeGate(d: RouteGateDeps): (command: string) => Promise<RouteDecision | null> {
  const wanted = (): boolean => {
    const { provider, localSimple } = d.settings();
    return provider !== "local" && localSimple && d.localReady();
  };
  return async (command) => {
    try {
      if (!wanted()) return null;
      const decision = await d.router()?.decide(command) ?? null;
      return wanted() ? decision : null; // the user may have changed the setting while the router decided
    } catch {
      return null;
    }
  };
}
