import '../../styles.css'

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { liveStore } from '@/client/live/store'
import type { CopyFacts } from '@/shared/records/components'
import { contrastOnPage } from '@/test/contrast'

import type { ElementKey } from '../selection'
import { PropertiesSection } from './properties'

const HASH = 'c'.repeat(64)
const SAVE: ElementKey = { frame: 'site/home/settings', index: 5, hash: HASH }

function facts(overrides: Partial<CopyFacts> = {}): CopyFacts {
  return {
    ref: SAVE.frame,
    hash: HASH,
    index: SAVE.index,
    name: 'fb-button',
    main: true,
    variants: [{ name: 'variant', values: ['primary', 'ghost', 'link'] }],
    values: { variant: 'primary' },
    slots: [{ name: '', index: SAVE.index, text: 'Save changes' }],
    parts: [],
    ...overrides,
  }
}

function renderSection(copy: CopyFacts = facts()) {
  const write = vi.fn(async () => true)
  const editMain = vi.fn()
  render(
    <PropertiesSection
      page="site/home"
      element={SAVE}
      load={async () => copy}
      write={write}
      editMain={editMain}
    />,
  )
  return { write, editMain }
}

beforeEach(() => {
  act(() => liveStore.setState({ canWrite: true }))
})

afterEach(() => {
  act(() => liveStore.setState({ canWrite: false }))
})

describe('PropertiesSection', () => {
  it('draws a variant of three values as segments, checking the one the copy sets', async () => {
    renderSection()

    const group = await screen.findByRole('radiogroup', { name: 'variant' })
    expect(group).toBeVisible()
    expect(screen.getByRole('radio', { name: 'primary' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'link' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it("writes a picked segment as the copy's attribute", async () => {
    const user = userEvent.setup()
    const { write } = renderSection()

    await user.click(await screen.findByRole('radio', { name: 'ghost' }))

    expect(write).toHaveBeenCalledWith(SAVE, {
      kind: 'attribute',
      name: 'variant',
      value: 'ghost',
    })
    expect(screen.getByRole('radio', { name: 'ghost' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it("puts the copy's own value back when the write is refused", async () => {
    const user = userEvent.setup()
    render(
      <PropertiesSection
        page="site/home"
        element={SAVE}
        load={async () => facts()}
        write={async () => false}
        editMain={() => {}}
      />,
    )

    await user.click(await screen.findByRole('radio', { name: 'ghost' }))

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'primary' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    )
    expect(screen.getByRole('radio', { name: 'ghost' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('checks the old value again when an undo follows a settled pick', async () => {
    const user = userEvent.setup()
    const section = (value: string, hash: string) => (
      <PropertiesSection
        page="site/home"
        element={{ ...SAVE, hash }}
        load={async () => facts({ hash, values: { variant: value } })}
        write={async () => true}
        editMain={() => {}}
      />
    )
    const { rerender } = render(section('primary', HASH))
    await user.click(await screen.findByRole('radio', { name: 'ghost' }))
    rerender(section('ghost', 'd'.repeat(64)))
    // The read lands in a promise, and the segment already shows ghost before it does.
    await act(async () => {})

    // A third hash, so only the copy's value can drop the pick here.
    rerender(section('primary', 'e'.repeat(64)))

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'primary' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    )
    expect(screen.getByRole('radio', { name: 'ghost' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('drops a pick undone before the copy was ever read with it', async () => {
    const user = userEvent.setup()
    const read = async () => facts()
    const unanswered = () => new Promise<CopyFacts>(() => {})
    const section = (hash: string, load: () => Promise<CopyFacts>) => (
      <PropertiesSection
        page="site/home"
        element={{ ...SAVE, hash }}
        load={load}
        write={async () => true}
        editMain={() => {}}
      />
    )
    const { rerender } = render(section(HASH, read))
    await user.click(await screen.findByRole('radio', { name: 'ghost' }))
    rerender(section('d'.repeat(64), unanswered))

    rerender(section(HASH, read))

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'primary' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    )
    expect(screen.getByRole('radio', { name: 'ghost' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('steps the segments with the arrow keys', async () => {
    const user = userEvent.setup()
    const { write } = renderSection()
    await user.click(await screen.findByRole('radio', { name: 'primary' }))

    await user.keyboard('{ArrowRight}')

    expect(write).toHaveBeenLastCalledWith(SAVE, {
      kind: 'attribute',
      name: 'variant',
      value: 'ghost',
    })
    expect(screen.getByRole('radio', { name: 'ghost' })).toHaveFocus()
  })

  it('draws a variant of four values as a menu rather than segments', async () => {
    renderSection(
      facts({
        variants: [{ name: 'tone', values: ['a', 'b', 'c', 'd'] }],
        values: { tone: 'c' },
      }),
    )

    const menu = await screen.findByRole('button', { name: 'tone' })
    expect(menu).toHaveTextContent('c')
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('writes slot text through the edit route on Enter', async () => {
    const user = userEvent.setup()
    const { write } = renderSection()
    const field = await screen.findByLabelText('Text')

    await user.clear(field)
    await user.type(field, 'Save all{Enter}')

    expect(write).toHaveBeenCalledWith(SAVE, {
      kind: 'text',
      value: 'Save all',
    })
  })

  it("writes a named slot's text on the element holding it", async () => {
    const user = userEvent.setup()
    const { write } = renderSection(
      facts({ slots: [{ name: 'hint', index: 6, text: 'Optional' }] }),
    )
    const field = await screen.findByLabelText('hint')

    await user.clear(field)
    await user.type(field, 'Required{Enter}')

    expect(write).toHaveBeenCalledWith(
      { ...SAVE, index: 6 },
      { kind: 'text', value: 'Required' },
    )
  })

  it('opens the main view on the copy’s main from Edit main', async () => {
    const user = userEvent.setup()
    const { editMain } = renderSection()

    await user.click(await screen.findByRole('button', { name: 'Edit main' }))

    expect(editMain).toHaveBeenCalledWith(
      'site',
      'fb-button',
      'site/home/settings',
    )
  })

  it('names a missing main and offers nothing to set', async () => {
    renderSection(
      facts({
        name: 'fb-gone',
        main: false,
        variants: [],
        values: {},
        slots: [],
      }),
    )

    expect(await screen.findByText(/No main at/)).toHaveTextContent(
      'assets/components/fb-gone.html',
    )
    expect(screen.queryByRole('button', { name: 'Edit main' })).toBeNull()
  })

  it('sets nothing from a read-only tab', async () => {
    act(() => liveStore.setState({ canWrite: false }))
    renderSection()

    expect(await screen.findByRole('radio', { name: 'ghost' })).toBeDisabled()
    expect(screen.getByLabelText('Text')).toBeDisabled()
  })

  describe.each(['light', 'dark'])('in the %s theme', (theme) => {
    beforeEach(() => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    })

    afterEach(() => {
      document.documentElement.classList.remove('dark')
    })

    it('reads an unchecked segment at 4.5:1 or better', async () => {
      renderSection()

      expect(
        contrastOnPage(await screen.findByRole('radio', { name: 'ghost' })),
      ).toBeGreaterThanOrEqual(4.5)
    })
  })
})
