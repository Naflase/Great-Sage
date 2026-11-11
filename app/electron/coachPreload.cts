import { contextBridge, ipcRenderer } from "electron";

// In-game coach window: receive only, the page can send nothing.
contextBridge.exposeInMainWorld("coach", {
  onLine: (cb: (v: unknown) => void) => ipcRenderer.on("coach-line", (_e, v) => cb(v)),
  onChip: (cb: (v: unknown) => void) => ipcRenderer.on("coach-chip", (_e, v) => cb(v)),
});
