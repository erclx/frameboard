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
  '<style>.btn { color: rgb(1, 2, 3) } .bar .btn { padding: 4px } .bar .btn .icon { width: 8px } .tip + .btn { margin: 9px } .other { color: red } .light .btn { border-width: 1px } .bar:hover .btn { opacity: 0.5 } [data-theme="dark"] .btn { color: rgb(9, 9, 9) }</style>'

/** `site/home/hero` holding `body`, under `STYLE`, with `files` beside it, its record, and its hash. */
async function heroOf(body: string, files: Record<string, string> = {}) {
  board = writeBoard({
    'site/home/hero.html': `<!doctype html><html lang="en"><head><title>hero</title>${STYLE}</head><body>${body}</body></html>`,
    ...files,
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

const noRules: LiftRules = async () => ({ css: '', dropped: [], sheets: [] })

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

  it('links each kit sheet the lift found ahead of the main’s own style', async () => {
    const { root, frame, hash } = await heroOf('<button>Go</button>')
    const kit: LiftRules = async () => ({
      css: ':host { display: contents; }',
      dropped: [],
      sheets: ['../kits/sketch/kit.css'],
    })

    await addComponent(root, frame, { index: 5, hash, name: 'fb-go' }, kit)

    expect(
      readFileSync(join(root, 'site/assets/components/fb-go.html'), 'utf8'),
    ).toContain(
      '<head>\n<link rel="stylesheet" href="../kits/sketch/kit.css">\n<style>',
    )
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

  it('leaves a placed element’s place on its copy, its main keeping the look alone', async () => {
    const { root, frame, hash } = await heroOf(
      '<div data-name="Card" style="position: absolute; left: 40px; top: 60px; width: 300px; padding: 8px"><i></i></div>',
    )
    const placed: LiftRules = async () => ({
      ...(await noRules(frame, 5)),
      place: { left: 40, top: 60 },
    })

    await addComponent(root, frame, { index: 5, hash, name: 'fb-card' }, placed)

    expect(readFileSync(frame.path, 'utf8')).toContain(
      '<body><fb-card data-name="Card" style="position: absolute; left: 40px; top: 60px; display: block"></fb-card></body>',
    )
    expect(
      readFileSync(join(root, 'site/assets/components/fb-card.html'), 'utf8'),
    ).toContain(
      '<div data-name="Card" style="position: relative; width: 300px; padding: 8px; inset: auto"><i></i></div>',
    )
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
      return { css: '', dropped: [], sheets: [] }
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
    async function lifted(
      body: string,
      index: number,
      files: Record<string, string> = {},
    ) {
      const { root, frame } = await heroOf(body, files)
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

    describe('where its copy stands', () => {
      const placeOf = async (body: string, index = 5) =>
        (await lifted(body, index)).place

      it('reads the place an element’s own style gives it, its margin left in the main', async () => {
        expect(
          await placeOf(
            '<div style="position: absolute; left: 40px; top: 60px; width: 80px; height: 24px; margin: 5px"></div>',
          ),
        ).toEqual({ left: 40, top: 60 })
      })

      it('reads the corner a rule centers an element on', async () => {
        expect(
          await placeOf(
            '<style>.dialog { position: absolute; left: 200px; top: 100px; width: 80px; height: 40px; transform: translate(-50%, -50%) }</style><div class="dialog"></div>',
            6,
          ),
        ).toEqual({ left: 160, top: 80 })
      })

      it('keeps the box of an element its insets alone stretch', async () => {
        expect(
          await placeOf(
            '<main style="position: relative; width: 400px; height: 300px"><section style="position: absolute; inset: 10px"></section></main>',
            6,
          ),
        ).toEqual({ left: 10, top: 10, width: 380, size: { height: 280 } })
      })

      it('answers none for an element in the flow', async () => {
        expect(
          await placeOf('<div style="height: 40px"></div>'),
        ).toBeUndefined()
      })
    })

    it('drops a rule only a sibling outside the element reaches, naming it', async () => {
      const { dropped } = await lifted(
        '<div class="bar"><span class="tip"></span><button class="btn"></button></div>',
        7,
      )

      expect(dropped[0]).toBe('.tip + .btn')
    })

    it('drops a rule an outside theme or hover gates, reading dark as well as light', async () => {
      const { css, dropped } = await lifted(
        '<div class="bar"><button class="btn"></button></div>',
        6,
      )

      expect(dropped).toEqual([
        '.light .btn',
        '.bar:hover .btn',
        '[data-theme="dark"] .btn',
      ])
      expect(css).not.toContain('border-width')
      expect(css).not.toContain('opacity')
    })

    it('links the kit sheet a frame draws the element with', async () => {
      const { sheets } = await lifted(
        '<button class="kit-button"></button>',
        5,
        {
          'site/home/layout.json': JSON.stringify({
            version: 1,
            frames: { hero: { kit: 'sketch' } },
          }),
          'site/assets/kits/sketch/kit.json': '{ "version": 1 }',
          'site/assets/kits/sketch/tokens.css': ':root { --ink: #111 }',
          'site/assets/kits/sketch/kit.css': '.kit-button { color: red }',
        },
      )

      expect(sheets).toEqual(['../kits/sketch/kit.css'])
    })

    it('links no kit sheet for a frame naming no kit', async () => {
      const { sheets } = await lifted('<button class="btn"></button>', 5)

      expect(sheets).toEqual([])
    })
  },
)
