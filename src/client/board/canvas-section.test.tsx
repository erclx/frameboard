import '../styles.css'

import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { FrameRecord, PageRecord } from '@/shared/records/list'
import { frameOf, pageOf } from '@/test/board'

import { Canvas } from './canvas'
import { markHovered } from './label-room'
import { modeStore } from './mode'
import { clear, selectionStore, selectSection } from './selection'
import { canvasView } from './view'

const frame = (name: string, box: FrameRecord['box']) => frameOf(name, { box })

function page(
  ref: string,
  frames: FrameRecord[],
  extra: Partial<PageRecord> = {},
): PageRecord {
  return { ...pageOf(frames), ref, ...extra }
}

function renderCanvas(content: PageRecord) {
  return render(
    <div style={{ width: 800, height: 600 }}>
      <Canvas page={content} reloads={{}} />
    </div>,
  )
}

function layerOf(container: HTMLElement): HTMLElement {
  const layer = container.querySelector<HTMLElement>('[data-layer]')
  if (!layer) throw new Error('no canvas layer')
  return layer
}

describe('Canvas', () => {
  afterEach(() => {
    modeStore.setState({ mode: 'edit', tool: 'move', spacePan: false })
    clear(selectionStore)
  })

  describe('a section', () => {
    const onboarding = {
      name: 'onboarding',
      box: { x: -40, y: -40, width: 600, height: 400 },
      order: 0,
      tone: null,
      frames: ['hero'],
    }
    const withSection = () =>
      page(
        'studio/home',
        [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
        { sections: [onboarding] },
      )

    afterEach(() => {
      clear(selectionStore)
    })

    it('draws its box ahead of the frames, carrying its name', () => {
      const { container } = renderCanvas(withSection())
      const layer = layerOf(container)
      const box = layer.querySelector('[data-section="onboarding"]')

      expect([
        box?.textContent,
        box?.compareDocumentPosition(
          layer.querySelector('[data-frame="studio/home/hero"]') as Node,
        ),
      ]).toEqual(['onboarding', Node.DOCUMENT_POSITION_FOLLOWING])
    })

    it('draws resize corners once it is selected', () => {
      selectSection(selectionStore, 'studio/home', 'onboarding')

      const { container } = renderCanvas(withSection())

      expect(container.querySelectorAll('[data-section-corner]')).toHaveLength(
        4,
      )
    })

    it('draws no corners while another page holds the selection', () => {
      selectSection(selectionStore, 'studio/about', 'onboarding')

      const { container } = renderCanvas(withSection())

      expect(container.querySelector('[data-section-corner]')).toBeNull()
    })

    it('draws no ribbon and leaves its frames undimmed with no tone', () => {
      const { container } = renderCanvas(withSection())
      const layer = layerOf(container)

      expect([
        layer.querySelector('[data-section-tone]'),
        layer.querySelector('[data-muted]'),
      ]).toEqual([null, null])
    })

    it.each([
      ['picked', 'Picked', 'var(--primary-fill)'],
      ['current', 'Current', null],
      ['muted', 'Muted', null],
    ] as const)(
      'draws a %s ribbon carrying the tone then the name, in place of the label',
      (tone, word, fill) => {
        const { container } = renderCanvas(
          page(
            'studio/home',
            [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
            { sections: [{ ...onboarding, tone }] },
          ),
        )
        const box = layerOf(container).querySelector(
          '[data-section="onboarding"]',
        )
        const ribbon = box?.querySelector<HTMLElement>(
          `[data-section-tone="${tone}"]`,
        )

        expect([
          ribbon?.textContent,
          box?.querySelectorAll('[data-section-label]').length,
          ribbon?.dataset.sectionLabel,
        ]).toEqual([`${word}onboarding`, 1, 'onboarding'])
        if (fill) {
          const probe = document.createElement('div')
          probe.style.background = fill
          container.append(probe)
          expect(getComputedStyle(ribbon as Element).backgroundColor).toBe(
            getComputedStyle(probe).backgroundColor,
          )
        }
      },
    )

    it.each(['picked', null] as const)(
      'folds a frame label into the strip once it would cross the edge, with tone %s',
      async (tone) => {
        const { container } = renderCanvas(
          page(
            'studio/fold',
            [frame('hero', { x: 0, y: 0, width: 200, height: 200 })],
            {
              sections: [
                {
                  ...onboarding,
                  tone,
                  box: { x: -40, y: -200, width: 280, height: 440 },
                },
              ],
            },
          ),
        )
        const layer = layerOf(container)
        const folded = () => [
          layer.querySelector<HTMLElement>('[data-frame]')?.dataset.labelFolded,
          layer.querySelector('[data-ribbon-fold]')?.textContent,
        ]

        canvasView.zoomTo(0.05)
        await expect.poll(folded).toEqual(['alone', 'hero'])
        canvasView.zoomTo(1)
        await expect.poll(folded).toEqual([undefined, undefined])
      },
    )

    it('shows a hovered label clear below the strip that folded its row', async () => {
      const { container } = renderCanvas(
        page(
          'studio/fold',
          [
            frame('hero', { x: 0, y: 0, width: 1280, height: 800 }),
            frame('menu', { x: 1400, y: 0, width: 1280, height: 800 }),
          ],
          {
            sections: [
              {
                ...onboarding,
                box: { x: -40, y: -200, width: 2760, height: 1040 },
                frames: ['hero', 'menu'],
              },
            ],
          },
        ),
      )
      const layer = layerOf(container)
      const hero = layer.querySelector<HTMLElement>(
        '[data-frame="studio/home/hero"]',
      )
      canvasView.zoomTo(0.06)
      await expect.poll(() => hero?.dataset.labelFolded).toBe('shared')

      markHovered(layer, 'studio/home/hero')

      const strip = layer.querySelector('[data-section-label]') as Element
      const rowTop = () => strip.getBoundingClientRect().bottom
      const label = hero?.querySelector('[title="hero"]') as Element
      const open = hero?.querySelector('[aria-label="Open hero alone"]')
        ?.parentElement as Element
      expect(label.getBoundingClientRect().height).toBeGreaterThan(0)
      await expect
        .poll(
          () => [
            label.getBoundingClientRect().top - rowTop() > -0.5,
            open.getBoundingClientRect().top - rowTop() > -0.5,
          ],
          { timeout: 1000 },
        )
        .toEqual([true, true])
    })

    describe('with its strip over a frame above', () => {
      const above = frame('above', { x: 0, y: -600, width: 800, height: 580 })
      const flow = {
        ...onboarding,
        box: { x: 0, y: 0, width: 800, height: 400 },
        frames: [],
      }

      function overlapped() {
        const { container } = renderCanvas(
          page('studio/strip-over', [above], { sections: [flow] }),
        )
        const drawn = layerOf(container)
          .querySelector(`[data-frame="${above.ref}"]`)
          ?.getBoundingClientRect() as DOMRect
        const hit = container.querySelector('[data-hit-layer]') as Element
        const hoverAt = (clientX: number, clientY: number) => {
          hit.dispatchEvent(
            new PointerEvent('pointermove', {
              bubbles: true,
              clientX,
              clientY,
            }),
          )
          return layerOf(container)
            .querySelector(`[data-frame="${above.ref}"]`)
            ?.hasAttribute('data-label-hover')
        }
        return { drawn, hoverAt }
      }

      it('marks the frame only off the strip, as a press there would', () => {
        const { drawn, hoverAt } = overlapped()
        const x = drawn.left + 100

        expect([
          hoverAt(x, drawn.bottom - 40),
          hoverAt(x, drawn.bottom - 2),
        ]).toEqual([true, false])
      })

      it('marks it in Play, where a click there enters it', () => {
        modeStore.setState({ mode: 'play' })
        const { container } = renderCanvas(
          page('studio/strip-over', [above], { sections: [flow] }),
        )
        const drawn = container
          .querySelector(`[data-frame="${above.ref}"]`)
          ?.getBoundingClientRect() as DOMRect

        container.querySelector('[data-play-shield]')?.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            clientX: drawn.left + 100,
            clientY: drawn.bottom - 2,
          }),
        )

        expect(
          container
            .querySelector(`[data-frame="${above.ref}"]`)
            ?.hasAttribute('data-label-hover'),
        ).toBe(true)
      })
    })

    it('dims the frames a muted section holds, keeping their labels', () => {
      const { container } = renderCanvas(
        page(
          'studio/home',
          [
            frame('hero', { x: 0, y: 0, width: 200, height: 200 }),
            frame('away', { x: 2000, y: 0, width: 200, height: 200 }),
          ],
          { sections: [{ ...onboarding, tone: 'muted' }] },
        ),
      )
      const layer = layerOf(container)
      const body = (ref: string) =>
        layer.querySelector(`[data-frame="${ref}"] > [data-placeholder]`)
      const label = layer.querySelector('[data-frame="studio/home/hero"] > div')

      expect([
        getComputedStyle(body('studio/home/hero') as Element).opacity,
        getComputedStyle(body('studio/home/away') as Element).opacity,
        getComputedStyle(label as Element).opacity,
      ]).toEqual(['0.45', '1', '1'])
    })
  })
})
