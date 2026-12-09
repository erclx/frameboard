import { Menu, type MenuItemConstructorOptions, shell } from 'electron'

import type { NewRelease } from './release-check'

const REPOSITORY_URL = 'https://github.com/erclx/frameboard'

export interface MenuActions {
  newBoard: () => void
  openFolder: () => void
  showStart: () => void
  installCaptureBrowser: () => void
}

/** The app menu, carrying a link to a newer release when the daily check found one. */
export function setAppMenu(
  actions: MenuActions,
  release: NewRelease | null,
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
        ...(release
          ? [
              {
                label: `Download Frameboard ${release.version}`,
                click: () => void shell.openExternal(release.url),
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
