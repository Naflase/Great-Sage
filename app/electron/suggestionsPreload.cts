import { contextBridge, ipcRenderer } from "electron";

// Amélioration window (was « Suggestions »): receives the list, can accept, refuse or ask for the next backlog line.
contextBridge.exposeInMainWorld("suggestions", {
  onView: (cb: (items: unknown) => void) => ipcRenderer.on("suggestions-view", (_e, items) => cb(items)),
  accept: (id: string) => ipcRenderer.send("suggestions-accept", String(id)),
  refuse: (id: string) => ipcRenderer.send("suggestions-refuse", String(id)),
  next: () => ipcRenderer.send("ameliore-prochaine"),
});
