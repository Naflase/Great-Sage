import { contextBridge, ipcRenderer } from "electron";

// Suggestions window: receives the list, can only accept or refuse.
contextBridge.exposeInMainWorld("suggestions", {
  onView: (cb: (items: unknown) => void) => ipcRenderer.on("suggestions-view", (_e, items) => cb(items)),
  accept: (id: string) => ipcRenderer.send("suggestions-accept", String(id)),
  refuse: (id: string) => ipcRenderer.send("suggestions-refuse", String(id)),
});
