import type { BaseWindow, MenuItemConstructorOptions } from 'electron'

import { LINKS, releaseUrl } from './links'
import type { UpdateOffer } from './updates'

/** A sheet of the board page that the menu opens there. */
export type MenuSheet = 'settings' | 'shortcuts'

export interface MenuActions {
  newBoard: () => void
  openFolder: () => void
  showStart: () => void
  /** `picked` is the window the menu was used in, when the system names one. */
  openSheet: (
    sheet: MenuSheet,
    byKey: boolean,
    picked: BaseWindow | undefined,
  ) => void
  openPage: (url: string) => void
  installCaptureBrowser: () => void
  checkForUpdates: () => void
  showAbout: () => void
  takeUpdate: (offer: UpdateOffer) => void
}

export interface MenuState {
  platform: NodeJS.Platform
  version: string
  offer: UpdateOffer | null
  /** The window in use shows a board rather than the start card, which has no sheet to open. */
  onBoard: boolean
}

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' }

/** The app menu, leading Help with a newer version when one is downloaded or released. */
export function menuTemplate(
  { platform, version, offer, onBoard }: MenuState,
  actions: MenuActions,
): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin'
  const page = (label: string, url: string): MenuItemConstructorOptions => ({
    label,
    click: () => actions.openPage(url),
  })
  // A downloaded update takes the check's place, since another could find nothing to add.
  const check: MenuItemConstructorOptions[] =
    offer?.action === 'restart'
      ? []
      : [{ label: 'Check for Updates…', click: actions.checkForUpdates }]
  const about: MenuItemConstructorOptions = {
    label: 'About Frameboard',
    click: actions.showAbout,
  }
  const settings: MenuItemConstructorOptions = {
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    enabled: onBoard,
    click: (_item, picked, event) =>
      actions.openSheet(
        'settings',
        event.triggeredByAccelerator === true,
        picked,
      ),
  }
  return [
    ...(mac
      ? [
          {
            label: 'Frameboard',
            submenu: [
              about,
              ...check,
              SEPARATOR,
              settings,
              SEPARATOR,
              { role: 'services' as const },
              SEPARATOR,
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              SEPARATOR,
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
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
        SEPARATOR,
        ...(mac ? [] : [settings, SEPARATOR]),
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
              SEPARATOR,
            ]
          : []),
        page('Frameboard Help', LINKS.docs),
        {
          label: 'Keyboard Shortcuts',
          // The page binds it, and macOS would bind it here too, so only the others print it.
          ...(mac ? {} : { accelerator: '?', registerAccelerator: false }),
          enabled: onBoard,
          click: (_item, picked) =>
            actions.openSheet('shortcuts', false, picked),
        },
        page(`What's New in ${version}`, releaseUrl(version)),
        SEPARATOR,
        page('Report a Bug…', LINKS.bug),
        page('Request a Feature…', LINKS.feature),
        page('Frameboard on GitHub', LINKS.repository),
        SEPARATOR,
        {
          label: 'Install Capture Browser',
          click: actions.installCaptureBrowser,
        },
        ...(mac ? [] : [...check, about]),
      ],
    },
  ]
}

/** The words the menu and the notification share for an offer. */
export function offerLabel(offer: UpdateOffer): string {
  return offer.action === 'restart'
    ? `Restart to Update to ${offer.version}`
    : `Download Frameboard ${offer.version}`
}
