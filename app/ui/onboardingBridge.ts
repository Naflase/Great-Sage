/** The only surface the onboarding renderer talks to (implemented by the main process, T7). */
export interface OnboardingBridge {
  state(): Promise<{ voice: { voicevox: boolean; rvc: boolean }; folder: string }>;
  rescan(): Promise<{ voicevox: boolean; rvc: boolean }>;
  openFolder(): Promise<void>;
  setName(name: string, say: boolean): Promise<{ ok: boolean; name: string | null }>;
  finish(info: { introSkipped: boolean }): Promise<{ skills: string[] }>;
  /** The end animation is over: main closes the window. */
  done(): Promise<boolean>;
}

declare global {
  interface Window {
    onboarding: OnboardingBridge;
  }
}
