import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type Page } from '@playwright/test'

import type { ServerMessage } from '@/shared/live-messages'
import type { ListResult, SectionRecord } from '@/shared/records/list'

import { wholeBoards } from '../../support/whole-boards'
import type { CaptureCase } from '../types'
import {
  type ProbedElement,
  probeFrames,
  type ProbeWindow,
} from './frame-probe'
import {
  actWhen,
  asWriter,
  AVATAR,
  both,
  elementInFrame,
  focusOnLoad,
  headlineOnHero,
  hoverOnLoad,
  keyDownWhen,
  noAgentChanges,
  onCanvas,
  PRESS_FRAMES,
  pressOnLoad,
  readyWhen,
  ROW_FRAMES,
  SERVED_BOARD,
  shapesInFlow,
  STATE_ONLY,
  themedFor,
  WRITES_GRANTED,
} from './setup'

/**
 * The hero with a Free 160 by 120 box at `left` in its 1440 px width, in its
 * file since the picture route renders that, put back when the page closes.
 * `extra` adds declarations after the box's own.
 */
function freeBoxOnHero(
  left: number,
  extra = '',
): (page: Page) => Promise<void> {
  return async (page) => {
    const path = join(SERVED_BOARD, 'webapp/home/hero.html')
    const original = readFileSync(path, 'utf8')
    const box = `<div data-name="Box" style="position: absolute; left: ${left}px; top: 300px; width: 160px; height: 120px; background: var(--primary)${extra}"></div>`
    writeFileSync(path, original.replace('</body>', `${box}</body>`))
    page.once('close', () => {
      writeFileSync(path, original)
    })
  }
}

/** One rounded corner, so a flip or a turn of the box reads in a still. */
const ONE_CORNER = '; border-radius: 0 0 0 48px'

/**
 * Presses just outside the selected element's south-east corner and sweeps
 * the pointer 30 degrees about its center, held, until the outline marks a turn.
 */
async function turnHeld(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    if (window !== window.top) return
    let left = frames
    let pressed: { x: number; y: number; cx: number; cy: number } | null = null
    const send = (target: EventTarget, type: string, x: number, y: number) =>
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: x,
          clientY: y,
        }),
      )
    const turn = () => {
      if (document.querySelector('[data-element-turning]')) return
      if (--left <= 0) {
        console.error('The selected element never turned')
        return
      }
      requestAnimationFrame(turn)
      const outline = document.querySelector('[data-element-selection]')
      const hit = document.querySelector('[data-hit-layer]')
      const field = document.querySelector<HTMLInputElement>(
        'input[aria-label="X position in its parent"]',
      )
      // A press before writes land starts no turn.
      if (!outline || !hit || !field || field.disabled) return
      if (!pressed) {
        const box = outline.getBoundingClientRect()
        pressed = {
          x: box.right + 12,
          y: box.bottom + 12,
          cx: box.left + box.width / 2,
          cy: box.top + box.height / 2,
        }
        send(hit, 'mousedown', pressed.x, pressed.y)
        return
      }
      // A move each frame until the element's turn has been read and drawn.
      const { x, y, cx, cy } = pressed
      const angle = Math.PI / 6
      const dx = x - cx
      const dy = y - cy
      send(
        window,
        'mousemove',
        cx + dx * Math.cos(angle) - dy * Math.sin(angle),
        cy + dx * Math.sin(angle) + dy * Math.cos(angle),
      )
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(turn),
    )
  }, ROW_FRAMES)
}

/**
 * Double-clicks the selected element's drawn outline once it draws, so a
 * text the setup selected opens for typing.
 */
async function editSelected(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    if (window !== window.top) return
    let left = frames
    const edit = () => {
      const outline = document.querySelector('[data-element-selection]')
      const hit = document.querySelector('[data-hit-layer]')
      if (!outline || !hit) {
        if (--left > 0) requestAnimationFrame(edit)
        else console.error('No selected element to edit')
        return
      }
      const box = outline.getBoundingClientRect()
      const at = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
      }
      hit.dispatchEvent(new MouseEvent('mousedown', at))
      window.dispatchEvent(new MouseEvent('mouseup', at))
      hit.dispatchEvent(new MouseEvent('dblclick', at))
    }
    document.addEventListener('DOMContentLoaded', edit)
  }, ROW_FRAMES)
}

/**
 * Selects the first element matching `selectors` in the frame `ref` as
 * `elementInFrame` does, then Shift-clicks each of the rest once the one before
 * draws its outline, and marks the page once all of them draw.
 */
export function elementsInFrame(
  ref: string,
  selectors: readonly string[],
): (page: Page) => Promise<void> {
  return async (page) => {
    await probeFrames(page, [...selectors], PRESS_FRAMES)
    await page.addInitScript(
      ({ owner, targets, frames }) => {
        if (window !== window.top) return
        const { frameReport } = window as unknown as ProbeWindow
        let left = frames
        let picked = 0
        const pick = () => {
          const shown = document.querySelector(`[data-frame="${owner}"]`)
          const iframe = shown?.querySelector('iframe')
          const hit = document.querySelector('[data-hit-layer]')
          // The page just left stays mounted and hidden, so check the shown layer.
          const layer =
            [...document.querySelectorAll<HTMLElement>('[data-layer]')].find(
              (each) => each.checkVisibility(),
            ) ?? null
          // A staging layer has unbuilt iframes that decoding cannot speak for.
          const decoded =
            layer !== null &&
            !layer.hasAttribute('data-staging') &&
            [...document.querySelectorAll('iframe')].every(
              // A frame yet to report shows no video, as a blank page does.
              (each) => frameReport(each)?.videosDecoded !== false,
            )
          const drawn = document.querySelectorAll(
            '[data-element-selection]',
          ).length
          if (drawn === targets.length) {
            document.documentElement.setAttribute('data-elements-picked', '')
            return
          }
          const target = targets[picked]
          const element =
            target && drawn === picked && iframe?.dataset.renderedAt
              ? frameReport(iframe)?.elements[target]
              : null
          if (shown && element && hit && layer && decoded) {
            const k = Number(layer.style.getPropertyValue('--zoom') || 1)
            const frame = shown.getBoundingClientRect()
            const inner = element
            const at = {
              bubbles: true,
              cancelable: true,
              view: window,
              shiftKey: picked > 0,
              clientX: frame.left + (inner.left + inner.width / 2) * k,
              clientY: frame.top + (inner.top + inner.height / 2) * k,
            }
            const deep = /Mac/.test(navigator.platform)
              ? { metaKey: true }
              : { ctrlKey: true }
            // Deep select holds Cmd on a Mac and Ctrl elsewhere.
            const press = picked === 0 ? { ...at, ...deep } : at
            hit.dispatchEvent(new MouseEvent('mousedown', press))
            window.dispatchEvent(new MouseEvent('mouseup', press))
            picked += 1
          }
          if (--left > 0) requestAnimationFrame(pick)
          else console.error(`Never picked ${targets.join(', ')} on ${owner}`)
        }
        document.addEventListener('DOMContentLoaded', pick)
      },
      { owner: ref, targets: selectors, frames: PRESS_FRAMES },
    )
  }
}

