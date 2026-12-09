import { contextBridge, ipcRenderer } from 'electron'

import type { StartBoard } from '../main'

/** How an open from the start card ended, a board opening as the window leaves the card. */
export type OpenResult =
  | { ok: true }
  | { ok: false; reason: 'cancelled' }
  /** The folder holds files that are not a board, so the card asks for a board folder name inside it. */
  | { ok: false; reason: 'populated'; folder: string }
  | { ok: false; reason: 'failed'; message: string }

export type InstallResult = { ok: true } | { ok: false; message: string }

const bridge = {
  recentBoards: (): Promise<StartBoard[]> => ipcRenderer.invoke('start:recent'),
  firstLaunch: (): Promise<boolean> => ipcRenderer.invoke('start:first-launch'),
  openRecent: (root: string): Promise<OpenResult> =>
    ipcRenderer.invoke('start:open-recent', root),
  openFolder: (): Promise<OpenResult> =>
    ipcRenderer.invoke('start:open-folder'),
  newBoard: (): Promise<OpenResult> => ipcRenderer.invoke('start:new-board'),
  openNamed: (folder: string, name: string): Promise<OpenResult> =>
    ipcRenderer.invoke('start:open-named', folder, name),
  installCaptureBrowser: (): Promise<InstallResult> =>
    ipcRenderer.invoke('start:install-capture-browser'),
}

export type StartBridge = typeof bridge

// The window later shows board pages on loopback ports, which get nothing.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('frameboard', bridge)
}
