export const PROVIDERS = ["claude", "codex", "local"] as const;

export type ProviderId = (typeof PROVIDERS)[number];

export const isProvider = (v: unknown): v is ProviderId => PROVIDERS.includes(v as ProviderId);