/**
 * Holds a marquee mid-drag inside the frame `ref`, once it is selected, from
 * a point on its bare body up over what it holds, which outlines what it touches.
 */
function innerMarqueeHeld(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ owner, frames }) => {
        let left = frames
        // The press reads the frame's tree, so it waits on that answer being read.
        let treeRead = false
        const elements = `/api/frames/elements?ref=${encodeURIComponent(owner)}`
        const sent = window.fetch.bind(window)
        window.fetch = async (...args) => {
          const answer = await sent(...args)
          if (String(args[0]).includes(elements)) {
            void answer
              .clone()
              .text()
              .then(() => {
                treeRead = true
              })
          }
          return answer
        }
        const run = () => {
          const shown = document.querySelector(`[data-frame="${owner}"]`)
          const hit = document.querySelector('[data-hit-layer]')
          const layer = document.querySelector<HTMLElement>('[data-layer]')
          const iframe = shown?.querySelector('iframe')
          if (
            !shown ||
            !hit ||
            !layer ||
            !iframe?.dataset.renderedAt ||
            !treeRead ||
            !document.querySelector('[data-overlay]')
          ) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No selected ${owner} to marquee inside`)
            return
          }
          const box = shown.getBoundingClientRect()
          const send = (
            target: EventTarget,
            type: string,
            clientX: number,
            clientY: number,
          ) =>
            target.dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX,
                clientY,
              }),
            )
          const startX = box.left + box.width * 0.7
          const startY = box.bottom - 12
          // The frame answers whether the press is on its bare body, then the marquee's boxes, so the drag moves again each frame until both have.
          let moves = 60
          const drag = () => {
            send(window, 'mousemove', startX - 10, startY - 20)
            send(
              window,
              'mousemove',
              box.left + box.width * 0.2,
              box.top + box.height * 0.3,
            )
            const drawn =
              document.querySelector('[data-marquee]:not([hidden])') &&
              document.querySelector('[data-marquee-hits] > *')
            if (drawn) {
              document.documentElement.setAttribute('data-marquee-held', '')
            } else if (--moves > 0) {
              requestAnimationFrame(drag)
            } else {
              console.error(`No marquee drew inside ${owner}`)
            }
          }
          // The store takes the tree a frame after the answer is read.
          requestAnimationFrame(() => {
            send(hit, 'mousedown', startX, startY)
            requestAnimationFrame(drag)
          })
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES },
    )
  }
}

/**
 * Holds an Ellipse drag mid-way in `ref`'s body so the preview draws, never
 * released, so nothing is placed.
 */
function ellipseHeld(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ owner, frames }) => {
        let left = frames
        const run = () => {
          const iframe = document.querySelector<HTMLIFrameElement>(
            `[data-frame="${owner}"] iframe`,
          )
          const hit = document.querySelector('[data-hit-layer]')
          const armed = document.querySelector(
            '[aria-label="Tools"] button[aria-label="Ellipse"][aria-pressed="true"]',
          )
          // The Shapes menu lists each shape as a radio row.
          ;[...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
            .find((row) => row.textContent?.trim().startsWith('Ellipse'))
            ?.click()
          if (!iframe?.dataset.renderedAt || !hit || !armed) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No Ellipse tool over ${owner} to drag`)
            return
          }
          const box = iframe.getBoundingClientRect()
          const at = (x: number, y: number) => ({
            bubbles: true,
            cancelable: true,
            view: window,
            button: 0,
            clientX: box.left + box.width * x,
            clientY: box.top + box.height * y,
          })
          hit.dispatchEvent(new PointerEvent('pointerdown', at(0.4, 0.45)))
          window.dispatchEvent(new PointerEvent('pointermove', at(0.5, 0.55)))
          window.dispatchEvent(new PointerEvent('pointermove', at(0.62, 0.7)))
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES },
    )
  }
}

/**
 * Drags the selected element in `ref` by a board offset and holds it there,
 * with Alt down where `alt` says, never released, so nothing is written.
 */
