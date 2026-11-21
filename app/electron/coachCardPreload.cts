import { contextBridge, ipcRenderer } from "electron";

// Pre-game card window: receive only, the page can send nothing.
contextBridge.exposeInMainWorld("coachCard", {
  onCard: (cb: (v: unknown) => void) => ipcRenderer.on("coach-card", (_e, v) => cb(v)),
});
