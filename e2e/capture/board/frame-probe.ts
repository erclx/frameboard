import type { Page } from '@playwright/test'

/** An element's box inside its frame, with what a capture script reads off it. */
export interface ProbedElement {
  left: number
  top: number
  bottom: number
  width: number
  height: number
  /** Whether the frame has the element open for typing. */
  editing: boolean
  /** Whether a bare caret, with nothing selected, sits at the element's start. */
  caretAtStart: boolean
  /** The element's text, which a typing capture waits to see land. */
  text: string
  /** The box of the element's last child node, such as the words after a `code`. */
  lastRun: { left: number; top: number; width: number; height: number } | null
}

/** What a frame last reported of itself. */
export interface FrameReport {
  /** The frame's viewport width, which a board box divides by for its zoom. */
  width: number
  /** Whether every video in the page has decoded a frame. */
  videosDecoded: boolean
  /** Whether every 3D model has loaded and the page has run freely since, for `MODEL_FRAMES` frames. */
  modelsDrawn: boolean
  /** The page's first running animation, null while it runs none. */
  animation: { playState: string; currentTime: number | null } | null
  /** Each probed selector's first match, null where nothing matches. */
  elements: Record<string, ProbedElement | null>
}

/** The board page's reader, installed by `probeFrames`. */
export interface ProbeWindow {
  frameReport: (iframe: HTMLIFrameElement) => FrameReport | null
  frameAct: (iframe: HTMLIFrameElement, act: FrameAct) => void
}

/** What a capture script asks a frame to do inside its own page. */
export interface FrameAct {
  /** Puts the caret at the end of `selector`, presses Enter, then pastes `text`. */
  type: string
  text: string
  /** Pastes at the caret where it already sits, with no Enter, as a typist does after placing it. */
  atCaret?: boolean
}

/** How many frames a loaded model must hold, since its first paint can hold the page for seconds. */
const MODEL_FRAMES = 10

const PROBE = 'capture-probe'
const ACT = 'capture-act'

/**
 * Lets a board capture script read and drive frames on their own port. Each
 * frame reports `selectors` every animation frame for `frames` frames, read
 * on the board through `window.frameReport`.
 */
export async function probeFrames(
  page: Page,
  selectors: string[],
  frames: number,
): Promise<void> {
  await page.addInitScript(
    ({ selectors, frames, modelFrames, PROBE, ACT }) => {
      if (window === window.top) {
        const reports = new Map<MessageEventSource, Record<string, unknown>>()
        addEventListener('message', (event) => {
          const data = event.data as { tag?: unknown; report?: unknown }
          if (data?.tag !== PROBE || !event.source) return
          const report = data.report as { elements: object }
          const held = reports.get(event.source) as
            | { elements: object }
            | undefined
          // Two cases can probe one frame, so their elements gather.
          reports.set(event.source, {
            ...report,
            elements: { ...held?.elements, ...report.elements },
          })
        })
        Object.assign(window, {
          frameReport: (iframe: HTMLIFrameElement) =>
            (iframe.contentWindow && reports.get(iframe.contentWindow)) ?? null,
          frameAct: (iframe: HTMLIFrameElement, act: unknown) =>
            iframe.contentWindow?.postMessage({ tag: ACT, act }, '*'),
        })
        return
      }
      const box = (rect: DOMRect) => ({
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      })
      const lastRun = (element: Element) => {
        const last = element.lastChild
        if (!last) return null
        const range = document.createRange()
        range.selectNodeContents(last)
        return box(range.getBoundingClientRect())
      }
      addEventListener('message', (event) => {
        const data = event.data as {
          tag?: unknown
          act?: { type: string; text: string; atCaret?: boolean }
        }
        if (event.source !== parent || data?.tag !== ACT || !data.act) return
        const element = document.querySelector<HTMLElement>(data.act.type)
        if (!element) return
        if (!data.act.atCaret) {
          const end = document.createRange()
          end.selectNodeContents(element)
          end.collapse(false)
          getSelection()?.removeAllRanges()
          getSelection()?.addRange(end)
          element.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
          )
        }
        const pasted = new DataTransfer()
        pasted.setData('text/plain', data.act.text)
        element.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true }),
        )
      })
      const caretAtStart = (element: Element) => {
        const held = getSelection()
        return (
          held !== null &&
          held.isCollapsed &&
          held.anchorOffset === 0 &&
          element.contains(held.anchorNode)
        )
      }
      let left = frames
      let loaded = 0
      const report = () => {
        // A viewer the page never defines has no `loaded`, so it holds nothing up.
        const loading = [
          ...document.querySelectorAll<HTMLElement & { loaded?: boolean }>(
            'model-viewer',
          ),
        ].some((model) => model.loaded === false)
        loaded = loading ? 0 : loaded + 1
        const animation = document.getAnimations()[0]
        parent.postMessage(
          {
            tag: PROBE,
            report: {
              width: innerWidth,
              videosDecoded: [...document.querySelectorAll('video')].every(
                (video) => video.readyState >= 2,
              ),
              modelsDrawn: loaded >= modelFrames,
              animation: animation
                ? {
                    playState: animation.playState,
                    currentTime:
                      animation.currentTime === null
                        ? null
                        : Number(animation.currentTime),
                  }
                : null,
              elements: Object.fromEntries(
                selectors.map((selector) => {
                  const element = document.querySelector(selector)
                  return [
                    selector,
                    element && {
                      ...box(element.getBoundingClientRect()),
                      editing: element.hasAttribute('data-frameboard-editing'),
                      caretAtStart: caretAtStart(element),
                      text: element.textContent ?? '',
                      lastRun: lastRun(element),
                    },
                  ]
                }),
              ),
            },
          },
          '*',
        )
        if (--left > 0) requestAnimationFrame(report)
      }
      document.addEventListener('DOMContentLoaded', report)
    },
    { selectors, frames, modelFrames: MODEL_FRAMES, PROBE, ACT },
  )
}
