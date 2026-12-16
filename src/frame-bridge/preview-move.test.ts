import { afterEach, describe, expect, it } from 'vitest'

import type { FramePoint } from '@/shared/frame-bridge/messages'
import { ask, bridgedFrame } from '@/test/frame-bridge'

const HASH = 'c'.repeat(64)
/** The first of the column's three, each 40 px high. Indices past the stamp and bridge: html 0, head 1, style 2, body 3, main 4. */
const A = 5
const COLUMN =
  '<main style="display:flex;flex-direction:column"><div>a</div> <div>b</div> <div>c</div></main>'

let iframe: HTMLIFrameElement | undefined

afterEach(() => {
  iframe?.remove()
  iframe = undefined
})

async function mount(body: string) {
  iframe = await bridgedFrame(body, {
    hash: HASH,
    head: '<style>body{margin:0}div{height:40px}</style>',
    style: 'display:block;width:400px;height:300px;border:0',
  })
  return iframe
}

interface Carried {
  index: number
  hash: string
  by: FramePoint
}

async function preview(
  frame: HTMLIFrameElement,
  at: FramePoint | null,
  { index = A, hash = HASH, by }: Partial<Carried> = {},
) {
  const { reply } = await ask(frame, 'preview-move', { index, hash, at, by })
  if ('error' in reply) throw new Error(reply.error)
  return reply.value?.measure.box ?? null
}

const order = (frame: HTMLIFrameElement) =>
  [...(frame.contentDocument?.querySelectorAll('div') ?? [])]
    .map((element) => element.textContent)
    .join('')

/** A point past the second sibling's middle and short of the third's. */
const PAST_B = { x: 10, y: 70 }

describe('preview-move', () => {
  it('moves the element among its siblings, which reflow', async () => {
    const frame = await mount(COLUMN)

    const box = await preview(frame, PAST_B)

    expect(box).toMatchObject({ x: 0, y: 40 })
    expect(order(frame)).toBe('bac')
  })

  it('puts it back as it stood on a null point', async () => {
    const frame = await mount(COLUMN)
    const original = frame.contentDocument?.body.innerHTML
    await preview(frame, PAST_B)

    const box = await preview(frame, null)

    expect(box).toMatchObject({ y: 0 })
    expect(frame.contentDocument?.body.innerHTML).toBe(original)
  })

  it('follows the pointer from the file’s order, never the last preview’s', async () => {
    const frame = await mount(COLUMN)
    await preview(frame, { x: 10, y: 115 })
    const last = order(frame)

    await preview(frame, PAST_B)

    expect([last, order(frame)]).toEqual(['bca', 'bac'])
  })

  it('puts it back over the place it came from', async () => {
    const frame = await mount(COLUMN)
    await preview(frame, PAST_B)

    await preview(frame, { x: 10, y: 10 })

    expect(order(frame)).toBe('abc')
  })

  it('answers the same gap for the drop, and the same elements at each index', async () => {
    const frame = await mount(COLUMN)
    await preview(frame, PAST_B)

    const { reply: gap } = await ask(frame, 'gap-at', {
      at: PAST_B,
      carried: A,
    })
    const { reply: live } = await ask(frame, 'live-element', {
      hash: HASH,
      indexes: [A, A + 1],
    })

    expect(gap).toMatchObject({ value: { gap: { parent: 4, before: A + 2 } } })
    expect(live).toMatchObject({ value: [{ text: 'a' }, { text: 'b' }] })
    expect(order(frame)).toBe('bac')
  })

  it('tells whoever measures the element where it went', async () => {
    const frame = await mount(COLUMN)
    const { pushes, close } = await ask(frame, 'measure', {
      hash: HASH,
      indexes: [A],
    })

    await preview(frame, PAST_B)

    await expect.poll(() => pushes.at(-1)?.[0]?.box.y).toBe(40)
    close()
  })

  it.each([
    ['a block container', COLUMN.replace('display:flex;', ''), {}],
    ['bytes the page no longer shows', COLUMN, { hash: 'd'.repeat(64) }],
  ])('moves nothing in %s', async (_case, body, address) => {
    const frame = await mount(body)

    await preview(frame, PAST_B, address)

    expect(order(frame)).toBe('abc')
  })

  it('moves nothing over another container', async () => {
    const frame = await mount(
      `${COLUMN}<section style="display:flex;height:80px"><div>d</div><div>e</div></section>`,
    )

    await preview(frame, { x: 200, y: 160 }, { by: { x: 190, y: 150 } })

    expect(order(frame)).toBe('abcde')
  })
})
