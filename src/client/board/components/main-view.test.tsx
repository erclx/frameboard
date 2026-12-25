import '../../styles.css'

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/client/components/ui/toast'
import { liveStore } from '@/client/live/store'
import { BoardWriteError } from '@/client/live/write'
import type {
  BoardComponentList,
  MainEditResult,
  MainFacts,
} from '@/shared/records/components'
import { bridgeIn, pinchIn } from '@/test/frame-bridge'

import { holdShown } from '../bridge/shown'
import { createModeStore, modeStore } from '../mode'
import { createSelectionStore } from '../selection'
import { enterMain } from './actions'
import type { EditMain } from './calls'
import { MainInspector, MainView } from './main-view'

const HASH = 'c'.repeat(64)
const MAIN = {
  project: 'site',
  name: 'fb-button',
  frame: 'site/home/settings',
}

const LIST: BoardComponentList = {
  project: 'site',
  components: [
    {
      name: 'fb-button',
      path: 'assets/components/fb-button.html',
      frames: ['site/home/checkout', 'site/home/settings'],
      components: [],
      orphaned: false,
      variants: [{ name: 'variant', values: ['primary', 'ghost'] }],
      slots: [''],
    },
  ],
}

const FACTS: MainFacts = {
  project: 'site',
  name: 'fb-button',
  path: 'assets/components/fb-button.html',
  hash: HASH,
  variants: [{ name: 'variant', values: ['primary', 'ghost'] }],
  slots: [''],
  elements: [
    {
      index: 7,
      tag: 'button',
      name: 'Button',
      text: null,
      style: { padding: '8px 12px' },
      part: null,
    },
    {
      index: 8,
      tag: 'slot',
      name: 'slot',
      text: 'Button',
      style: {},
      part: 'label',
    },
  ],
}

beforeEach(() => {
  act(() =>
    liveStore.setState({
      canWrite: true,
      framePort: 4000,
      frameHost: 'localhost',
    }),
  )
})

afterEach(() => {
  act(() => {
    liveStore.setState({
      canWrite: false,
      framePort: null,
      frameHost: null,
      reloads: {},
    })
    modeStore.setState({ narrow: false, hideUi: false, sheet: null })
  })
})

describe('MainView', () => {
  it('opens from Edit main on the copy’s main, under a breadcrumb back to its frame', async () => {
    const mode = createModeStore(1280)
    enterMain('site', 'fb-button', 'site/home/settings', {
      mode,
      selection: createSelectionStore(),
    })
    const main = mode.getState().main
    if (!main) throw new Error('No main view opened')

    render(<MainView main={main} load={async () => LIST} />)

    const crumb = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(crumb).toHaveTextContent('home / settings')
    expect(crumb).toHaveTextContent('fb-button')
  })

  it("draws each variant from the main's surface on the frame port", async () => {
    const { container } = render(
      <MainView main={MAIN} load={async () => LIST} />,
    )

    await screen.findByRole('button', { name: /follow every change/ })
    expect(container.querySelector('iframe')?.getAttribute('src')).toMatch(
      /^http:\/\/localhost:4000\/frames\/site\/assets\/components\/fb-button\.html\?main=1&/,
    )
  })

  it("keeps the main's page over the one an edit reloads, and none over another main's", () => {
    const { container, rerender } = render(
      <MainView main={MAIN} load={async () => LIST} />,
    )
    const before = container.querySelector('iframe')
    if (!before) throw new Error('The view draws no iframe')
    act(() => holdShown(before, 'c'.repeat(64)))

    act(() => liveStore.setState({ reloads: { 'site/home/settings': 1 } }))
    const [, still] = container.querySelectorAll('iframe')
    rerender(
      <MainView main={{ ...MAIN, name: 'fb-card' }} load={async () => LIST} />,
    )

    expect(still).toBe(before)
    expect(container.querySelectorAll('iframe')).toHaveLength(1)
  })

  it("keeps a pinch over the main's page from the browser", async () => {
    // The test page's own origin, so the page loads and the test reads into it.
    act(() =>
      liveStore.setState({
        framePort: Number(location.port),
        frameHost: location.hostname,
      }),
    )
    const { container } = render(
      <MainView main={MAIN} load={async () => LIST} />,
    )
    const page = container.querySelector('iframe')
    if (!page) throw new Error('The view draws no iframe')
    await new Promise((resolve) =>
      page.addEventListener('load', resolve, { once: true }),
    )
    await bridgeIn(page)

    expect(pinchIn(page)).toBe(true)
  })

  it('lists the frames its copies stand in from the follow line', async () => {
    const user = userEvent.setup()
    render(<MainView main={MAIN} load={async () => LIST} />)

    await user.click(
      await screen.findByRole('button', {
        name: 'Copies in 2 frames follow every change',
      }),
    )

    await waitFor(() =>
      expect(screen.getByText('home / checkout')).toBeVisible(),
    )
    expect(screen.getAllByText('home / settings')).toHaveLength(2)
  })

  it('returns to the frame on Done', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<MainView main={MAIN} load={async () => LIST} onDone={onDone} />)

    await user.click(screen.getByRole('button', { name: 'Done' }))

    expect(onDone).toHaveBeenCalledOnce()
  })

  it('returns to the frame from the breadcrumb', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<MainView main={MAIN} load={async () => LIST} onDone={onDone} />)

    await user.click(screen.getByRole('button', { name: 'home / settings' }))

    expect(onDone).toHaveBeenCalledOnce()
  })

  it('keeps Done inside a 360 pixel board, the breadcrumb giving way first', async () => {
    const { container } = render(
      <div style={{ position: 'relative', width: 360, height: 640 }}>
        <MainView main={MAIN} load={async () => LIST} />
      </div>,
    )
    await screen.findByRole('button', {
      name: /follow every change|in 2 frames/,
    })

    const board = container.firstElementChild?.getBoundingClientRect()
    const done = screen
      .getByRole('button', { name: 'Done' })
      .getBoundingClientRect()

    expect(board).toBeDefined()
    expect(done.right).toBeLessThanOrEqual(board?.right ?? 0)
    expect(done.width).toBeGreaterThan(40)
  })

  it('offers the editor while the inspector is off screen', async () => {
    const user = userEvent.setup()
    const onEditor = vi.fn()
    act(() => modeStore.setState({ narrow: true }))
    render(<MainView main={MAIN} load={async () => LIST} onEditor={onEditor} />)

    await user.click(screen.getByRole('button', { name: 'Editor' }))

    expect(onEditor).toHaveBeenCalledOnce()
  })

  it('offers no editor button beside a shown inspector', () => {
    act(() => modeStore.setState({ narrow: false, hideUi: false }))
    render(<MainView main={MAIN} load={async () => LIST} />)

    expect(screen.queryByRole('button', { name: 'Editor' })).toBeNull()
  })

  it('returns to the frame on Esc outside a field', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<MainView main={MAIN} load={async () => LIST} onDone={onDone} />)

    await user.keyboard('{Escape}')

    expect(onDone).toHaveBeenCalledOnce()
  })
})

