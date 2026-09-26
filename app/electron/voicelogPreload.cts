import { contextBridge, ipcRenderer } from "electron";

// Debug ▸ Log voix window: receives heard phrases, can only copy text to the clipboard.
contextBridge.exposeInMainWorld("voiceLog", {
  onEntry: (cb: (entry: unknown) => void) => ipcRenderer.on("heard-log", (_e, entry) => cb(entry)),
  copy: (text: string) => ipcRenderer.send("voicelog-copy", String(text)),
});
