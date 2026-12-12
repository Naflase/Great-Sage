import { contextBridge, ipcRenderer } from "electron";

// The only API the screen gets (contextIsolation + sandbox): no Node, no file access.
contextBridge.exposeInMainWorld("sage", {
  onView: (cb: (view: unknown) => void) => ipcRenderer.on("view", (_e, view) => cb(view)),
  onNotes: (cb: (notes: unknown) => void) => ipcRenderer.on("notes", (_e, notes) => cb(notes)),
  closeNote: (id: string) => ipcRenderer.send("note-close", String(id)),
  onPlay: (cb: (p: unknown) => void) => ipcRenderer.on("play", (_e, p) => cb(p)),
  onPlayNext: (cb: (p: unknown) => void) => ipcRenderer.on("play-next", (_e, p) => cb(p)),
  onCut: (cb: () => void) => ipcRenderer.on("cut", () => cb()),
  speechEnded: (id: string) => ipcRenderer.send("speech-ended", id),
  onCoachPlay: (cb: (p: unknown) => void) => ipcRenderer.on("coach-play", (_e, p) => cb(p)),
  coachEnded: (id: string) => ipcRenderer.send("coach-ended", String(id)),
  click: (id: string, ok: boolean, all?: boolean) => ipcRenderer.send("click", id, ok, all === true),
  setInteractive: (on: boolean) => ipcRenderer.send("interactive", on),
  placeOrb: (place: unknown) => ipcRenderer.send("orb-place", place),
  onOrb: (cb: (place: unknown) => void) => ipcRenderer.on("orb", (_e, place) => cb(place)),
  typed: (text: string) => ipcRenderer.invoke("typed", text),
  typing: (on: boolean) => ipcRenderer.send("typing", on),
  onCloseTyped: (cb: () => void) => ipcRenderer.on("close-typed", () => cb()),
  menuPick: (key: string) => ipcRenderer.send("menu-pick", String(key)),
  onAgentConfirm: (cb: (question: { id: string; agent: string; title: string; message: string; detail: string; ok: string; cancel: string }) => void) => ipcRenderer.on("agent-confirm", (_e, value) => cb(value)),
  onAgentConfirmClose: (cb: (id: string) => void) => ipcRenderer.on("agent-confirm-close", (_e, id) => cb(id)),
  agentConfirmShown: (id: string) => ipcRenderer.send("agent-confirm-shown", String(id)),
  agentConfirmResult: (id: string, accepted: boolean) => ipcRenderer.send("agent-confirm-result", String(id), accepted === true),
});
