import { contextBridge, ipcRenderer } from "electron";

// First-launch folder picker: one call, no payload. Main opens the native dialog and checks the folder (rootPicker.ts).
contextBridge.exposeInMainWorld("racine", {
  choose: () => ipcRenderer.invoke("racine:choisir"),
});
