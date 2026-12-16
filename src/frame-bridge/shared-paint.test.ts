import { afterEach, describe, expect, it } from 'vitest'

import { ask, bridgedFrame } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)
/** Indices past the stamp and bridge: html 0, head 1, style 2, body 3, the shape 4. */
const SHAPE = 4

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function mount(style = 'display:block;width:400px;height:300px') {
  iframe = await bridgedFrame(
    '<div style="position:absolute;left:0;top:0;width:80px;height:40px"></div>',
    { hash: HASH, head: '<style>body{margin:0}</style>', style },
  )
  return iframe
}

const widthOf = (frame: HTMLIFrameElement) =>
  frame.contentDocument?.querySelector('div')?.style.width

/** Sends a resize step, answering once the frame names the paint it shows in. */
async function step(frame: HTMLIFrameElement, width: number) {
  const { reply } = await ask(frame, 'preview-styles', {
    index: SHAPE,
    declarations: [{ property: 'width', value: `${width}px` }],
  })
  if (!('value' in reply) || !reply.value) throw new Error('No step answered')
  return reply.value
}

/** Resolves with when the frame first shows a width, read off its own paints. */
function shows(frame: HTMLIFrameElement, width: number): Promise<number> {
  const view = frame.contentWindow
  if (!view) throw new Error('The iframe holds no window')
  return new Promise((resolve) => {
    const look = (time: number) => {
      const at = view.performance.timeOrigin + time
      // Past the step's own callback, which may be queued after this one.
      queueMicrotask(() => {
        if (widthOf(frame) === `${width}px`) resolve(at)
        else view.requestAnimationFrame(look)
      })
    }
    view.requestAnimationFrame(look)
  })
}

describe('a drag step and the board showing it', () => {
  it('answers the new box before the page shows it, naming the paint that will', async () => {
    const frame = await mount()

    const { measure, at } = await step(frame, 120)

    expect(measure.box.width).toBe(120)
    expect(widthOf(frame)).toBe('80px')
    expect(await shows(frame, 120)).toBeGreaterThanOrEqual(at ?? Infinity)
  })

  it('builds each step on the one before it, though neither shows yet', async () => {
    const frame = await mount()
    await ask(frame, 'preview-styles', {
      index: SHAPE,
      declarations: [
        { property: 'width', value: '120px' },
        { property: 'left', value: '30px' },
      ],
    })

    const { measure } = await step(frame, 60)

    expect(measure.box).toMatchObject({ x: 0, width: 60 })
    await shows(frame, 60)
    expect(frame.contentDocument?.querySelector('div')?.style.left).toBe('0px')
  })

  it('reads the waiting step for a gap under the pointer and leaves it waiting', async () => {
    const frame = await mount()
    await step(frame, 120)

    const { reply } = await ask(frame, 'lift-at', {
      index: SHAPE,
      hash: HASH,
      by: { x: 0, y: 0 },
    })

    expect(reply).toMatchObject({ value: { width: 120 } })
    expect(widthOf(frame)).toBe('80px')
  })

  it('shows a waiting step at once for any other question', async () => {
    const frame = await mount()
    await step(frame, 120)

    await ask(frame, 'keep-previews', {})

    expect(widthOf(frame)).toBe('120px')
  })

  it('shows a step in a page that paints nothing', async () => {
    const frame = await mount('display:none')

    await step(frame, 120)

    await expect.poll(() => widthOf(frame)).toBe('120px')
  })
})
