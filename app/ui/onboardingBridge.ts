/** The only surface the onboarding renderer talks to (implemented by the main process, T7). */
export interface OnboardingBridge {
  /** `reduced`: app.animations is « reduit » (or the system asks for it), decided in main. */
  state(): Promise<{ voice: { voicevox: boolean; rvc: boolean }; folder: string; reduced?: boolean }>;
  rescan(): Promise<{ voicevox: boolean; rvc: boolean }>;
  openFolder(): Promise<void>;
  /** `reading`: optional katakana pronunciation, validated again in main. */
  setName(name: string, say: boolean, reading?: string): Promise<{ ok: boolean; name: string | null }>;
  finish(info: { introSkipped: boolean }): Promise<{ skills: string[] }>;
  /** The end animation is over: main closes the window. */
  done(): Promise<boolean>;
}

declare global {
  interface Window {
    onboarding: OnboardingBridge;
  }
}
