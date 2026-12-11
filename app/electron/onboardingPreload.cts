import { contextBridge, ipcRenderer } from "electron";

// Onboarding window: the bridge calls of app/ui/onboardingBridge.ts, nothing else.
// Main validates everything again (electron/onboardingIpc.ts); this side only coerces the types.
contextBridge.exposeInMainWorld("onboarding", {
  state: () => ipcRenderer.invoke("onboarding:state"),
  rescan: () => ipcRenderer.invoke("onboarding:rescan"),
  onVoiceStatus: (callback: (status: { voicevox: boolean; rvc: boolean }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, value: unknown) => {
      const status = value && typeof value === "object" ? value as Record<string, unknown> : {};
      callback({ voicevox: status.voicevox === true, rvc: status.rvc === true });
    };
    ipcRenderer.on("onboarding:voiceStatus", listener);
    return () => ipcRenderer.removeListener("onboarding:voiceStatus", listener);
  },
  openFolder: () => ipcRenderer.invoke("onboarding:openFolder"),
  setName: (name: string, say: boolean, reading?: string) =>
    ipcRenderer.invoke("onboarding:setName", String(name), say === true, typeof reading === "string" ? reading : undefined),
  finish: (info: { introSkipped: boolean }) => ipcRenderer.invoke("onboarding:finish", { introSkipped: info?.introSkipped === true }),
  done: () => ipcRenderer.invoke("onboarding:done"),
  providers: () => ipcRenderer.invoke("onboarding:providers"),
  setProvider: (provider: string) => ipcRenderer.invoke("onboarding:setProvider", String(provider)),
  setLanguage: (lang: string) => ipcRenderer.invoke("onboarding:setLanguage", String(lang)),
});
