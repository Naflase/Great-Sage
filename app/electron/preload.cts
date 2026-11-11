import { contextBridge, ipcRenderer } from "electron";

// The only API the screen gets (contextIsolation + sandbox): no Node, no file access.
contextBridge.exposeInMainWorld("sage", {
  onView: (cb: (view: unknown) => void) => ipcRenderer.on("view", (_e, view) => cb(view)),
  onNotes: (cb: (notes: unknown) => void) => ipcRenderer.on("notes", (_e, notes) => cb(notes)),
  closeNote: (id: string) => ipcRenderer.send("note-close", String(id)),
  onPlay: (cb: (p: unknown) => void) => ipcRenderer.on("play", (_e, p) => cb(p)),
  onCut: (cb: () => void) => ipcRenderer.on("cut", () => cb()),
  speechEnded: (id: string) => ipcRenderer.send("speech-ended", id),
  onCoachPlay: (cb: (p: unknown) => void) => ipcRenderer.on("coach-play", (_e, p) => cb(p)),
  coachEnded: (id: string) => ipcRenderer.send("coach-ended", String(id)),
  click: (id: string, ok: boolean, all?: boolean) => ipcRenderer.send("click", id, ok, all === true),
  setInteractive: (on: boolean) => ipcRenderer.send("interactive", on),
  typed: (text: string) => ipcRenderer.invoke("typed", text),
  typing: (on: boolean) => ipcRenderer.send("typing", on),
  onCloseTyped: (cb: () => void) => ipcRenderer.on("close-typed", () => cb()),
  menuPick: (key: string) => ipcRenderer.send("menu-pick", String(key)),
});
