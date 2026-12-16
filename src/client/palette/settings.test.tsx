import '../styles.css'

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import {
  characterKeysOn,
  setCharacterKeys,
} from '@/client/actions/character-keys'
import { bindKeys } from '@/client/actions/registry'
import { desktopStore } from '@/client/servers/desktop'
import { chooseTheme, themeStore } from '@/client/theme/store'
import type { DesktopState, UpdateState } from '@/shared/desktop-pick'
import { PUBLISHED_META } from '@/shared/publish'
import { version } from '@/shared/version'
import { contrastOnPage, fillContrastOnPage } from '@/test/contrast'
import { ringFocused } from '@/test/focus-ring'
import { contrastHovered } from '@/test/hover-contrast'

import { registerPaletteActions } from './actions'
import { openOverlay } from './overlay'
import { type SettingsProps, SettingsSheet } from './settings'
import { ShortcutsSheet } from './shortcuts'

const cleanups: (() => void)[] = []

const NOW = new Date(2026, 11, 16, 10, 0)
const THIS_MORNING = new Date(2026, 11, 16, 9, 12).toISOString()

/** What the app says of itself, as a copy that installs updates and is current. */
function desktop(
  update: Partial<UpdateState> = {},
  rest: Partial<DesktopState> = {},
): DesktopState {
  return {
    version: '0.73.0',
    update: {
      mode: 'auto',
      automatic: true,
      known: { status: 'current' },
      checking: false,
      failed: false,
      checkedAt: THIS_MORNING,
      ...update,
    },
    captureBrowser: 'installed',
    ...rest,
  }
}

async function openSheet(
  state: DesktopState | null = null,
  props: Partial<SettingsProps> = {},
) {
  const ask = vi.fn()
  const go = vi.fn()
  desktopStore.setState({ state })
  render(<SettingsSheet ask={ask} go={go} now={() => NOW} {...props} />)
  act(() => openOverlay('settings'))
  await screen.findByRole('dialog', { name: 'Settings' })
  return { ask, go }
}

const button = (name: string | RegExp) => screen.queryByRole('button', { name })
/** The version row's line, the first of the two the app answers in. */
const versionLine = () => screen.getAllByRole('status')[0]
const toggle = (name: string) => screen.getByRole('switch', { name })

afterEach(() => {
  act(() => {
    openOverlay(null)
    desktopStore.setState({ state: null })
    chooseTheme('system')
    setCharacterKeys(true)
  })
  while (cleanups.length > 0) cleanups.pop()?.()
})

