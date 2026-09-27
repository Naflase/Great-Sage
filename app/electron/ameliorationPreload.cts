import { contextBridge, ipcRenderer } from "electron";

// Improvement window: shows the verified change; accept, refuse, publish or finish only on click.
contextBridge.exposeInMainWorld("amelioration", {
  onView: (cb: (v: unknown, state: unknown) => void) => ipcRenderer.on("amelioration-view", (_e, v, state) => cb(v, state)),
  accept: (id: string) => ipcRenderer.send("amelioration-accept", String(id)),
  refuse: (id: string) => ipcRenderer.send("amelioration-refuse", String(id)),
  publish: () => ipcRenderer.send("amelioration-publish"),
  finish: () => ipcRenderer.send("amelioration-finish"),
});
