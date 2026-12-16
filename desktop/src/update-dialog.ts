import type { MessageBoxOptions } from 'electron'

import type { UpdateAnswer, UpdateOffer } from './updates'

/** A check's answer as the dialog that shows it. */
export interface UpdateDialog {
  options: MessageBoxOptions
  /** What its first button does, null for one that only closes it. */
  press: UpdateOffer | 'retry' | null
}

/** Words every answer a person's own check can get, so none stays silent. */
export function updateDialog(
  answer: UpdateAnswer,
  running: string,
): UpdateDialog {
  switch (answer.status) {
    case 'current':
      return told(
        'Frameboard is up to date',
        `You have ${running}, the latest version.`,
      )
    case 'downloading':
      return told(
        `Frameboard ${answer.version} is downloading`,
        'It installs when you quit, and Help offers a restart once it is ready.',
      )
    case 'ready':
      return offered(
        `Frameboard ${answer.version} is ready to install`,
        'Restart now, or let it install when you quit.',
        'Restart to update',
        'Later',
        { action: 'restart', version: answer.version },
      )
    case 'available':
      return offered(
        `Frameboard ${answer.version} is out`,
        `You have ${running}. Download the new version from its release page.`,
        'Open download page',
        'Later',
        { action: 'download', version: answer.version, url: answer.url },
      )
    case 'failed':
      return offered(
        'Could not check for updates',
        'Frameboard could not reach GitHub. Check your connection and try again.',
        'Try again',
        'Close',
        'retry',
      )
    case 'off':
      return told(
        'Updates are turned off',
        'The app started with FRAMEBOARD_UPDATES=off. Start it without that to check.',
      )
  }
}

function told(message: string, detail: string): UpdateDialog {
  return {
    options: { type: 'info', message, detail, buttons: ['OK'] },
    press: null,
  }
}

function offered(
  message: string,
  detail: string,
  first: string,
  close: string,
  press: UpdateOffer | 'retry',
): UpdateDialog {
  return {
    options: {
      type: press === 'retry' ? 'warning' : 'info',
      message,
      detail,
      buttons: [first, close],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    },
    press,
  }
}
