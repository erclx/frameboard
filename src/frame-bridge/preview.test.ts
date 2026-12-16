import { afterEach, describe, expect, it } from 'vitest'

import type { PreviewDeclaration } from '@/shared/frame-bridge/messages'
import { ask, bridgedFrame } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)
/** Indices past the stamp and bridge: html 0, head 1, style 2, body 3, the shape 4. */
const SHAPE = 4

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function mount(style: string) {
  iframe = await bridgedFrame(`<div style="${style}"></div>`, {
    hash: HASH,
    head: '<style>body{margin:0}</style>',
    style: 'display:block;width:400px;height:300px;border:0',
  })
  return iframe
}

async function preview(
  frame: HTMLIFrameElement,
  declarations: PreviewDeclaration[],
  index = SHAPE,
) {
  const { reply } = await ask(frame, 'preview-styles', { index, declarations })
  return 'value' in reply ? reply.value : reply.error
}

const shape = (frame: HTMLIFrameElement) =>
  frame.contentDocument?.querySelector('div')

/** A drag past the shape's west edge, which sets its offset, size, and mirror at once. */
const FLIPPED = [
  { property: 'width', value: '30px' },
  { property: 'scale', value: '-1 1' },
  { property: 'left', value: '70px' },
]

describe('preview-styles', () => {
  const PLACED =
    'position: absolute; left: 100px; top: 20px; width: 80px; height: 40px'

  it('applies every declaration of a step and answers where the shape draws then', async () => {
    const frame = await mount(PLACED)

    const answer = await preview(frame, FLIPPED)

    expect(answer).toMatchObject({
      hash: HASH,
      measure: {
        index: SHAPE,
        box: { x: 70, y: 20, width: 30, height: 40 },
        placed: { left: 70, top: 20 },
      },
    })
    await expect.poll(() => shape(frame)?.style.scale).toBe('-1 1')
  })

  it('drops what the last step set and the next one leaves out', async () => {
    const frame = await mount(PLACED)
    await preview(frame, FLIPPED)

    const answer = await preview(frame, [{ property: 'width', value: '120px' }])

    expect(answer).toMatchObject({
      measure: { box: { x: 100, y: 20, width: 120, height: 40 } },
    })
    expect(shape(frame)?.style.scale).toBe('')
  })

  it('puts the whole step back on an empty list, with the shorthand it overrode', async () => {
    const frame = await mount('inset: var(--none) 10px; width: 80px;')
    const style = shape(frame)?.getAttribute('style')
    await preview(frame, FLIPPED)

    const answer = await preview(frame, [])

    expect(answer).toMatchObject({ measure: { box: { width: 80 } } })
    expect(shape(frame)?.getAttribute('style')).toBe(style)
  })

  it('reads the height the browser gives a narrowed text', async () => {
    iframe = await bridgedFrame(
      '<p style="margin:0;width:300px;line-height:20px">Doors open at eight on Saturday</p>',
      { hash: HASH, style: 'display:block;width:400px;height:300px;border:0' },
    )

    const answer = await preview(
      iframe,
      [{ property: 'width', value: '40px' }],
      3,
    )

    const box = typeof answer === 'object' && answer?.measure.box
    expect(box).toMatchObject({ width: 40 })
    expect(box && box.height).toBeGreaterThan(20)
  })

  it('keeps a step a write made the file’s own, so a later put-back leaves it', async () => {
    const frame = await mount(PLACED)
    await preview(frame, [{ property: 'width', value: '120px' }])
    await ask(frame, 'keep-previews', {})

    const answer = await preview(frame, [])

    expect(answer).toMatchObject({ measure: { box: { width: 120 } } })
  })

  it('answers null where no element is at the index', async () => {
    const frame = await mount(PLACED)

    expect(await preview(frame, FLIPPED, 99)).toBeNull()
  })
})