describe('the settings sheet in a copy that installs updates', () => {
  it('shows its version, when it checked, and the updates and capture browser rows', async () => {
    await openSheet(desktop())

    expect(screen.getByText('Version 0.73.0')).toBeInTheDocument()
    expect(versionLine()).toHaveTextContent(
      /^Up to date\. Checked today at 0?9:12/,
    )
    expect(toggle('Automatic updates')).toBeChecked()
    expect(button('Reinstall capture browser')).toBeInTheDocument()
  })

  it('names the day of a check made before today', async () => {
    await openSheet(
      desktop({ checkedAt: new Date(2026, 11, 14, 9, 12).toISOString() }),
    )

    expect(versionLine()).toHaveTextContent(/Checked on .*14.* at /)
  })

  it('asks the app for a check', async () => {
    const { ask } = await openSheet(desktop())

    await userEvent.click(button('Check for updates')!)

    expect(ask).toHaveBeenCalledWith('update/check')
  })

  it('asks nothing more while a check is out', async () => {
    const { ask } = await openSheet(desktop({ checking: true }))

    await userEvent.click(button('Check for updates')!)

    expect(versionLine()).toHaveTextContent('Checking for updates')
    expect(ask).not.toHaveBeenCalled()
  })

  it.each([
    [
      'not checked yet',
      desktop({ known: null, checkedAt: null }),
      'Not checked yet',
      'Check for updates',
    ],
    [
      'downloading',
      desktop({ known: { status: 'downloading', version: '0.74.0' } }),
      'Downloading version 0.74.0',
      'Check for updates',
    ],
    [
      'failed',
      desktop({ failed: true }),
      'Could not reach GitHub. Check your connection and try again.',
      'Try again',
    ],
    [
      'ready',
      desktop({ known: { status: 'ready', version: '0.74.0' } }),
      'Version 0.74.0 is ready to install',
      'Restart to update',
    ],
  ])('says it is %s', async (_state, state, line, action) => {
    await openSheet(state)

    expect(versionLine()).toHaveTextContent(line)
    expect(button(action)).toBeInTheDocument()
  })

  it('asks the app to restart into a downloaded update', async () => {
    const { ask } = await openSheet(
      desktop({ known: { status: 'ready', version: '0.74.0' } }),
    )

    await userEvent.click(button('Restart to update')!)

    expect(ask).toHaveBeenCalledWith('update/restart')
  })

  it.each([
    [true, 'updates/off'],
    [false, 'updates/on'],
  ])('turns automatic updates over from %s', async (automatic, request) => {
    const { ask } = await openSheet(desktop({ automatic }))

    await userEvent.click(toggle('Automatic updates'))

    expect(ask).toHaveBeenCalledWith(request)
  })

  it('keeps focus on the one button as a check answers', async () => {
    await openSheet(desktop({ known: null, checkedAt: null }))
    await userEvent.click(button('Check for updates')!)

    act(() =>
      desktopStore.setState({
        state: desktop({ known: { status: 'ready', version: '0.74.0' } }),
      }),
    )

    expect(button('Restart to update')).toHaveFocus()
  })
})

describe('the settings sheet in a copy that links updates', () => {
  it('opens the download page of a newer version', async () => {
    const url = 'https://github.com/erclx/frameboard/releases/tag/v0.74.0'
    const { go } = await openSheet(
      desktop({
        mode: 'link',
        known: { status: 'available', version: '0.74.0', url },
      }),
    )

    await userEvent.click(button('Open download page')!)

    expect(versionLine()).toHaveTextContent('Version 0.74.0 is out')
    expect(go).toHaveBeenCalledWith(url)
  })

  it('names its switch for the telling it does', async () => {
    await openSheet(desktop({ mode: 'link' }))

    expect(toggle('Tell me about updates')).toHaveAccessibleDescription(
      'Checks once a day. You install the download yourself.',
    )
  })
})

