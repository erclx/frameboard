// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StartBoard } from '../main'
import type { OpenResult, StartBridge } from './preload'

const page = readFileSync(join(import.meta.dirname, 'index.html'), 'utf8')
const body = /<body>([\s\S]*)<\/body>/.exec(page)?.[1] ?? ''

/** An open the test answers by hand, so it can read the card while the open waits. */
function pending(): {
  promise: Promise<OpenResult>
  answer: (result: OpenResult) => Promise<void>
} {
  let resolve: (result: OpenResult) => void = () => {}
  const promise = new Promise<OpenResult>((done) => {
    resolve = done
  })
  return {
    promise,
    answer: async (result) => {
      resolve(result)
      await settle()
    },
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

function board(overrides: Partial<StartBoard> = {}): StartBoard {
  return {
    name: 'alpha',
    folder: '/boards/alpha',
    root: '/boards/alpha',
    running: false,
    ...overrides,
  } as StartBoard
}

function bridge(overrides: Partial<StartBridge> = {}): StartBridge {
  return {
    recentBoards: () => Promise.resolve([]),
    firstLaunch: () => Promise.resolve(false),
    openRecent: () => Promise.resolve({ ok: true }),
    openFolder: () => Promise.resolve({ ok: true }),
    newBoard: () => Promise.resolve({ ok: true }),
    openNamed: () => Promise.resolve({ ok: true }),
    ...overrides,
  }
}

async function load(start: StartBridge): Promise<void> {
  window.frameboard = start
  await import('./start')
  await settle()
}

function button(id: string): HTMLButtonElement {
  return document.getElementById(id) as HTMLButtonElement
}

const status = () => document.getElementById('status') as HTMLElement

beforeEach(() => {
  vi.resetModules()
  document.body.innerHTML = body
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('an open from the start card', () => {
  it('says it waits in the pressed button and disables both actions', async () => {
    const open = pending()
    await load(bridge({ openFolder: () => open.promise }))

    button('open-folder').click()

    expect(button('open-folder').textContent).toContain('Choosing…')
    expect(button('open-folder').disabled).toBe(true)
    expect(button('new-board').disabled).toBe(true)
    expect(button('new-board').textContent).toContain('New board…')
  })

  it('still tells a screen reader what it waits on, without showing it', async () => {
    const open = pending()
    await load(bridge({ openFolder: () => open.promise }))

    button('open-folder').click()

    expect(status().textContent).toBe('Choosing a folder')
    expect(status().classList.contains('failed')).toBe(false)
  })

  it('restores both buttons when the picker is cancelled', async () => {
    const open = pending()
    await load(bridge({ newBoard: () => open.promise }))
    button('new-board').click()

    await open.answer({ ok: false, reason: 'cancelled' })

    expect(button('new-board').textContent?.trim()).toBe('New board…')
    expect(button('new-board').disabled).toBe(false)
    expect(button('open-folder').disabled).toBe(false)
    expect(status().textContent).toBe('')
  })

  it('shows a failure in the status row and restores the buttons', async () => {
    const open = pending()
    await load(bridge({ openFolder: () => open.promise }))
    button('open-folder').click()

    await open.answer({ ok: false, reason: 'failed', message: 'No access' })

    expect(status().textContent).toBe('No access')
    expect(status().classList.contains('failed')).toBe(true)
    expect(button('open-folder').textContent?.trim()).toBe('Open folder…')
    expect(button('open-folder').disabled).toBe(false)
  })

  it('takes no second open while one waits', async () => {
    const open = pending()
    const openFolder = vi.fn(() => open.promise)
    await load(bridge({ openFolder }))
    button('open-folder').click()

    button('open-folder').click()

    expect(openFolder).toHaveBeenCalledTimes(1)
  })
})

describe('a recent board row', () => {
  it('says Opening in place of its path while it opens', async () => {
    const open = pending()
    await load(
      bridge({
        recentBoards: () => Promise.resolve([board()]),
        openRecent: () => open.promise,
      }),
    )
    const row = document.querySelector<HTMLButtonElement>('.row')
    row?.click()

    expect(row?.querySelector('.path')?.textContent).toBe('Opening…')
    expect(row?.disabled).toBe(true)
  })

  it('shows its path again when the open fails', async () => {
    const open = pending()
    await load(
      bridge({
        recentBoards: () => Promise.resolve([board()]),
        openRecent: () => open.promise,
      }),
    )
    const row = document.querySelector<HTMLButtonElement>('.row')
    row?.click()

    await open.answer({ ok: false, reason: 'failed', message: 'Gone' })

    expect(row?.querySelector('.path')?.textContent).toBe('/boards/alpha')
    expect(row?.disabled).toBe(false)
  })
})

describe('the board folder name form', () => {
  it('says Creating in its submit while the board is made', async () => {
    const open = pending()
    await load(
      bridge({
        openFolder: () =>
          Promise.resolve({ ok: false, reason: 'populated', folder: '/docs' }),
        openNamed: () => open.promise,
      }),
    )
    button('open-folder').click()
    await settle()
    const submit = document.querySelector<HTMLButtonElement>(
      '#name-form button[type="submit"]',
    )

    submit?.click()

    expect(submit?.textContent).toContain('Creating…')
    expect(submit?.disabled).toBe(true)
  })
})

describe('the first launch', () => {
  it('carries one hint and no capture browser prompt', async () => {
    await load(bridge({ firstLaunch: () => Promise.resolve(true) }))

    expect(document.querySelectorAll('#first-launch .hint')).toHaveLength(1)
    expect(document.getElementById('install-browser')).toBeNull()
  })
})
