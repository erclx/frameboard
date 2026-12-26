import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { wireCopyCommands } from './copy-command'

function renderCommand(): HTMLElement {
  // canon-allow-embedded: the command bar the copy wiring runs against, kept beside the test
  document.body.innerHTML = `
    <div data-copy>
      <code>npx frameboard serve</code>
      <button type="button" aria-label="Copy the command" hidden>
        <span data-copy-key></span>
      </button>
      <span role="status"></span>
    </div>`
  return document.body
}

function copyButton(name = 'Copy the command'): HTMLElement {
  return screen.getByRole('button', { name })
}

function selectInCommand(start: number, end: number): void {
  const text = screen.getByText('npx frameboard serve').firstChild
  if (!text) throw new Error('the command holds no text')
  window.getSelection()?.setBaseAndExtent(text, start, text, end)
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
}

afterEach(() => {
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('wireCopyCommands', () => {
  it('shows the copy button once scripts run', () => {
    wireCopyCommands(renderCommand())

    expect(copyButton()).toBeVisible()
  })

  it('copies the command and confirms it', async () => {
    const written: string[] = []
    const user = userEvent.setup()
    stubClipboard(async (text) => {
      written.push(text)
    })
    wireCopyCommands(renderCommand())

    await user.click(copyButton())

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible()
    expect(written).toEqual(['npx frameboard serve'])
    expect(screen.getByRole('status')).toHaveTextContent('Command copied')
  })

  it('copies once on a press anywhere on the bar', async () => {
    const written: string[] = []
    const user = userEvent.setup()
    stubClipboard(async (text) => {
      written.push(text)
    })
    wireCopyCommands(renderCommand())

    await user.click(screen.getByText('npx frameboard serve'))

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible()
    expect(written).toEqual(['npx frameboard serve'])
  })

  // A real click event, since userEvent collapses the selection a drag left.
  it('leaves text a drag selected alone', async () => {
    const written: string[] = []
    stubClipboard(async (text) => {
      written.push(text)
    })
    wireCopyCommands(renderCommand())
    selectInCommand(4, 14)

    screen.getByText('npx frameboard serve').click()
    await Promise.resolve()

    expect(written).toEqual([])
    expect(window.getSelection()?.toString()).toBe('frameboard')
  })

  it('copies on a press over text that was selected before it', async () => {
    const written: string[] = []
    stubClipboard(async (text) => {
      written.push(text)
    })
    wireCopyCommands(renderCommand())
    selectInCommand(4, 14)
    const words = screen.getByText('npx frameboard serve')

    words.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    words.click()
    await Promise.resolve()

    expect(written).toEqual(['npx frameboard serve'])
  })

  it('copies from the button while part of the command is selected', async () => {
    const written: string[] = []
    stubClipboard(async (text) => {
      written.push(text)
    })
    wireCopyCommands(renderCommand())
    selectInCommand(4, 14)

    copyButton().click()
    await Promise.resolve()

    expect(written).toEqual(['npx frameboard serve'])
  })

  it('selects the command for a manual copy when the clipboard refuses', async () => {
    const user = userEvent.setup()
    stubClipboard(() => Promise.reject(new Error('denied')))
    wireCopyCommands(renderCommand())

    await user.click(copyButton())

    expect(
      await screen.findByRole('button', { name: 'Press Ctrl+C' }),
    ).toHaveTextContent('Press Ctrl+C')
    expect(window.getSelection()?.toString()).toBe('npx frameboard serve')
  })

  it('names the macOS copy key when the clipboard refuses on a Mac', async () => {
    const user = userEvent.setup()
    stubClipboard(() => Promise.reject(new Error('denied')))
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    wireCopyCommands(renderCommand())

    await user.click(copyButton())

    expect(
      await screen.findByRole('button', { name: 'Press Cmd+C' }),
    ).toBeVisible()
  })

  it('puts the button back after two seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stubClipboard(async () => {})
    wireCopyCommands(renderCommand())

    // A real click event, since userEvent waits on timers this test fakes.
    copyButton().click()
    await vi.advanceTimersByTimeAsync(0)
    expect(copyButton('Copied')).toBeVisible()
    await vi.advanceTimersByTimeAsync(2000)

    expect(copyButton()).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('')
  })
})