describe('updates turned off by the environment', () => {
  it('says so, offers no check, and disables the switch with its reason', async () => {
    const { ask } = await openSheet(
      desktop({ mode: 'off', known: null, checkedAt: null }),
    )
    const off = toggle('Automatic updates')

    await userEvent.click(off)

    expect(versionLine()).toHaveTextContent('Updates are turned off')
    expect(button('Check for updates')).toBeNull()
    expect(off).toHaveAttribute('aria-disabled', 'true')
    expect(off).not.toBeChecked()
    expect(off).toHaveAccessibleDescription(/FRAMEBOARD_UPDATES/)
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('the capture browser row', () => {
  it('installs a missing browser', async () => {
    const { ask } = await openSheet(desktop({}, { captureBrowser: 'missing' }))

    await userEvent.click(button('Install capture browser')!)

    expect(ask).toHaveBeenCalledWith('capture-browser/install')
  })

  it('asks nothing more while one installs', async () => {
    const { ask } = await openSheet(
      desktop({}, { captureBrowser: 'installing' }),
    )

    await userEvent.click(button('Install capture browser')!)

    expect(screen.getByText(/Installing/)).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('the settings sheet in a browser tab', () => {
  it('names the command that updates it and no row an app alone can use', async () => {
    await openSheet()

    expect(screen.getByText(`Version ${version}`)).toBeInTheDocument()
    expect(screen.getByText(/npx frameboard@latest serve/)).toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(button(/updates|install/i)).toBeNull()
  })

  it('leaves the version out of a published copy, which its reader cannot update', async () => {
    const meta = document.createElement('meta')
    meta.name = PUBLISHED_META
    document.head.append(meta)
    cleanups.push(() => meta.remove())

    await openSheet()

    expect(screen.queryByText(/^Version/)).toBeNull()
    expect(screen.getByRole('radio', { name: 'System' })).toBeInTheDocument()
  })
})

describe('the choices every copy has', () => {
  it('switches the theme by press and by arrow key', async () => {
    await openSheet()

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }))
    const pressed = themeStore.getState().choice
    await userEvent.keyboard('{ArrowRight}')

    expect([pressed, themeStore.getState().choice]).toEqual(['light', 'dark'])
  })

  it('turns single-key shortcuts off', async () => {
    await openSheet()

    await userEvent.click(toggle('Single-key shortcuts'))

    expect(characterKeysOn()).toBe(false)
  })

  it('opens the list of keys in its place', async () => {
    render(
      <Router hook={memoryLocation({ path: '/' }).hook}>
        <ShortcutsSheet />
      </Router>,
    )
    await openSheet()

    await userEvent.click(button('Open list')!)

    expect(
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull(),
    )
  })
})

describe('opening and closing', () => {
  it('opens on Cmd or Ctrl and the comma key', async () => {
    cleanups.push(registerPaletteActions(), bindKeys(window))
    render(<SettingsSheet />)
    const mod = /Mac/.test(navigator.platform) ? 'Meta' : 'Control'

    await userEvent.keyboard(`{${mod}>},{/${mod}}`)

    expect(
      await screen.findByRole('dialog', { name: 'Settings' }),
    ).toBeInTheDocument()
  })

  it('gives focus back where it was on Esc', async () => {
    render(<button type="button">Before</button>)
    button('Before')!.focus()
    await openSheet()

    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(button('Before')).toHaveFocus())
  })

  it('gives focus back where it was once the list of keys it opened closes', async () => {
    render(
      <Router hook={memoryLocation({ path: '/' }).hook}>
        <button type="button">Before</button>
        <ShortcutsSheet />
      </Router>,
    )
    button('Before')!.focus()
    await openSheet()
    await userEvent.click(button('Open list')!)
    await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))

    await userEvent.keyboard('{Escape}')

    await waitFor(() => expect(button('Before')).toHaveFocus())
  })

  it('fits a short window, scrolling its rows', async () => {
    await openSheet(desktop())

    expect(
      screen.getByRole('dialog').getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(window.innerHeight)
  })
})

describe.each(['light', 'dark'] as const)('its controls in %s', (theme) => {
  async function openThemed() {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    cleanups.push(() => document.documentElement.classList.remove('dark'))
    setCharacterKeys(false)
    await openSheet(desktop({ automatic: false }))
    await act(() =>
      Promise.all(document.getAnimations().map((each) => each.finished)),
    )
  }

  it('reads every line at 4.5 to 1', async () => {
    await openThemed()

    const lines = [
      ...screen.getByRole('dialog').querySelectorAll('p, h2, h3, label'),
    ].filter((line) => line.textContent)

    expect(
      lines
        .filter((line) => contrastOnPage(line) < 4.5)
        .map((l) => l.textContent),
    ).toEqual([])
  })

  it('sets an off switch apart from the sheet at 3 to 1', async () => {
    await openThemed()

    expect(
      fillContrastOnPage(toggle('Automatic updates')),
    ).toBeGreaterThanOrEqual(3)
  })

  it('rings a focused switch at 3 to 1', async () => {
    await openThemed()

    expect(
      await ringFocused(toggle('Automatic updates')),
    ).toBeGreaterThanOrEqual(3)
  })

  it('reads a hovered theme at 4.5 to 1', async () => {
    await openThemed()

    expect(
      await contrastHovered(screen.getByText('Dark')),
    ).toBeGreaterThanOrEqual(4.5)
  })
})
