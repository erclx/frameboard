import { afterEach, describe, expect, it } from 'vitest'

import { BRIDGE } from '@/test/frame-bridge'

import { request } from '../bridge/channel'
import { shownHashOf } from '../bridge/shown'
import {
  pointerTurn,
  rotatingStore,
  startElementRotate,
  turnedAngle,
} from './rotate'

describe('turnedAngle', () => {
  it('adds the turn to the angle it starts from, in whole degrees', () => {
    expect(turnedAngle(10, 32.4, false)).toBe(42)
  })

  it('keeps the angle in (-180, 180]', () => {
    expect(turnedAngle(170, 30, false)).toBe(-160)
    expect(turnedAngle(-170, -10, false)).toBe(180)
  })

  it('snaps the landing angle to 15 degree steps', () => {
    expect(turnedAngle(10, 32, true)).toBe(45)
    expect(turnedAngle(0, -7, true)).toBe(0)
    expect(turnedAngle(0, -8, true)).toBe(-15)
  })
})

describe('pointerTurn', () => {
  const CENTER = { x: 100, y: 100 }

  it('reads a clockwise sweep about the center as positive degrees', () => {
    expect(pointerTurn(CENTER, { x: 200, y: 100 }, { x: 100, y: 200 })).toBe(90)
  })

  it('takes the short way across the left, never jumping a full turn', () => {
    expect(pointerTurn(CENTER, { x: 0, y: 99 }, { x: 0, y: 101 })).toBeCloseTo(
      -1.15,
      1,
    )
  })

  it('reads a pointer resting on the center as no turn', () => {
    expect(pointerTurn(CENTER, { x: 200, y: 100 }, CENTER)).toBe(0)
  })
})

describe('startElementRotate', () => {
  const HASH = 'e'.repeat(64)
  const KEY = { frame: 'studio/home/hero', index: 3, hash: HASH }
  let container: HTMLDivElement | undefined

  async function mount(body: string): Promise<HTMLDivElement> {
    container = document.createElement('div')
    const frame = document.createElement('div')
    frame.dataset.frame = KEY.frame
    const iframe = document.createElement('iframe')
    frame.append(iframe)
    container.append(frame)
    document.body.append(container)
    iframe.srcdoc = `<!doctype html><html><head><style data-frameboard data-hash="${HASH}"></style>${BRIDGE}</head><body>${body}</body></html>`
    await expect.poll(() => shownHashOf(iframe)).toBe(HASH)
    return container
  }

  /** Resolves once the frame ran every request sent before now. */
  async function settled(shown: HTMLDivElement): Promise<void> {
    const iframe = shown.querySelector('iframe')
    if (iframe) await request(iframe, 'element-box', { index: 0, hash: '' })
  }

  const paragraph = (shown: HTMLElement) => {
    const element = shown
      .querySelector('iframe')
      ?.contentDocument?.querySelector('p')
    if (!element) throw new Error('No paragraph mounted')
    return element
  }

  afterEach(() => {
    container?.remove()
    container = undefined
    rotatingStore.setState(null)
  })

  it('previews the turn from the angle the element holds and shows it to the chip', async () => {
    const shown = await mount('<p style="rotate: 10deg">Words</p>')
    const rotate = startElementRotate('studio/home', KEY)
    await settled(shown)

    rotate?.preview(30, false)
    await settled(shown)

    expect(paragraph(shown).style.rotate).toBe('40deg')
    expect(rotatingStore.getState()).toEqual({ key: KEY, degrees: 40 })
  })

  it('puts the angle back and clears the chip on a cancel', async () => {
    const shown = await mount('<p style="rotate: 10deg">Words</p>')
    const rotate = startElementRotate('studio/home', KEY)
    await settled(shown)

    rotate?.preview(30, true)
    rotate?.cancel()
    await settled(shown)

    expect(paragraph(shown).style.rotate).toBe('10deg')
    expect(rotatingStore.getState()).toBeNull()
  })

  it('previews nothing on an element whose transform moves it', async () => {
    const shown = await mount('<p style="transform: translateX(4px)">Words</p>')
    const rotate = startElementRotate('studio/home', KEY)
    await settled(shown)

    rotate?.preview(30, false)
    await settled(shown)

    expect(paragraph(shown).style.rotate).toBe('')
    expect(rotatingStore.getState()).toBeNull()
  })

  it('writes nothing on a turn landing where it started', async () => {
    const shown = await mount('<p>Words</p>')
    const rotate = startElementRotate('studio/home', KEY)
    await settled(shown)

    expect(await rotate?.commit(5, true)).toBe(false)
  })
})
