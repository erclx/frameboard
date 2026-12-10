import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/client/components/ui/tooltip'
import { createLiveStore, liveStore, receiveBoard } from '@/client/live/store'
import type { CopyFacts } from '@/shared/records/components'
import type { ElementTree, TreeElement } from '@/shared/records/elements'
import { boardOf, frameOf, pageOf } from '@/test/board'
import { BRIDGE } from '@/test/frame-bridge'

import { trees } from '../element/tree'
import { clear, selectElements, selectionStore } from '../selection'
import { InspectorPanel } from './panel'
import { inspectorTabStore } from './tab-store'

describe('the inspector of a view-only tab', () => {
  afterEach(() => act(() => liveStore.setState(createLiveStore().getState())))

  it('carries the Edit button on its View only line where the server offers it', () => {
    act(() =>
      liveStore.setState({
        connected: true,
        accessKnown: true,
        canWrite: false,
        editButton: true,
      }),
    )

    render(
      <TooltipProvider>
        <InspectorPanel />
      </TooltipProvider>,
    )

    expect(screen.getByText('View only')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Edit this board' }),
    ).toBeVisible()
  })
})

describe('the inspector of an element', () => {
  const HASH = 'c'.repeat(64)
  /** The hero's hash once a part write added a sheet ahead of its copies. */
  const MOVED = 'd'.repeat(64)
  const HERO = frameOf('hero', {
    kit: 'sketch',
    box: { x: 0, y: 0, width: 400, height: 300 },
  })
  let layer: HTMLElement | undefined
  let sent: unknown[]
  /** What the server answers for any copy, none by default. */
  let copies: CopyFacts[]

  /** A row of the hero's tree, as the server lists it. */
  function row(index: number, step?: number): TreeElement {
    return {
      index,
      parent: null,
      tag: 'a',
      name: 'a',
      textOnly: true,
      layout: 'block',
      round: false,
      placed: false,
      ...(step === undefined
        ? {}
        : {
            step: {
              number: step,
              effect: 'fade',
              start: 'click',
              durationMs: 400,
              delayMs: 0,
              plays: false,
            },
          }),
    }
  }

  /** Shows the hero holding `body` with its elements at `selected` selected, 3 the first past html, head, and body. */
  async function mount(
    body: string,
    elements: TreeElement[],
    selected: readonly number[] = [3],
  ) {
    const tree: ElementTree = { ref: HERO.ref, hash: HASH, body: 2, elements }
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('/api/frames/elements')) {
          return Response.json({ ok: true, data: tree })
        }
        if (url.includes('/api/frames/edit')) {
          sent.push(JSON.parse(String(init?.body)))
          return Response.json({
            ok: true,
            data: { ref: HERO.ref, index: 3, hash: HASH, from: HASH },
          })
        }
        if (url.includes('/api/components/part')) {
          return Response.json({
            ok: true,
            data: { ref: HERO.ref, index: 4, hash: MOVED },
          })
        }
        const [facts] = copies
        if (url.includes('/api/components/copy') && facts) {
          return Response.json({ ok: true, data: facts })
        }
        return Response.json({ ok: false })
      },
    )
    layer = document.createElement('div')
    layer.dataset.frame = HERO.ref
    const iframe = document.createElement('iframe')
    const loaded = new Promise((resolve) =>
      iframe.addEventListener('load', resolve, { once: true }),
    )
    iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}"></style>${BRIDGE}</head><body>${body}</body></html>`
    layer.append(iframe)
    document.body.append(layer)
    await loaded
    act(() =>
      selectElements(
        selectionStore,
        'studio/home',
        selected.map((index) => ({ frame: HERO.ref, index, hash: HASH })),
      ),
    )
    render(
      <TooltipProvider>
        <InspectorPanel />
      </TooltipProvider>,
    )
  }

  beforeEach(() => {
    sent = []
    copies = []
    const board = boardOf(pageOf([HERO]))
    receiveBoard(liveStore, {
      ...board,
      projects: board.projects.map((project) => ({
        ...project,
        kits: [
          {
            name: 'sketch',
            title: 'Sketch',
            frameCount: 1,
            modifiers: [
              { class: 'kit-primary', on: 'kit-button', label: 'Primary' },
            ],
          },
        ],
      })),
    })
    liveStore.setState({ canWrite: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    act(() => clear(selectionStore))
    act(() => inspectorTabStore.setState({ tab: 'design', stepFocus: null }))
    act(() => liveStore.setState(createLiveStore().getState()))
    trees.store.setState({ byRef: {} })
    layer?.remove()
    layer = undefined
  })

  it('turns a modifier of the frame’s kit on for a selected button', async () => {
    await mount('<a class="kit-button">Save</a>', [row(3)])

    await userEvent.click(
      await screen.findByRole('button', { name: 'Primary' }),
    )

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      index: 3,
      change: { kind: 'class', name: 'kit-primary', on: true },
    })
  })

  it('offers no modifier with several buttons selected', async () => {
    await mount(
      '<a class="kit-button">Save</a><a class="kit-button">Cancel</a>',
      [row(3), row(4)],
      [3, 4],
    )

    await screen.findByRole('region', { name: 'Position' })
    expect(screen.queryByRole('button', { name: 'Primary' })).toBeNull()
  })

  describe('with a component copy selected', () => {
    const FACTS: CopyFacts = {
      ref: HERO.ref,
      hash: HASH,
      index: 3,
      name: 'fb-button',
      main: true,
      variants: [],
      values: {},
      slots: [],
      parts: [{ name: 'label', style: { color: 'red' } }],
    }
    const copy = (index: number) => ({ ...row(index), tag: 'fb-button' })
    const selectAt = (index: number, hash: string) =>
      act(() =>
        selectElements(selectionStore, 'studio/home', [
          { frame: HERO.ref, index, hash },
        ]),
      )
    const treeAt = (hash: string, elements: TreeElement[]) =>
      act(() =>
        trees.store.setState({
          byRef: {
            [HERO.ref]: {
              status: 'ready',
              tree: { ref: HERO.ref, hash, body: 2, elements },
              version: 0,
            },
          },
        }),
      )

    beforeEach(() => {
      copies.push(FACTS)
    })

    /** Sets the first copy's radius, whose answer moves it from 3 to 4, its tree yet to follow. */
    async function overrideFirst() {
      await mount('<fb-button>Save</fb-button><fb-button>Back</fb-button>', [
        copy(3),
        copy(4),
      ])
      const field = await screen.findByLabelText('Radius')
      await userEvent.type(field, '8px{Enter}')
      await waitFor(() =>
        expect(selectionStore.getState().element).toMatchObject({
          index: 4,
          hash: MOVED,
        }),
      )
      return field
    }

    it('keeps the field in focus as a new sheet ahead of the copy moves it one on', async () => {
      const field = await overrideFirst()
      expect(screen.getByLabelText('Radius')).toBe(field)

      treeAt(MOVED, [row(3), copy(4), copy(5)])

      expect(screen.getByLabelText('Radius')).toBe(field)
      expect(field).toHaveFocus()
    })

    it('keeps the field in focus as the tree lands ahead of the write’s answer', async () => {
      await mount('<fb-button>Save</fb-button>', [copy(3)])
      const field = await screen.findByLabelText('Radius')
      await userEvent.click(field)

      treeAt(MOVED, [row(3), copy(4)])

      expect(screen.getByLabelText('Radius')).toBe(field)
      expect(field).toHaveFocus()
    })

    it('starts over on another copy picked before the tree follows a write', async () => {
      const field = await overrideFirst()

      selectAt(5, MOVED)
      expect(field).not.toBeInTheDocument()

      treeAt(MOVED, [row(3), copy(4), copy(5)])
      expect(await screen.findByLabelText('Radius')).not.toBe(field)
    })

    it('starts over on another copy of the frame', async () => {
      await mount('<fb-button>Save</fb-button><fb-button>Back</fb-button>', [
        copy(3),
        copy(4),
      ])
      const field = await screen.findByLabelText('Radius')

      selectAt(4, HASH)

      expect(await screen.findByLabelText('Radius')).not.toBe(field)
    })

    it('drops its properties for an element that is no copy', async () => {
      await mount('<fb-button>Save</fb-button><a>Back</a>', [copy(3), row(4)])
      await screen.findByLabelText('Radius')

      selectAt(4, HASH)

      expect(screen.queryByLabelText('Radius')).toBeNull()
    })
  })

  it('settles a step typed past the slide’s last on the next free one', async () => {
    act(() => inspectorTabStore.setState({ tab: 'slides' }))
    await mount('<a>One</a><a data-step="2">Two</a>', [row(3), row(4, 2)])
    const field = await screen.findByRole('textbox', {
      name: 'Appears on step',
    })
    await waitFor(() =>
      expect(trees.store.getState().byRef[HERO.ref]?.status).toBe('ready'),
    )

    await userEvent.type(field, '9{Enter}')

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      change: { kind: 'attribute', name: 'data-step', value: '3' },
    })
  })
})
