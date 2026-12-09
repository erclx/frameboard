import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, describe, expect, it } from 'vitest'

import { readFrame } from '@/server/board/frames'
import { startFrameHost } from '@/server/capture/host'
import { contentHash } from '@/server/edit/address'

import {
  launchShellOrNull,
  requireShell,
  SHELL_TEST_TIMEOUT_MS,
} from '../../../test/support/headless-shell'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { addComponent, type LiftRules, liftThrough } from './lift'

let board: TempBoard | undefined

afterEach(() => {
  board?.cleanup()
  board = undefined
})

const STYLE =
  '<style>.btn { color: rgb(1, 2, 3) } .bar .btn { padding: 4px } .bar .btn .icon { width: 8px } .tip + .btn { margin: 9px } .other { color: red }</style>'

/** `site/home/hero` holding `body`, under `STYLE`, with its record and hash. */
async function heroOf(body: string) {
  board = writeBoard({
    'site/home/hero.html': `<!doctype html><html lang="en"><head><title>hero</title>${STYLE}</head><body>${body}</body></html>`,
  })
  const frame = await readFrame(board.root, 'site/home/hero', {
    cwd: board.root,
  })
  return {
    root: board.root,
    frame,
    hash: contentHash(readFileSync(frame.path)),
  }
}

const noRules: LiftRules = async () => ({ css: '', dropped: [] })

describe('addComponent', () => {
  it('swaps a text-only element for a copy carrying its text, and slots that text in the main', async () => {
    const { root, frame, hash } = await heroOf(
      '<div class="bar"><button class="btn" data-name="Save">Save</button></div>',
    )

    const result = await addComponent(
      root,
      frame,
      { index: 6, hash, name: 'fb-button' },
      noRules,
    )

    expect(readFileSync(frame.path, 'utf8')).toContain(
      '<div class="bar"><fb-button data-name="Save">Save</fb-button></div>',
    )
    expect(
      readFileSync(join(root, 'site/assets/components/fb-button.html'), 'utf8'),
    ).toContain(
      '<button class="btn" data-name="Save"><slot>Save</slot></button>',
    )
    expect(result).toMatchObject({
      ref: 'site/home/hero',
      name: 'fb-button',
      path: 'assets/components/fb-button.html',
      index: 6,
      hash: contentHash(readFileSync(frame.path)),
    })
  })

  it('keeps an element holding other elements whole in the main, its copy empty', async () => {
    const { root, frame, hash } = await heroOf(
      '<div class="card"><h2>Title</h2></div>',
    )

    await addComponent(
      root,
      frame,
      { index: 5, hash, name: 'fb-card' },
      noRules,
    )

    expect(readFileSync(frame.path, 'utf8')).toContain(
      '<body><fb-card></fb-card></body>',
    )
    expect(
      readFileSync(join(root, 'site/assets/components/fb-card.html'), 'utf8'),
    ).toContain('<div class="card"><h2>Title</h2></div>')
  })

  it('refuses a name no custom element may take and writes nothing', async () => {
    const { root, frame, hash } = await heroOf('<button>Go</button>')

    const adding = addComponent(
      root,
      frame,
      { index: 5, hash, name: 'Button' },
      noRules,
    )

    await expect(adding).rejects.toMatchObject({
      code: 'invalid-component-name',
    })
    expect(contentHash(readFileSync(frame.path))).toBe(hash)
  })

  it('refuses a name the project already holds a main under, leaving the frame and the main', async () => {
    const { root, frame, hash } = await heroOf('<button>Go</button>')
    await addComponent(root, frame, { index: 5, hash, name: 'fb-go' }, noRules)
    const after = contentHash(readFileSync(frame.path))

    const adding = addComponent(
      root,
      frame,
      { index: 5, hash: after, name: 'fb-go' },
      noRules,
    )

    await expect(adding).rejects.toMatchObject({ code: 'component-exists' })
    expect(contentHash(readFileSync(frame.path))).toBe(after)
  })

  it('refuses a hash the frame no longer has and writes no main', async () => {
    const { root, frame } = await heroOf('<button>Go</button>')

    const adding = addComponent(
      root,
      frame,
      { index: 5, hash: contentHash('<p>old</p>'), name: 'fb-go' },
      noRules,
    )

    await expect(adding).rejects.toMatchObject({ code: 'stale-address' })
    expect(existsSync(join(root, 'site/assets/components/fb-go.html'))).toBe(
      false,
    )
  })

  it('takes the main back when the frame changes during the lift', async () => {
    const { root, frame, hash } = await heroOf('<button>Go</button>')
    const meanwhile: LiftRules = async () => {
      await import('node:fs').then(({ writeFileSync }) =>
        writeFileSync(frame.path, '<p>rewritten</p>'),
      )
      return { css: '', dropped: [] }
    }

    const adding = addComponent(
      root,
      frame,
      { index: 5, hash, name: 'fb-go' },
      meanwhile,
    )

    await expect(adding).rejects.toMatchObject({ code: 'stale-address' })
    expect(existsSync(join(root, 'site/assets/components/fb-go.html'))).toBe(
      false,
    )
  })
})

const shell = await launchShellOrNull()

afterAll(async () => {
  await shell?.close()
})

describe.skipIf(shell === null)(
  'liftThrough',
  { timeout: SHELL_TEST_TIMEOUT_MS },
  () => {
    async function lifted(body: string, index: number) {
      const { root, frame } = await heroOf(body)
      const faces = mkdtempSync(join(tmpdir(), 'frameboard-faces-'))
      const host = await startFrameHost({ root, facesDir: faces })
      try {
        return await liftThrough(requireShell(shell), host.url)(frame, index)
      } finally {
        await host.close()
        rmSync(faces, { recursive: true, force: true })
      }
    }

    it("keeps the frame's rules reaching the element, its outside context rewritten to :host", async () => {
      const { css } = await lifted(
        '<div class="bar"><span class="tip"></span><button class="btn"><i class="icon"></i></button></div>',
        7,
      )

      expect(css.split('\n')).toEqual([
        ':host { display: contents; }',
        '.btn { color: rgb(1, 2, 3); }',
        ':host .btn { padding: 4px; }',
        ':host .btn .icon { width: 8px; }',
      ])
    })

    it('drops a rule only a sibling outside the element reaches, naming it', async () => {
      const { dropped } = await lifted(
        '<div class="bar"><span class="tip"></span><button class="btn"></button></div>',
        7,
      )

      expect(dropped).toEqual(['.tip + .btn'])
    })
  },
)