describe('MainInspector', () => {
  function renderInspector(
    edit: (body: EditMain) => Promise<MainEditResult> = async (body) => ({
      project: body.project,
      name: body.name,
      index: body.index,
      hash: 'd'.repeat(64),
    }),
  ) {
    const load = vi.fn(async () => FACTS)
    render(
      <Toaster>
        <MainInspector main={MAIN} load={load} edit={edit} />
      </Toaster>,
    )
    return { load }
  }

  it("names the main's variants and slots", async () => {
    renderInspector()

    expect(await screen.findByText('variant: primary, ghost')).toBeVisible()
    expect(screen.getByText('text')).toBeVisible()
  })

  it("writes an inline style on the main's element at its hash, then reads the main again", async () => {
    const user = userEvent.setup()
    const edit = vi.fn(async (body: EditMain) => ({
      project: body.project,
      name: body.name,
      index: body.index,
      hash: 'd'.repeat(64),
    }))
    const { load } = renderInspector(edit)
    const radius = await screen.findByLabelText('Radius')

    await user.type(radius, '8px{Enter}')

    expect(edit).toHaveBeenCalledWith({
      project: 'site',
      name: 'fb-button',
      index: 7,
      hash: HASH,
      change: { kind: 'style', property: 'border-radius', value: '8px' },
    })
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  })

  it('writes the text of the element picked from the element menu', async () => {
    const user = userEvent.setup()
    const edit = vi.fn(async (body: EditMain) => ({
      project: body.project,
      name: body.name,
      index: body.index,
      hash: 'd'.repeat(64),
    }))
    renderInspector(edit)

    await user.click(
      await screen.findByRole('button', { name: 'Element to edit' }),
    )
    await user.click(await screen.findByRole('menuitemradio', { name: 'slot' }))
    const text = await screen.findByLabelText('Text')
    await user.clear(text)
    await user.type(text, 'Go{Enter}')

    expect(edit).toHaveBeenCalledWith(
      expect.objectContaining({
        index: 8,
        change: { kind: 'text', value: 'Go' },
      }),
    )
  })

  it('names the element as a part its copies can restyle', async () => {
    const user = userEvent.setup()
    const edit = vi.fn(async (body: EditMain) => ({
      project: body.project,
      name: body.name,
      index: body.index,
      hash: 'd'.repeat(64),
    }))
    renderInspector(edit)
    const part = await screen.findByLabelText('Part')
    expect(part).toHaveAccessibleDescription(
      'Names it in each copy’s Properties, to restyle one copy alone.',
    )

    await user.type(part, 'label{Enter}')

    expect(edit).toHaveBeenCalledExactlyOnceWith({
      project: 'site',
      name: 'fb-button',
      index: 7,
      hash: HASH,
      change: { kind: 'part', value: 'label' },
    })
  })

  it('shows the part an element names', async () => {
    const user = userEvent.setup()
    renderInspector()

    await user.click(
      await screen.findByRole('button', { name: 'Element to edit' }),
    )
    await user.click(await screen.findByRole('menuitemradio', { name: 'slot' }))

    expect(await screen.findByLabelText('Part')).toHaveValue('label')
  })

  it('keeps a refused write in view until dismissed', async () => {
    const user = userEvent.setup()
    renderInspector(async () => {
      throw new BoardWriteError(
        'stale-address',
        'fb-button.html changed after this edit was made, so nothing was written',
      )
    })
    const radius = await screen.findByLabelText('Radius')

    await user.type(radius, '8px{Enter}')

    expect(await screen.findByText('fb-button not saved')).toBeVisible()
  })
})