function heldBy(
  ref: string,
  by: { x: number; y: number; alt?: boolean },
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ owner, offset, granted, frames }) => {
        if (window !== window.top) return
        let left = frames
        const run = () => {
          const outline = document.querySelector('[data-element-selection]')
          const hit = document.querySelector('[data-hit-layer]')
          const layer = document.querySelector<HTMLElement>('[data-layer]')
          // A drag pressed before the server grants writes never starts.
          if (!outline || !hit || !layer || !document.querySelector(granted)) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No selected element in ${owner} to drag`)
            return
          }
          const k = Number(layer.style.getPropertyValue('--zoom') || 1)
          const box = outline.getBoundingClientRect()
          const at = (share: number) => ({
            bubbles: true,
            cancelable: true,
            view: window,
            altKey: offset.alt ?? false,
            clientX: box.left + box.width / 2 + offset.x * k * share,
            clientY: box.top + box.height / 2 + offset.y * k * share,
          })
          hit.dispatchEvent(new MouseEvent('mousedown', at(0)))
          for (const share of [0.5, 1]) {
            hit.dispatchEvent(new MouseEvent('mousemove', at(share)))
          }
          // The drop line follows the pointer rather than the drag.
          requestAnimationFrame(() =>
            hit.dispatchEvent(new PointerEvent('pointermove', at(1))),
          )
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      {
        owner: ref,
        offset: by,
        granted: `button[aria-label="Lock ${ref.split('/').at(-1)}"]:not([disabled])`,
        frames: PRESS_FRAMES,
      },
    )
  }
}

/**
 * Drags the selected element out of `ref` and holds it under the frame's
 * bottom edge, where a release would make a frame of its own.
 */
function heldOutOf(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ owner, granted, frames }) => {
        if (window !== window.top) return
        let left = frames
        const run = () => {
          const outline = document.querySelector('[data-element-selection]')
          const frame = document.querySelector(`[data-frame="${owner}"]`)
          const hit = document.querySelector('[data-hit-layer]')
          // A drag pressed before the server grants writes never starts.
          if (!outline || !frame || !hit || !document.querySelector(granted)) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error(`No selected element in ${owner} to drag out`)
            return
          }
          const box = outline.getBoundingClientRect()
          const x = box.left + box.width / 2
          const from = box.top + box.height / 2
          const to = frame.getBoundingClientRect().bottom + 60
          const send = (type: string, y: number) =>
            hit.dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: x,
                clientY: y,
              }),
            )
          send('mousedown', from)
          send('mousemove', (from + to) / 2)
          send('mousemove', to)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      {
        owner: ref,
        granted: `button[aria-label="Lock ${ref.split('/').at(-1)}"]:not([disabled])`,
        frames: PRESS_FRAMES,
      },
    )
  }
}

/**
 * Opens `ref`'s headline and types a second line, holding the write back so
 * the served board keeps its bytes whatever ends the edit.
 */
function textLinesHeld(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await probeFrames(page, ['h1'], PRESS_FRAMES)
    await page.addInitScript(
      ({ owner, frames }) => {
        if (window !== window.top) return
        const { frameReport, frameAct } = window as unknown as ProbeWindow
        let left = frames
        const sent = window.fetch.bind(window)
        window.fetch = (...args) =>
          String(args[0]).includes('/api/frames/edit')
            ? new Promise<Response>(() => {})
            : sent(...args)
        const iframe = () =>
          document.querySelector<HTMLIFrameElement>(
            `[data-frame="${owner}"] iframe`,
          )
        const doubleClick = (own: ProbedElement, width: number) => {
          const frame = iframe()
          const hit = document.querySelector('[data-hit-layer]')
          if (!frame || !hit) return
          const box = frame.getBoundingClientRect()
          const k = box.width / (width || box.width)
          const clientX = box.left + (own.left + own.width / 2) * k
          const clientY = box.top + (own.top + own.height / 2) * k
          const send = (type: string, detail: number) =>
            (type === 'mouseup' ? window : hit).dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX,
                clientY,
                detail,
              }),
            )
          for (const detail of [1, 2]) {
            send('mousedown', detail)
            send('mouseup', detail)
            send('click', detail)
          }
          send('dblclick', 2)
        }
        let asked = 0
        let typed = false
        const run = () => {
          const frame = iframe()
          const report = frame ? frameReport(frame) : null
          const heading = report?.elements.h1
          if (frame && report && heading && frame.dataset.renderedAt) {
            // The frame types in its own page, so the shot waits for the line.
            if (typed && heading.text.includes('Ship it')) {
              document.documentElement.setAttribute('data-text-lines-held', '')
              return
            }
            if (heading.editing && !typed) {
              frameAct(frame, { type: 'h1', text: 'Ship it' })
              typed = true
            } else if (!heading.editing && asked++ % 60 === 0) {
              // The pick waits on the frame's tree, so the press repeats slowly.
              doubleClick(heading, report.width)
            }
          }
          if (--left > 0) requestAnimationFrame(run)
          else console.error(`No headline in ${owner} opened for typing`)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES },
    )
  }
}

/** A placed Text while it is open for typing, never one an earlier case left in the copy. */
const OPEN_TEXT = '[data-name="Text"][data-frameboard-editing]'

/**
 * Frames between two Text clicks, past the time a placed one takes to open. A
 * click before the frame's bridge says what it shows writes nothing, so it repeats.
 */
const CLICK_GAP = 60

/**
 * Clicks the armed Text tool into `ref` at 40 by 45 percent of its box, and
 * marks the page once the frame holds the placed paragraph open for typing.
 */
function newTextOpen(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await probeFrames(page, [OPEN_TEXT], PRESS_FRAMES)
    await page.addInitScript(
      ({ owner, frames, open, gap }) => {
        if (window !== window.top) return
        const { frameReport } = window as unknown as ProbeWindow
        let left = frames
        let sinceClick = gap
        let first: string | null = null
        const run = () => {
          const iframe = document.querySelector<HTMLIFrameElement>(
            `[data-frame="${owner}"] iframe`,
          )
          const hit = document.querySelector('[data-hit-layer]')
          const armed = document.querySelector(
            '[aria-label="Tools"] button[aria-label="Text"][aria-pressed="true"]',
          )
          const placed = iframe ? frameReport(iframe)?.elements[open] : null
          if (placed?.editing) {
            document.documentElement.setAttribute('data-new-text-open', '')
            return
          }
          if (iframe?.dataset.renderedAt && hit && armed) first ??= iframe.src
          if (iframe?.src === first && hit && armed && sinceClick++ >= gap) {
            const box = iframe.getBoundingClientRect()
            hit.dispatchEvent(
              new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: box.left + box.width * 0.4,
                clientY: box.top + box.height * 0.45,
              }),
            )
            sinceClick = 0
          }
          if (--left > 0) requestAnimationFrame(run)
          else console.error(`No placed Text in ${owner} opened for typing`)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES, open: OPEN_TEXT, gap: CLICK_GAP },
    )
  }
}

/**
 * Opens the hero's headline by double-clicks, one level per press, presses
 * at the start of its text, and types there, holding the write so the shot
 * shows the edit open.
 */
function textCaretHeld(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await probeFrames(page, ['h1'], PRESS_FRAMES)
    await page.addInitScript(
      ({ owner, frames }) => {
        if (window !== window.top) return
        const { frameReport, frameAct } = window as unknown as ProbeWindow
        let left = frames
        const sent = window.fetch.bind(window)
        window.fetch = (...args) =>
          String(args[0]).includes('/api/frames/edit')
            ? new Promise<Response>(() => {})
            : sent(...args)
        const iframe = () =>
          document.querySelector<HTMLIFrameElement>(
            `[data-frame="${owner}"] iframe`,
          )
        const hit = () => document.querySelector('[data-hit-layer]')
        // A point in the frame's own coordinates, as the board's screen reads it.
        const pointOn = (x: number, y: number, width: number) => {
          const box = iframe()?.getBoundingClientRect()
          if (!box) return null
          const k = box.width / (width || box.width)
          return { clientX: box.left + x * k, clientY: box.top + y * k }
        }
        const doubleClick = (own: ProbedElement, width: number) => {
          const at = pointOn(
            own.left + own.width / 2,
            own.top + own.height / 2,
            width,
          )
          const target = hit()
          if (!at || !target) return
          const send = (type: string, detail: number) =>
            (type === 'mouseup' ? window : target).dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                detail,
                ...at,
              }),
            )
          for (const detail of [1, 2]) {
            send('mousedown', detail)
            send('mouseup', detail)
            send('click', detail)
          }
          send('dblclick', 2)
        }
        let asked = 0
        let pressed = 0
        let typed = false
        const run = () => {
          const frame = iframe()
          const report = frame ? frameReport(frame) : null
          const heading = report?.elements.h1
          if (frame && report && heading && frame.dataset.renderedAt) {
            // The frame types in its own page, so the shot waits for the words.
            if (typed && heading.text.startsWith('Big ')) {
              document.documentElement.setAttribute('data-text-caret-held', '')
              return
            }
            const at = pointOn(
              heading.left + 1,
              heading.top + heading.height / 2,
              report.width,
            )
            if (heading.editing && heading.caretAtStart && !typed) {
              frameAct(frame, { type: 'h1', text: 'Big ', atCaret: true })
              typed = true
            } else if (
              heading.editing &&
              !typed &&
              at &&
              // Pressed until it lands, since a paste over the words the double-click selected replaces them.
              pressed++ % 30 === 0
            ) {
              hit()?.dispatchEvent(
                new PointerEvent('pointerdown', {
                  bubbles: true,
                  cancelable: true,
                  button: 0,
                  isPrimary: true,
                  ...at,
                }),
              )
            } else if (!heading.editing && asked++ % 60 === 0) {
              doubleClick(heading, report.width)
            }
          }
          if (--left > 0) requestAnimationFrame(run)
          else console.error(`No headline in ${owner} took a placed caret`)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES },
    )
  }
}

/**
 * Serves hero with words around its caption's `code`, rewriting the bytes in
 * flight, which adds text nodes alone so every tree index holds.
 */
async function wordsAroundCommandOnHero(page: Page): Promise<void> {
  await page.route('**/frames/webapp/home/hero.html*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text())
        .replace(
          '<p data-name="Caption"><code',
          '<p data-name="Caption">Run <code',
        )
        .replace(
          'frameboard serve</code></p>',
          'frameboard serve</code> to start a board</p>',
        ),
    })
  })
}

const CAPTION = '[data-name="Caption"]'

/**
 * Double-clicks the words after `ref`'s caption command, holding the write
 * back so the edit stays open on that run with its words selected.
 */
function textRunHeld(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await probeFrames(page, [CAPTION], PRESS_FRAMES)
    await page.addInitScript(
      ({ owner, frames, caption: named }) => {
        if (window !== window.top) return
        const { frameReport } = window as unknown as ProbeWindow
        let left = frames
        const sent = window.fetch.bind(window)
        window.fetch = (...args) =>
          String(args[0]).includes('/api/frames/edit')
            ? new Promise<Response>(() => {})
            : sent(...args)
        const iframe = () =>
          document.querySelector<HTMLIFrameElement>(
            `[data-frame="${owner}"] iframe`,
          )
        const doubleClick = (
          own: { left: number; top: number; width: number; height: number },
          width: number,
        ) => {
          const frame = iframe()
          const hit = document.querySelector('[data-hit-layer]')
          if (!frame || !hit) return
          const box = frame.getBoundingClientRect()
          const k = box.width / (width || box.width)
          const clientX = box.left + (own.left + own.width / 2) * k
          const clientY = box.top + (own.top + own.height / 2) * k
          const send = (type: string, detail: number) =>
            (type === 'mouseup' ? window : hit).dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX,
                clientY,
                detail,
              }),
            )
          for (const detail of [1, 2]) {
            send('mousedown', detail)
            send('mouseup', detail)
            send('click', detail)
          }
          send('dblclick', 2)
        }
        let asked = 0
        const run = () => {
          const frame = iframe()
          const report = frame ? frameReport(frame) : null
          const caption = report?.elements[named]
          const after = caption?.lastRun
          if (frame?.dataset.renderedAt && report && caption && after) {
            if (caption.editing) {
              document.documentElement.setAttribute('data-text-run-held', '')
              return
            }
            // The pick waits on the frame's tree, so the press repeats slowly.
            if (asked++ % 60 === 0) doubleClick(after, report.width)
          }
          if (--left > 0) requestAnimationFrame(run)
          else console.error(`No caption run in ${owner} opened for typing`)
        }
        document.addEventListener('DOMContentLoaded', () =>
          requestAnimationFrame(run),
        )
      },
      { owner: ref, frames: PRESS_FRAMES, caption: CAPTION },
    )
  }
}

/**
 * Serves hero with its headline placed Free, rewriting the bytes in flight so
 * the headline keeps its tree index and a pick still selects it.
 */
async function freeHeadlineOnHero(page: Page): Promise<void> {
  await page.route('**/frames/webapp/home/hero.html*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        '<h1 data-name="Headline">',
        '<h1 data-name="Headline" style="position: absolute; left: 100px; top: 300px; margin: 0">',
      ),
    })
  })
}

/**
 * Drops hero's Free headline and answers the write as landed on the shown
 * bytes, so no reload comes and the outline holds at the drop.
 */
async function freeDragReleased(page: Page): Promise<void> {
  await page.route('**/api/frames/edit', async (route) => {
    const { ref, index, hash } = route.request().postDataJSON() as {
      ref: string
      index: number
      hash: string
    }
    await route.fulfill({ json: { ok: true, data: { ref, index, hash } } })
  })
  await probeFrames(page, ['h1'], PRESS_FRAMES)
  await page.addInitScript((frames) => {
    if (window !== window.top) return
    const { frameReport } = window as unknown as ProbeWindow
    let left = frames
    const send = (
      target: EventTarget | null,
      type: string,
      x: number,
      y: number,
    ) =>
      target?.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: x,
          clientY: y,
        }),
      )
    const drag = (x: number, y: number, k: number) => {
      const hit = document.querySelector('[data-hit-layer]')
      send(hit, 'mousedown', x, y)
      for (let step = 1; step <= 8; step += 1) {
        send(
          window,
          'mousemove',
          x + (200 * k * step) / 8,
          y + (100 * k * step) / 8,
        )
      }
      send(window, 'mouseup', x + 200 * k, y + 100 * k)
      document.documentElement.setAttribute('data-free-dropped', '')
    }
    const run = () => {
      const hero = document.querySelector('[data-frame="webapp/home/hero"]')
      const iframe = hero?.querySelector('iframe')
      const box = iframe?.dataset.renderedAt
        ? frameReport(iframe)?.elements.h1
        : null
      const hit = document.querySelector('[data-hit-layer]')
      const layer = document.querySelector<HTMLElement>('[data-layer]')
      // The element's X field, which enables once the server grants writes.
      const writable = document.querySelector<HTMLInputElement>(
        'input[aria-label^="X position"]',
      )
      if (!hero || !box || !hit || !layer) {
        if (--left > 0) requestAnimationFrame(run)
        else console.error('No Free headline on the hero to drag')
        return
      }
      const k = Number(layer.style.getPropertyValue('--zoom') || 1)
      const frame = hero.getBoundingClientRect()
      const inner = box
      const x = frame.left + (inner.left + inner.width / 2) * k
      const y = frame.top + (inner.top + inner.height / 2) * k
      const outline = document.querySelector('[data-element-selection]')
      if (!outline) {
        send(hit, 'mousedown', x, y)
        send(window, 'mouseup', x, y)
        send(hit, 'dblclick', x, y)
      }
      // The drag needs the outline drawn and the tab granted writes.
      if (outline && writable && !writable.disabled) drag(x, y, k)
      else if (--left > 0) requestAnimationFrame(run)
      else console.error('The Free headline never took a drag')
    }
    document.addEventListener('DOMContentLoaded', () =>
      requestAnimationFrame(run),
    )
  }, PRESS_FRAMES)
}

/**
 * Lists a hidden `sketch` frame at the bottom of `webapp/home` through the
 * socket's board message, so the layers list shows a hidden row with no
 * frame joining the fixture.
 */
async function hiddenSketch(page: Page): Promise<void> {
  await page.routeWebSocket('**/api/live', (socket) => {
    const server = socket.connectToServer()
    server.onMessage((message) => {
      const parsed = JSON.parse(String(message)) as {
        type: string
        data?: ListResult
      }
      if (parsed.type !== 'board' || !parsed.data) {
        socket.send(message)
        return
      }
      for (const project of parsed.data.projects) {
        for (const shown of project.pages) {
          const about = shown.frames.find(
            (frame) => frame.ref === 'webapp/home/about',
          )
          if (!about) continue
          shown.frames.unshift({
            ...about,
            ref: 'webapp/home/sketch',
            name: 'sketch',
            path: about.path.replace(/about\.html$/, 'sketch.html'),
            order: -1,
            hidden: true,
            locked: false,
          })
        }
      }
      socket.send(JSON.stringify(parsed))
    })
    socket.onMessage((message) => server.send(wholeBoards(message)))
  })
}

/**
 * Selects hero's Headline and Shift-clicks the Command in Layers, leaving the
 * Caption between them unselected.
 */
async function twoLayersSelected(page: Page): Promise<void> {
  await page.addInitScript((frames) => {
    let left = frames
    const row = (name: string) =>
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          'ul[aria-label="Elements of hero"] button:not([aria-label])',
        ),
      ].find((button) => button.textContent?.trim() === name)
    const run = () => {
      const open = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Show the elements of hero"]',
      )
      const headline = row('Headline')
      const command = row('Command')
      if (headline && command) {
        headline.click()
        command.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            shiftKey: true,
          }),
        )
        return
      }
      const caption = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Show what Caption holds"]',
      )
      if (open?.getAttribute('aria-expanded') === 'false') open.click()
      else if (caption?.getAttribute('aria-expanded') === 'false') {
        caption.click()
      }
      if (--left > 0) requestAnimationFrame(run)
      else console.error("hero's element rows never drew")
    }
    document.addEventListener('DOMContentLoaded', run)
  }, ROW_FRAMES)
}

/**
 * Answers hero's tree with the Headline locked and the Caption hidden, the
 * tracked fixture holding neither, then opens its rows and focuses the
 * Headline's, which draws the eye a pointer reveals.
 */
async function flaggedRows(page: Page): Promise<void> {
  const flags: Record<string, object> = {
    Headline: { locked: true },
    Caption: { hidden: true },
  }
  await page.route('**/api/frames/elements?*', async (route) => {
    const response = await route.fetch()
    const answer = await response.json()
    answer.data.elements = answer.data.elements.map(
      (row: { name: string }) => ({
        ...row,
        ...flags[row.name],
      }),
    )
    await route.fulfill({ response, json: answer })
  })
  await page.addInitScript((frames) => {
    let left = frames
    const run = () => {
      const closed = document.querySelector<HTMLButtonElement>(
        'button[aria-expanded="false"]:is([aria-label="Show the elements of hero"], [aria-label="Show what Caption holds"])',
      )
      const rows = document.querySelectorAll<HTMLButtonElement>(
        'ul[aria-label="Elements of hero"] button:not([aria-label])',
      )
      if (rows.length === 3) {
        rows[0]?.focus()
        return
      }
      closed?.click()
      if (--left > 0) requestAnimationFrame(run)
      else console.error("hero's element rows never drew")
    }
    document.addEventListener('DOMContentLoaded', run)
  }, ROW_FRAMES)
}

/**
 * Focuses hero's Layers row once it draws, after a pointer press when
 * `pointer` is set and with no press otherwise, so the shot shows the ring a
 * keyboard reaches and the ringless row a click leaves.
 */
function focusHeroRow(pointer: boolean): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ pointer, frames }) => {
        let left = frames
        const run = () => {
          const row = document.querySelector<HTMLButtonElement>(
            'button[aria-label="Select hero"]',
          )
          if (!row) {
            if (--left > 0) requestAnimationFrame(run)
            else console.error("hero's Layers row never drew")
            return
          }
          if (pointer) {
            window.dispatchEvent(new PointerEvent('pointerdown'))
          }
          row.focus()
        }
        document.addEventListener('DOMContentLoaded', run)
      },
      { pointer, frames: ROW_FRAMES },
    )
  }
}

/** Draws webapp/home with one section around hero and about. */
export function sectionOnHome(page: Page): Promise<void> {
  return sectionsOn('webapp/home', [
    {
      name: 'onboarding',
      box: { x: -40, y: -200, width: 1990, height: 1140 },
      order: 0,
      tone: null,
      frames: ['hero', 'about'],
    },
  ])(page)
}

/**
 * Draws marketing/states with a picked, a muted, and a current section, one
 * around each of its three frames, so each tone's strip sits beside the next.
 */
const tonedSections = sectionsOn(
  'marketing/states',
  (
    [
      ['pick', 'picked', 'free', 0],
      ['set-aside', 'muted', 'colors', 470],
      ['next-round', 'current', 'sized', 940],
    ] as const
  ).map(([name, tone, frame, x], order) => ({
    name,
    box: { x: x - 24, y: -200, width: 438, height: 1068 },
    order,
    tone,
    frames: [frame],
  })),
)

/**
 * Draws marketing/states as a column of three sections 80 px apart, the first
 * folding two frames, the middle one picked, and the last empty, beside one a
 * phone wide, so zoomed out each strip crosses the frame above it.
 */
const stackedSections = sectionsOn(
  'marketing/states',
  [
    {
      name: 'question',
      box: { x: -40, y: -200, width: 3000, height: 1320 },
      order: 0,
      tone: null,
      frames: ['free', 'colors'],
    },
    {
      name: 'answer',
      box: { x: -40, y: 1200, width: 3000, height: 1320 },
      order: 1,
      tone: 'picked',
      frames: ['sized'],
    },
    {
      name: 'next-round',
      box: { x: -40, y: 2600, width: 3000, height: 1000 },
      order: 2,
      tone: null,
      frames: [],
    },
    {
      name: 'phone-only',
      box: { x: 3040, y: -200, width: 470, height: 1084 },
      order: 3,
      tone: null,
      frames: [],
    },
  ],
  {
    free: { x: 0, y: 0, width: 1920, height: 1080 },
    colors: { x: 2000, y: 0, width: 920, height: 1080 },
    sized: { x: 0, y: 1400, width: 1920, height: 1080 },
  },
)

/**
 * Once `ready` draws, zooms the canvas out by `notches` ctrl+wheel notches at
 * its center, as a pinch out does, waiting in an init script since `setup`
 * runs before the harness navigates.
 */
function zoomedOutOnLoad(
  ready: string,
  notches: number,
): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ ready, notches, frames }) => {
        if (window !== window.top) return
        let left = frames
        const zoom = () => {
          const viewport = document.querySelector(ready)
            ? document.querySelector('[data-layer]')?.parentElement
            : null
          if (!viewport) {
            if (--left > 0) requestAnimationFrame(zoom)
            else console.error(`${ready} never drew to zoom out from`)
            return
          }
          const {
            left: x,
            top: y,
            width,
            height,
          } = viewport.getBoundingClientRect()
          for (let notch = 0; notch < notches; notch++) {
            viewport.dispatchEvent(
              new WheelEvent('wheel', {
                deltaY: 300,
                ctrlKey: true,
                clientX: x + width / 2,
                clientY: y + height / 2,
                bubbles: true,
                cancelable: true,
              }),
            )
          }
        }
        document.addEventListener('DOMContentLoaded', zoom)
      },
      { ready, notches, frames: ROW_FRAMES },
    )
  }
}

/**
 * Adds `sections` to the page `ref` on every board the server sends, moving
 * each frame `boxes` names, so the tracked fixture holds no section.
 */
function sectionsOn(
  ref: string,
  sections: readonly SectionRecord[],
  boxes: Readonly<Record<string, SectionRecord['box']>> = {},
): (page: Page) => Promise<void> {
  return (page) =>
    page.routeWebSocket('**/api/live', (socket) => {
      const server = socket.connectToServer()
      server.onMessage((message) => {
        const parsed = JSON.parse(String(message)) as ServerMessage
        if (parsed.type !== 'board') {
          socket.send(message)
          return
        }
        const projects = parsed.data.projects.map((project) => ({
          ...project,
          pages: project.pages.map((shown) =>
            shown.ref === ref
              ? {
                  ...shown,
                  sections: [...sections],
                  frames: shown.frames.map((frame) => ({
                    ...frame,
                    box: boxes[frame.name] ?? frame.box,
                  })),
                }
              : shown,
          ),
        }))
        socket.send(
          JSON.stringify({ ...parsed, data: { ...parsed.data, projects } }),
        )
      })
      socket.onMessage((message) => server.send(wholeBoards(message)))
    })
}

/**
 * Once the server grants writes, double-clicks the canvas label of the frame
 * `ref` through the hit layer, as a mouse sends it, so its rename field
 * opens on the label.
 */
function labelRename(ref: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.addInitScript(
      ({ ready, ref, frames }) => {
        let left = frames
        const act = () => {
          const hit = document.querySelector('[data-hit-layer]')
          const label = document.querySelector(
            `[data-frame="${ref}"] > [title]`,
          )
          if (!document.querySelector(ready) || !hit || !label) {
            if (--left > 0) requestAnimationFrame(act)
            else console.error(`The ${ref} label never drew`)
            return
          }
          const box = label.getBoundingClientRect()
          const send = (target: EventTarget, type: string, detail: number) =>
            target.dispatchEvent(
              new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: box.left + 8,
                clientY: box.top + box.height / 2,
                detail,
              }),
            )
          for (const detail of [1, 2]) {
            send(hit, 'mousedown', detail)
            send(window, 'mouseup', detail)
            send(hit, 'click', detail)
          }
          send(hit, 'dblclick', 2)
        }
        document.addEventListener('DOMContentLoaded', act)
      },
      { ready: WRITES_GRANTED, ref, frames: ROW_FRAMES },
    )
  }
}

export function editingCases(theme: 'light' | 'dark'): CaptureCase[] {
  const themed = themedFor(theme)
  return [
    {
      section: 'marquee',
      theme,
      route: '/p/webapp/home',
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      // From above the hero's left edge to inside the about frame.
      setup: themed(onCanvas({ hold: { from: [-60, -80], to: [1700, 400] } })),
    },
    {
      // The same drag as the marquee above, cancelled with the button down.
      section: 'marquee-cancelled',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        onCanvas({
          hold: { from: [-60, -80], to: [1700, 400] },
          cancel: true,
        }),
      ),
    },
    {
      // An Ellipse held mid-drag in the hero, drawn in the fill it lands in.
      section: 'shape-draft',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          pressOnLoad('^Shapes$'),
          ellipseHeld('webapp/home/hero'),
          readyWhen('[data-shape-draft]'),
        ),
      ),
    },
    {
      // A shape held over bare canvas, wearing the ghost of the frame a release makes.
      section: 'drop-ghost-element',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame('marketing/states/free', '[data-name="Free shape"]'),
          heldOutOf('marketing/states/free'),
          readyWhen('[data-drop-ghost]'),
        ),
      ),
    },
    {
      // A shape held with Alt down, the original under its outline and the copy's picture where it lands.
      section: 'drag-copy',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame('marketing/states/free', '[data-name="Free shape"]'),
          heldBy('marketing/states/free', { x: 180, y: -40, alt: true }),
          readyWhen('[data-drag-picture] img:not([hidden])'),
        ),
      ),
    },
    {
      // A shape held over the frame beside its own, its ghost an outline with no picture.
      section: 'drag-over-frame',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame('marketing/states/free', '[data-name="Free shape"]'),
          heldBy('marketing/states/free', { x: 600, y: 260 }),
          readyWhen('[data-element-ghost]'),
        ),
      ),
    },
    {
      // A shape in no auto layout held where a release lands it, its outline on it and no line drawn.
      section: 'drag-free',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          shapesInFlow('plain'),
          elementInFrame('marketing/states/free', '[data-name="Free shape"]'),
          heldBy('marketing/states/free', { x: 200, y: -40 }),
          readyWhen('[data-layer][data-carrying]'),
        ),
      ),
    },
    {
      // A title held past its first sibling in a column, the siblings slid up and the line at the drop.
      section: 'drag-reorder',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          shapesInFlow('flex'),
          elementInFrame('marketing/states/free', 'h1'),
          heldBy('marketing/states/free', { x: 0, y: 90 }),
          readyWhen('[data-drop-line]'),
        ),
      ),
    },
    // Light alone, since the empty Text it leaves in the copy would list in a later dark shot.
    ...(theme === 'light'
      ? [
          {
            // A Text clicked into the landing's bare canvas, its hint under the edit ring with no marks or chip, under the change toast the earlier writers leave.
            section: 'new-text-caret',
            theme,
            route: '/p/marketing/launch',
            evidence: true,
            writes: 'board' as const,
            excludeViewports: STATE_ONLY,
            mask: [AVATAR],
            setup: themed(
              both(
                asWriter,
                pressOnLoad('^Text$'),
                newTextOpen('marketing/launch/landing'),
                readyWhen('[data-new-text-open] [data-element-editing]'),
              ),
            ),
          },
        ]
      : []),
    {
      // The hero's headline opened by double-clicks, one level per press, a line added with Enter.
      section: 'text-edit-lines',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          textLinesHeld('webapp/home/hero'),
          readyWhen('[data-text-lines-held]'),
        ),
      ),
    },
    {
      // The hero's headline opened by double-clicks, one level per press, typed into at a caret a press placed at its start.
      section: 'text-edit-caret',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          textCaretHeld('webapp/home/hero'),
          readyWhen('[data-text-caret-held]'),
        ),
      ),
    },
    {
      // The words after the caption's command opened by double-clicks, one level per press, the command left shut.
      section: 'text-edit-run',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          wordsAroundCommandOnHero,
          textRunHeld('webapp/home/hero'),
          readyWhen('[data-text-run-held]'),
        ),
      ),
    },
    {
      // A section dragged by its name, then put back with the button down.
      section: 'section-move-cancelled',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          sectionOnHome,
          onCanvas({
            select: ['webapp/home/hero'],
            awaitWrite: true,
            // The strip sits above the section's edge.
            hold: { from: [-30, -210], to: [90, -130] },
            cancel: true,
          }),
          readyWhen('[data-section="onboarding"]'),
        ),
      ),
    },
    {
      // A picked, a muted, and a current section, each strip carrying its tone and name.
      section: 'section-tones',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(tonedSections, readyWhen('[data-section-tone="current"]')),
      ),
    },
    {
      // Zoomed out past the 200 px pad, each frame label folds into its strip.
      section: 'section-ribbon-fold',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          tonedSections,
          zoomedOutOnLoad('[data-section-tone="current"]', 10),
          readyWhen('[data-frame][data-label-folded]'),
        ),
      ),
    },
    ...(
      [
        // Near 6% each strip crosses the frame above it, one counting two frames and their finding.
        ['section-strip-low-zoom', 7],
        // Near 11% the frame names keep their place under the strips.
        ['section-strip-mid-zoom', 4],
      ] as const
    ).map(([section, notches]) => ({
      section,
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          stackedSections,
          zoomedOutOnLoad('[data-section="phone-only"]', notches),
          readyWhen('[data-section="phone-only"]'),
        ),
      ),
    })),
    {
      // A frame folded beside another shows its own label under the strip while hovered.
      section: 'section-strip-hover',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          stackedSections,
          zoomedOutOnLoad('[data-section="phone-only"]', 7),
          hoverOnLoad(
            '[data-frame="marketing/states/free"][data-label-folded]',
          ),
          readyWhen('[data-label-hover][data-label-folded="shared"]'),
        ),
      ),
    },
    {
      section: 'snap',
      theme,
      route: '/p/webapp/home',
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      // Hero lands 3 px below about's top, so it snaps and draws the guide.
      setup: themed(
        both(
          asWriter,
          onCanvas({
            select: ['webapp/home/hero'],
            awaitWrite: true,
            hold: { from: [700, 450], to: [660, 453] },
          }),
        ),
      ),
    },
    {
      section: 'element-select',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(headlineOnHero),
    },
    {
      // The headline open for typing, ringed off its glyphs with no marks or chip.
      section: 'element-text-edit',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          headlineOnHero,
          editSelected,
          readyWhen('[data-element-editing]'),
        ),
      ),
    },
    {
      // An arrow key moved the Decoration row's focus ring off its lit button.
      section: 'segmented-focus',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          headlineOnHero,
          actWhen(
            'button[aria-label="Type details"]:not([disabled])',
            'Type details',
            'click',
          ),
          focusOnLoad(
            '[aria-labelledby="type-details-decoration"] button',
            'ArrowRight',
          ),
          readyWhen(
            '[aria-labelledby="type-details-decoration"] button:nth-child(2):focus-visible',
            // The first button's tooltip, still closing, would overlap the second's.
            '[data-slot="tooltip-content"][data-closed]',
          ),
        ),
      ),
    },
    {
      // Focus on the Play half opens its tooltip, naming the P key.
      section: 'mode-tooltip',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          focusOnLoad('button[aria-pressed]:has(.lucide-play)'),
          readyWhen('[data-slot="tooltip-content"]'),
        ),
      ),
    },
    {
      // A Free headline dragged and released, its outline and size chip held at the drop.
      section: 'free-drag-held',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          freeHeadlineOnHero,
          freeDragReleased,
          readyWhen('[data-free-dropped]'),
        ),
      ),
    },
    {
      // A container wears its four marks, as a shape does.
      section: 'corner-marks-container',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame('marketing/states/free', '[data-name="Column"]', true),
          readyWhen('[data-element-selection]'),
        ),
      ),
    },
    ...(
      [
        // Text 21px tall, its outline and hugging chip with no marks under 24px.
        ['corner-marks-text', 'free', '[data-name="Free text"]'],
        // An image and a video wearing their marks, both sides in px.
        ['corner-marks-image', 'free', '[data-name="Free image"]'],
        ['corner-marks-video', 'free', '[data-name="Free video"]'],
        // A shape keeps its marks and its size.
        ['corner-marks-shape', 'free', '[data-name="Free shape"]'],
        // Text at the width a corner writes, wrapping with its height hugging.
        ['corner-resized-text', 'sized', '[data-name="Sized text"]'],
        // An image and a video at the size a corner writes, stating both sides.
        ['corner-resized-image', 'sized', '[data-name="Sized image"]'],
        ['corner-resized-video', 'sized', '[data-name="Sized video"]'],
      ] as const
    ).map(([section, frame, target]) => ({
      section,
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame(`marketing/states/${frame}`, target),
          readyWhen('[data-element-selection]'),
        ),
      ),
    })),
    ...(
      [
        // A video wearing the media bar inside its bottom edge, the Video section and its four switches in the inspector.
        ['media-video', '[data-name="Free video"]'],
        // An audio player wearing the bar under it, the section named Audio with no Controls switch.
        ['media-audio', '[data-name="Free audio"]'],
      ] as const
    ).map(([section, target]) => ({
      section,
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementInFrame('marketing/states/free', target),
          readyWhen('[data-media-bar]'),
        ),
      ),
    })),
    ...(
      [
        // Text, a shape, and an image: Mixed sizes, Typography 1 of 3, Fill 2 of 3.
        [
          'multi-elements',
          [
            '[data-name="Free text"]',
            '[data-name="Free shape"]',
            '[data-name="Free image"]',
          ],
        ],
        // An image and a video sharing one size, with no type or fill to count.
        [
          'multi-elements-shared',
          ['[data-name="Free image"]', '[data-name="Free video"]'],
        ],
      ] as const
    ).map(([section, targets]) => ({
      section,
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          elementsInFrame('marketing/states/free', targets),
          readyWhen('[data-elements-picked]'),
        ),
      ),
    })),
    {
      // A marquee held mid-drag inside the selected frame, what it touches outlined.
      section: 'multi-elements-marquee',
      theme,
      route: '/p/marketing/states',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          onCanvas({ select: ['marketing/states/free'] }),
          innerMarqueeHeld('marketing/states/free'),
          readyWhen('[data-marquee-held]'),
        ),
      ),
    },
    {
      // A box a drag past its opposite corner flipped on both axes, selected with its marks.
      section: 'flip-drag',
      writes: 'board',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          freeBoxOnHero(640, `${ONE_CORNER}; scale: -1 -1`),
          noAgentChanges,
          asWriter,
          elementInFrame('webapp/home/hero', '[data-name="Box"]'),
          readyWhen('[data-element-selection] [data-element-corner]'),
        ),
      ),
    },
    {
      // The same box held mid-turn from outside its corner, the chip reading the angle.
      section: 'turning',
      writes: 'board',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          freeBoxOnHero(640, ONE_CORNER),
          noAgentChanges,
          asWriter,
          elementInFrame('webapp/home/hero', '[data-name="Box"]'),
          turnHeld,
          readyWhen('[data-element-turning]'),
        ),
      ),
    },
    {
      // A Free box running 60 px past the hero's right edge, ghosted there while the hero is selected.
      section: 'free-drag-ghost',
      writes: 'board',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          freeBoxOnHero(1340),
          noAgentChanges,
          onCanvas({ select: ['webapp/home/hero'] }),
          readyWhen(
            'body:has([data-findings-badge="webapp/home/hero"]) [data-element-ghost] > img',
          ),
        ),
      ),
    },
    {
      // A section around both frames, its box on the canvas and its row in Layers.
      section: 'sections',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(sectionOnHome, readyWhen('[data-section="onboarding"]')),
      ),
    },
    {
      section: 'layers-expanded',
      theme,
      route: '/p/webapp/home',
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          onCanvas({ select: ['webapp/home/hero'] }),
          pressOnLoad('^Show the elements of hero$'),
        ),
      ),
    },
    {
      // The hero selected, and a hidden sketch at the bottom.
      section: 'layers-rows',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          hiddenSketch,
          onCanvas({ select: ['webapp/home/hero'] }),
          readyWhen('li[aria-label="sketch, hidden"]'),
        ),
      ),
    },
    {
      // Two of hero's elements selected, the Caption between them and the frame row untinted.
      section: 'layers-selected',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          twoLayersSelected,
          readyWhen(
            'ul[aria-label="Elements of hero"] li:has([aria-current="true"]) ~ li:has([aria-current="true"])',
          ),
        ),
      ),
    },
    {
      // The pointer resting on hero's first element row, which outlines that element in the frame.
      section: 'layers-hover',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          onCanvas({ select: ['webapp/home/hero'] }),
          pressOnLoad('^Show the elements of hero$'),
          hoverOnLoad('ul[aria-label="Elements of hero"] > li'),
          readyWhen('[data-element-hover]'),
        ),
      ),
    },
    {
      // The pointer resting on the Caption row, which outlines the Caption and dots its Command.
      section: 'layers-hover-children',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          onCanvas({ select: ['webapp/home/hero'] }),
          pressOnLoad('^Show the elements of hero$'),
          hoverOnLoad('ul[aria-label="Elements of hero"] > li:nth-of-type(2)'),
          readyWhen('[data-element-hover-child]'),
        ),
      ),
    },
    {
      // The Headline selected, the Caption row hovered, and Alt held, which draws the gap between them.
      section: 'alt-distances',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          headlineOnHero,
          hoverOnLoad('ul[aria-label="Elements of hero"] > li:nth-of-type(2)'),
          keyDownWhen(
            '[data-element-selection] ~ * [data-element-hover], [data-element-hover]',
            'Alt',
          ),
          readyWhen('[data-distance-tag]'),
        ),
      ),
    },
    {
      // Hero's Headline locked and focused, its Caption hidden, and the Caption's child dimmed with it.
      section: 'layers-flags',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          flaggedRows,
          readyWhen(
            'ul[aria-label="Elements of hero"] li[aria-label="Command, hidden"]',
          ),
        ),
      ),
    },
    {
      // Hero's row focused with no pointer press, so it draws the keyboard ring.
      section: 'focus-ring-keyboard',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          focusHeroRow(false),
          readyWhen('button[aria-label="Select hero"]:focus-visible'),
        ),
      ),
    },
    {
      // Hero's row focused after a pointer press, so it carries the mark and draws no ring.
      section: 'focus-ring-clicked',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          focusHeroRow(true),
          readyWhen('button[aria-label="Select hero"][data-pointer-focus]'),
        ),
      ),
    },
    {
      section: 'layers-rename',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          actWhen(WRITES_GRANTED, 'Select hero', 'dblclick'),
          readyWhen('input[aria-label="Rename frame hero"]'),
        ),
      ),
    },
    {
      section: 'label-rename',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          labelRename('webapp/home/hero'),
          readyWhen('[data-notes-layer] input[aria-label="Rename frame hero"]'),
        ),
      ),
    },
    {
      section: 'frame-presets',
      theme,
      route: '/p/webapp/home',
      evidence: true,
      excludeViewports: STATE_ONLY,
      mask: [AVATAR],
      setup: themed(
        both(
          asWriter,
          actWhen(WRITES_GRANTED, 'Frame', 'click'),
          readyWhen('[role="radiogroup"]'),
        ),
      ),
    },
  ]
}
