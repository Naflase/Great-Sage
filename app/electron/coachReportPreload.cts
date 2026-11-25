import { contextBridge, ipcRenderer } from "electron";

// Post-game report window: receive only, the page can send nothing.
contextBridge.exposeInMainWorld("coachReport", {
  onReport: (cb: (v: unknown) => void) => ipcRenderer.on("coach-report", (_e, v) => cb(v)),
});
