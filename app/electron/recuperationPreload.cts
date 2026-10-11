import { contextBridge, ipcRenderer } from "electron";

// Recovery window (lost Keychain key): one call, one string. Main checks the sender, the payload and the rate (recoveryIpc.ts).
contextBridge.exposeInMainWorld("recuperation", {
  submit: (phrase: string) => ipcRenderer.invoke("recuperation:submit", String(phrase)),
});
