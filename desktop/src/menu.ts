import { Menu, type MenuItemConstructorOptions, shell } from 'electron'

import type { UpdateOffer } from './updates'

const REPOSITORY_URL = 'https://github.com/erclx/frameboard'

export interface MenuActions {
  newBoard: () => void
  openFolder: () => void
  showStart: () => void
  installCaptureBrowser: () => void
  takeUpdate: (offer: UpdateOffer) => void
}

/** The app menu, offering a newer version when one is downloaded or released. */
export function setAppMenu(
  actions: MenuActions,
  offer: UpdateOffer | null,
): void {
  const mac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Board…',
          accelerator: 'CmdOrCtrl+N',
          click: actions.newBoard,
        },
        {
          label: 'Open Folder…',
          accelerator: 'CmdOrCtrl+O',
          click: actions.openFolder,
        },
        { label: 'Recent Boards', click: actions.showStart },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        ...(offer
          ? [
              {
                label: offerLabel(offer),
                click: () => actions.takeUpdate(offer),
              },
              { type: 'separator' as const },
            ]
          : []),
        {
          label: 'Install Capture Browser',
          click: actions.installCaptureBrowser,
        },
        {
          label: 'Frameboard on GitHub',
          click: () => void shell.openExternal(REPOSITORY_URL),
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** The words the menu and the notification share for an offer. */
export function offerLabel(offer: UpdateOffer): string {
  return offer.action === 'restart'
    ? `Restart to Update to ${offer.version}`
    : `Download Frameboard ${offer.version}`
}
