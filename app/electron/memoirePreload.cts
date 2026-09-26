import { contextBridge, ipcRenderer } from "electron";

// Mémoire window: receives the memory view, can only ask to forget.
contextBridge.exposeInMainWorld("memoire", {
  onView: (cb: (view: unknown) => void) => ipcRenderer.on("memoire-view", (_e, view) => cb(view)),
  forget: (kind: string, id: string) => ipcRenderer.send("memoire-forget", String(kind), String(id)),
  forgetAll: () => ipcRenderer.send("memoire-forget-all"),
});
