import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CapturedImage } from '@/server/capture/images'
import { FrameboardError } from '@/shared/errors'
import { captureResultSchema } from '@/shared/records/capture'

import { cli } from '../../../test/support/cli'
import { launchShellOrNull } from '../../../test/support/headless-shell'
import { type TempBoard, writeBoard } from '../../../test/support/temp-board'

// The writer stands in for the browser, so these cases run the verb's own
// parsing, resolution, and envelope with no browser installed.
vi.mock('@/server/capture/host', () => ({
  withFrameHost: (
    _root: string,
    _purpose: string,
    run: (browser: unknown, baseUrl: string) => Promise<unknown>,
  ) => run({}, 'http://127.0.0.1:1'),
}))
vi.mock('@/server/capture/images', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/capture/images')>()
  // Files land as the real writer lands them, for a prune to find.
  function land<T extends { path: string }>(images: T[]): T[] {
    for (const { path } of images) {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, 'png')
    }
    return images
  }
  return {
    ...real,
    captureFrameImages: async (
      _browser: unknown,
      {
        frames,
        themes,
        out,
        scale,
        scroll,
      }: Parameters<typeof real.captureFrameImages>[1],
    ) => {
      if (frames.some((frame) => frame.name === 'broken')) {
        throw new FrameboardError('font-missing', 'broken asks for no face.')
      }
      return land(
        frames.flatMap((frame) =>
          themes.map((theme) => ({
            ref: frame.ref,
            theme,
            path: real.frameImagePath(out, frame, theme, scale, scroll),
            width: frame.box.width,
            height: frame.box.height,
            scale,
          })),
        ),
      )
    },
    captureMotionImages: async (
      _browser: unknown,
      {
        frame,
        themes,
        out,
        scale,
        timing,
      }: Parameters<typeof real.captureMotionImages>[1],
    ) => ({
      images: themes.flatMap((theme): CapturedImage[] =>
        'at' in timing
          ? timing.at.map((at) => ({
              ref: frame.ref,
              theme,
              path: real.frameImagePath(
                out,
                frame,
                theme,
                scale,
                undefined,
                undefined,
                { at },
              ),
              width: frame.box.width,
              height: frame.box.height,
              scale: scale ?? 1,
              at,
            }))
          : [
              {
                ref: frame.ref,
                theme,
                path: real.frameImagePath(
                  out,
                  frame,
                  theme,
                  scale,
                  undefined,
                  undefined,
                  timing,
                ),
                width: 1,
                height: 1,
                scale: scale ?? 1,
                moments: [0],
              },
            ],
      ),
      motion: { source: 'css' as const, duration: 2000 },
    }),
    captureComposites: async (
      _browser: unknown,
      {
        pages,
        themes,
        out,
        scale,
      }: Parameters<typeof real.captureComposites>[1],
    ) =>
      land(
        pages.flatMap((page) =>
          themes.map((theme) => ({
            ref: page.ref,
            theme,
            path: real.compositeImagePath(out, page, theme, scale),
            width: 1,
            height: 1,
            scale,
          })),
        ),
      ),
  }
})

vi.mock('@/server/capture/section-image', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('@/server/capture/section-image')>()
  return {
    ...real,
    captureSectionImages: async (
      _browser: unknown,
      {
        shown: { page, section },
        themes,
        out,
        scale,
      }: Parameters<typeof real.captureSectionImages>[1],
    ) =>
      themes.map((theme) => ({
        ref: page.ref,
        section: section.name,
        theme,
        path: real.sectionImagePath(out, page, section, theme, scale),
        width: 1,
        height: 1,
        scale,
      })),
  }
})

const shell = await launchShellOrNull()
await shell?.close()

const PAGE = {
  'studio/home/hero.html': '<p>Hello</p>',
  'studio/home/about.html': '<p>About</p>',
  'studio/home/secret.html': '<p>Hidden</p>',
  'studio/home/layout.json': JSON.stringify({
    version: 1,
    frames: {
      hero: { x: 0, y: 0, width: 400, height: 300, order: 0 },
      about: { x: 480, y: 0, width: 400, height: 300, order: 1 },
      secret: { x: 0, y: 400, width: 400, height: 300, order: 2, hidden: true },
    },
  }),
}

const SCROLL_HERO = {
  'studio/home/hero.html': '<p>Hello</p>',
  'studio/home/layout.json': JSON.stringify({
    version: 1,
    frames: {
      hero: { x: 0, y: 0, width: 400, height: 300, order: 0, scroll: true },
    },
  }),
}

const PROJECT = {
  ...PAGE,
  'studio/project.json': JSON.stringify({
    version: 1,
    pages: ['home', 'archive', 'empty', 'basics'],
  }),
  'studio/archive/old.html': '<p>Old</p>',
  'studio/archive/layout.json': JSON.stringify({
    version: 1,
    frames: {
      old: { x: 0, y: 0, width: 400, height: 300, order: 0, hidden: true },
    },
  }),
  'studio/empty/layout.json': JSON.stringify({ version: 1, frames: {} }),
  'studio/basics/type.html': '<p>Type</p>',
}

const HERO = {
  'studio/home/hero.html': '<p>Hello</p>',
  'studio/home/layout.json': JSON.stringify({
    version: 1,
    frames: { hero: { x: 0, y: 0, width: 400, height: 300, order: 0 } },
  }),
}

describe('capture', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  function capture(args: string[]) {
    return cli(['capture', ...args, '--json'], { cwd: board.root })
  }

  it('returns one image per theme in a capture record', async () => {
    board = writeBoard(HERO)

    const run = await capture(['home/hero', '--out', 'shots'])

    expect(run.exitCode).toBe(0)
    expect(captureResultSchema.parse(run.json().data)).toEqual({
      images: [
        {
          ref: 'studio/home/hero',
          theme: 'light',
          path: join(board.root, 'shots/studio/home/hero.light.png'),
          width: 400,
          height: 300,
          scale: 1,
        },
        {
          ref: 'studio/home/hero',
          theme: 'dark',
          path: join(board.root, 'shots/studio/home/hero.dark.png'),
          width: 400,
          height: 300,
          scale: 1,
        },
      ],
    })
  })

  it("lands images in the board's ignored .run/captures/ with no --out", async () => {
    board = writeBoard(HERO)

    const run = await capture(['home/hero', '--theme', 'light'])

    expect(run.json().data).toMatchObject({
      images: [
        { path: join(board.root, '.run/captures/studio/home/hero.light.png') },
      ],
    })
    expect(readFileSync(join(board.root, '.run/.gitignore'), 'utf8')).toBe(
      '*\n',
    )
  })

  it('refuses frame-not-found, exit 3, for a frame the page lacks', async () => {
    board = writeBoard(HERO)

    const run = await capture(['home/missing'])

    expect(run.exitCode).toBe(3)
    expect(run.json().error?.code).toBe('frame-not-found')
    expect(existsSync(join(board.root, '.run'))).toBe(false)
  })

  it('refuses a theme outside light, dark, and both as usage', async () => {
    board = writeBoard(HERO)

    const run = await capture(['home/hero', '--theme', 'sepia'])

    expect(run.exitCode).toBe(2)
    expect(run.json().error?.code).toBe('usage')
  })

  it('names a scaled image with its scale and keeps the layout box', async () => {
    board = writeBoard(HERO)

    const run = await capture([
      'home/hero',
      '--theme',
      'light',
      '--scale',
      '2',
      '--out',
      'shots',
    ])

    expect(captureResultSchema.parse(run.json().data).images).toEqual([
      {
        ref: 'studio/home/hero',
        theme: 'light',
        path: join(board.root, 'shots/studio/home/hero.light@2x.png'),
        width: 400,
        height: 300,
        scale: 2,
      },
    ])
  })

  it('names a scaled composite with its scale', async () => {
    board = writeBoard(PAGE)

    const run = await capture([
      '--page',
      'home',
      '--composite',
      '--theme',
      'dark',
      '--scale',
      '3',
      '--out',
      'shots',
    ])

    expect(run.json().data).toMatchObject({
      images: [{ path: join(board.root, 'shots/studio/home.dark@3x.png') }],
    })
  })

  it.each(['0', '4', '1.5', '2x'])(
    'refuses a scale of %s as usage',
    async (scale) => {
      board = writeBoard(HERO)

      const run = await capture(['home/hero', '--scale', scale])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    },
  )

  it('captures every visible frame of a page with --page, leaving hidden ones out', async () => {
    board = writeBoard(PAGE)

    const run = await capture(['--page', 'home', '--theme', 'light'])

    expect(run.exitCode).toBe(0)
    expect(
      captureResultSchema
        .parse(run.json().data)
        .images.map((image) => image.ref),
    ).toEqual(['studio/home/hero', 'studio/home/about'])
  })

  it('reads a two-part --page as a project and page', async () => {
    board = writeBoard(PAGE)

    const run = await capture(['--page', 'studio/home', '--theme', 'light'])

    expect(run.exitCode).toBe(0)
  })

  it('writes one composite per theme with --composite', async () => {
    board = writeBoard(PAGE)

    const run = await capture([
      '--page',
      'home',
      '--composite',
      '--out',
      'shots',
    ])

    expect(run.json().data).toEqual({
      images: [
        expect.objectContaining({
          ref: 'studio/home',
          theme: 'light',
          path: join(board.root, 'shots/studio/home.light.png'),
        }),
        expect.objectContaining({
          ref: 'studio/home',
          theme: 'dark',
          path: join(board.root, 'shots/studio/home.dark.png'),
        }),
      ],
    })
  })

  it('captures nothing from a page holding only hidden frames', async () => {
    board = writeBoard({
      'studio/home/secret.html': '<p>Hidden</p>',
      'studio/home/layout.json': JSON.stringify({
        version: 1,
        frames: {
          secret: {
            x: 0,
            y: 0,
            width: 400,
            height: 300,
            order: 0,
            hidden: true,
          },
        },
      }),
    })

    const run = await capture(['--page', 'home', '--composite'])

    expect(run.exitCode).toBe(0)
    expect(run.json().data).toEqual({ images: [] })
    expect(existsSync(join(board.root, '.run'))).toBe(false)
  })

  it('refuses a frame ref and --page together as usage', async () => {
    board = writeBoard(PAGE)

    const run = await capture(['home/hero', '--page', 'home'])

    expect(run.exitCode).toBe(2)
    expect(run.json().error?.code).toBe('usage')
  })

  it('refuses neither a frame ref nor --page as usage', async () => {
    board = writeBoard(PAGE)

    const run = await capture([])

    expect(run.exitCode).toBe(2)
    expect(run.json().error?.code).toBe('usage')
  })

  describe('--section', () => {
    const box = { y: 0, width: 1000, height: 400 }
    const SECTIONS = {
      ...PAGE,
      'studio/home/layout.json': JSON.stringify({
        ...JSON.parse(PAGE['studio/home/layout.json']),
        sections: {
          flow: { ...box, x: 0, order: 0 },
          empty: { ...box, x: 5000, order: 1 },
          '../up': { ...box, x: 9000, order: 2 },
        },
      }),
    }

    it('writes one image per theme, naming the section', async () => {
      board = writeBoard(SECTIONS)

      const run = await capture([
        '--page',
        'home',
        '--section',
        'flow',
        '--out',
        'shots',
      ])

      expect(captureResultSchema.parse(run.json().data).images).toEqual([
        expect.objectContaining({
          ref: 'studio/home',
          section: 'flow',
          theme: 'light',
          path: join(board.root, 'shots/studio/home.section-flow.light.png'),
        }),
        expect.objectContaining({
          section: 'flow',
          theme: 'dark',
          path: join(board.root, 'shots/studio/home.section-flow.dark.png'),
        }),
      ])
    })

    it('captures nothing from a section holding no visible frame', async () => {
      board = writeBoard(SECTIONS)

      const run = await capture(['--page', 'home', '--section', 'empty'])

      expect(run.exitCode).toBe(0)
      expect(run.json().data).toEqual({ images: [] })
    })

    it('refuses section-not-found, exit 3, for a name the page lacks', async () => {
      board = writeBoard(SECTIONS)

      const run = await capture(['--page', 'home', '--section', 'gone'])

      expect(run.exitCode).toBe(3)
      expect(run.json().error?.code).toBe('section-not-found')
    })

    it('refuses a name no file can take', async () => {
      board = writeBoard(SECTIONS)

      const run = await capture(['--page', 'home', '--section', '../up'])

      expect(run.json().error?.code).toBe('invalid-name')
    })

    it('refuses no --page as usage', async () => {
      board = writeBoard(SECTIONS)

      const run = await capture(['home/hero', '--section', 'flow'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.message).toContain('--page')
    })

    it.each([
      ['--composite'],
      ['--all-pages'],
      ['--prune'],
      ['--scroll', '10'],
      ['--at', '0'],
      ['--filmstrip', '3'],
    ])('refuses %s beside it as usage, naming both', async (...flag) => {
      board = writeBoard(SECTIONS)

      const run = await capture([
        '--page',
        'home',
        '--section',
        'flow',
        ...flag,
      ])

      expect(run.exitCode).toBe(2)
      expect(run.json().error).toMatchObject({
        code: 'usage',
        message: expect.stringMatching(
          new RegExp(`--section .*${flag[0] ?? ''}`),
        ),
      })
    })
  })

  describe('--scroll', () => {
    it('names the scrolled image with its offset', async () => {
      board = writeBoard(SCROLL_HERO)

      const run = await capture([
        'home/hero',
        '--scroll',
        '1200',
        '--theme',
        'light',
        '--out',
        'shots',
      ])

      expect(captureResultSchema.parse(run.json().data).images[0]?.path).toBe(
        join(board.root, 'shots/studio/home/hero.scroll-1200.light.png'),
      )
    })

    it('refuses --page as usage', async () => {
      board = writeBoard(SCROLL_HERO)

      const run = await capture(['--page', 'home', '--scroll', '1200'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses a frame without the scroll key as usage', async () => {
      board = writeBoard(HERO)

      const run = await capture(['home/hero', '--scroll', '1200'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })
  })

  describe('--at and --filmstrip', () => {
    it('names one image per moment and records the timeline', async () => {
      board = writeBoard(HERO)

      const run = await capture([
        'home/hero',
        '--at',
        '0, 1000,1000',
        '--theme',
        'light',
        '--out',
        'shots',
      ])
      const data = captureResultSchema.parse(run.json().data)

      expect(data.images.map(({ path, at }) => [path, at])).toEqual([
        [join(board.root, 'shots/studio/home/hero.at-0.light.png'), 0],
        [join(board.root, 'shots/studio/home/hero.at-1000.light.png'), 1000],
      ])
      expect(data.motion).toEqual({ source: 'css', duration: 2000 })
    })

    it('names a filmstrip with its frame count', async () => {
      board = writeBoard(HERO)

      const run = await capture([
        'home/hero',
        '--filmstrip',
        '4',
        '--theme',
        'dark',
        '--out',
        'shots',
      ])

      expect(captureResultSchema.parse(run.json().data).images[0]?.path).toBe(
        join(board.root, 'shots/studio/home/hero.filmstrip-4.dark.png'),
      )
    })

    it('refuses --at and --filmstrip together as usage', async () => {
      board = writeBoard(HERO)

      const run = await capture(['home/hero', '--at', '0', '--filmstrip', '4'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses --at with --page as usage', async () => {
      board = writeBoard(PAGE)

      const run = await capture(['--page', 'home', '--at', '0'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses --filmstrip with --page as usage', async () => {
      board = writeBoard(PAGE)

      const run = await capture(['--page', 'home', '--filmstrip', '4'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses --at with --scroll as usage', async () => {
      board = writeBoard(SCROLL_HERO)

      const run = await capture(['home/hero', '--at', '0', '--scroll', '100'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses a moment that is not whole milliseconds as usage', async () => {
      board = writeBoard(HERO)

      const run = await capture(['home/hero', '--at', '0,1.5s'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })

    it('refuses a filmstrip of one frame as usage', async () => {
      board = writeBoard(HERO)

      const run = await capture(['home/hero', '--filmstrip', '1'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })
  })

  describe('--all-pages', () => {
    it('captures every visible frame of every page, in page order', async () => {
      board = writeBoard(PROJECT)

      const run = await capture(['--all-pages', '--theme', 'light'])

      expect(run.exitCode).toBe(0)
      expect(
        captureResultSchema
          .parse(run.json().data)
          .images.map((image) => image.ref),
      ).toEqual(['studio/home/hero', 'studio/home/about', 'studio/basics/type'])
    })

    it('lands each image where --page writes it', async () => {
      board = writeBoard(PROJECT)

      const run = await capture([
        '--all-pages',
        '--theme',
        'dark',
        '--scale',
        '2',
        '--out',
        'shots',
      ])

      expect(
        captureResultSchema
          .parse(run.json().data)
          .images.map((image) => image.path),
      ).toEqual([
        join(board.root, 'shots/studio/home/hero.dark@2x.png'),
        join(board.root, 'shots/studio/home/about.dark@2x.png'),
        join(board.root, 'shots/studio/basics/type.dark@2x.png'),
      ])
    })

    it('writes one composite per page and theme with --composite', async () => {
      board = writeBoard(PROJECT)

      const run = await capture([
        '--all-pages',
        '--composite',
        '--out',
        'shots',
      ])

      expect(
        captureResultSchema
          .parse(run.json().data)
          .images.map((image) => image.path),
      ).toEqual([
        join(board.root, 'shots/studio/home.light.png'),
        join(board.root, 'shots/studio/home.dark.png'),
        join(board.root, 'shots/studio/basics.light.png'),
        join(board.root, 'shots/studio/basics.dark.png'),
      ])
    })

    it('takes the project --project names on a board of several', async () => {
      board = writeBoard({ ...PROJECT, 'shop/cart/empty.html': '<p>Cart</p>' })

      const run = await capture(['--all-pages', '--project', 'shop'])

      expect(
        captureResultSchema
          .parse(run.json().data)
          .images.map((image) => image.ref),
      ).toEqual(['shop/cart/empty', 'shop/cart/empty'])
    })

    it('refuses project-required on a board of several with no --project', async () => {
      board = writeBoard({ ...PROJECT, 'shop/cart/empty.html': '<p>Cart</p>' })

      const run = await capture(['--all-pages'])

      expect(run.json().error?.code).toBe('project-required')
    })

    it('captures nothing from a project holding only hidden frames', async () => {
      board = writeBoard({
        'studio/archive/old.html': PROJECT['studio/archive/old.html'],
        'studio/archive/layout.json': PROJECT['studio/archive/layout.json'],
      })

      const run = await capture(['--all-pages'])

      expect(run.exitCode).toBe(0)
      expect(run.json().data).toEqual({ images: [] })
    })

    it.each([
      ['a frame ref', ['home/hero']],
      ['--page', ['--page', 'home']],
      ['--scroll', ['--scroll', '1200']],
      ['--at', ['--at', '500']],
      ['--filmstrip', ['--filmstrip', '4']],
    ])('refuses %s beside it as usage', async (_beside, args) => {
      board = writeBoard(PROJECT)

      const run = await capture(['--all-pages', ...args])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
    })
  })

  describe('--prune', () => {
    function lay(...paths: string[]) {
      for (const path of paths) {
        mkdirSync(dirname(join(board.root, '../shots', path)), {
          recursive: true,
        })
        writeFileSync(join(board.root, '../shots', path), 'old')
      }
    }

    function held(path: string): boolean {
      return existsSync(join(board.root, '../shots', path))
    }

    it("removes a deleted frame's and a deleted page's images and lists them", async () => {
      board = writeBoard(PROJECT)
      lay('studio/home/gone.light.png', 'studio/removed/hero.dark.png')

      const run = await capture(['--all-pages', '--prune', '--out', '../shots'])

      expect(run.exitCode).toBe(0)
      expect(captureResultSchema.parse(run.json().data).removed).toEqual([
        join(board.root, '../shots/studio/home/gone.light.png'),
        join(board.root, '../shots/studio/removed/hero.dark.png'),
      ])
      expect(held('studio/home/gone.light.png')).toBe(false)
      expect(held('studio/removed')).toBe(false)
      expect(held('studio/home/hero.light.png')).toBe(true)
      expect(held('studio/basics/type.light.png')).toBe(true)
    })

    it('leaves the composites alone on a frame call', async () => {
      board = writeBoard(PROJECT)
      lay('studio/home.light.png', 'studio/removed.light.png')

      const run = await capture(['--all-pages', '--prune', '--out', '../shots'])

      expect(captureResultSchema.parse(run.json().data).removed).toEqual([])
      expect(held('studio/home.light.png')).toBe(true)
      expect(held('studio/removed.light.png')).toBe(true)
    })

    it("removes a deleted page's composite on a --composite call, leaving frame images", async () => {
      board = writeBoard(PROJECT)
      lay('studio/removed.light.png', 'studio/removed/hero.light.png')

      const run = await capture([
        '--all-pages',
        '--composite',
        '--prune',
        '--out',
        '../shots',
      ])

      expect(captureResultSchema.parse(run.json().data).removed).toEqual([
        join(board.root, '../shots/studio/removed.light.png'),
      ])
      expect(held('studio/home.light.png')).toBe(true)
      expect(held('studio/removed/hero.light.png')).toBe(true)
    })

    it('leaves every image of the theme not captured', async () => {
      board = writeBoard(PROJECT)
      lay(
        'studio/home/hero.dark.png',
        'studio/home/gone.dark.png',
        'studio/home/gone.light.png',
      )

      const run = await capture([
        '--all-pages',
        '--prune',
        '--theme',
        'light',
        '--out',
        '../shots',
      ])

      expect(captureResultSchema.parse(run.json().data).removed).toEqual([
        join(board.root, '../shots/studio/home/gone.light.png'),
      ])
      expect(held('studio/home/hero.dark.png')).toBe(true)
      expect(held('studio/home/gone.dark.png')).toBe(true)
    })

    it("removes a hidden frame's images", async () => {
      board = writeBoard(PROJECT)
      lay('studio/archive/old.light.png')

      await capture(['--all-pages', '--prune', '--out', '../shots'])

      expect(held('studio/archive')).toBe(false)
    })

    it("keeps notes, frame HTML, and another project's folder", async () => {
      board = writeBoard(PROJECT)
      lay('studio/notes.md', 'studio/home/hero.html', 'shop/cart/a.light.png')

      const run = await capture(['--all-pages', '--prune', '--out', '../shots'])

      expect(captureResultSchema.parse(run.json().data).removed).toEqual([])
      expect(held('studio/notes.md')).toBe(true)
      expect(held('studio/home/hero.html')).toBe(true)
      expect(held('shop/cart/a.light.png')).toBe(true)
    })

    it('removes nothing with no --prune and lists no removals', async () => {
      board = writeBoard(PROJECT)
      lay('studio/home/gone.light.png')

      const run = await capture(['--all-pages', '--out', '../shots'])

      expect(run.json().data).not.toHaveProperty('removed')
      expect(held('studio/home/gone.light.png')).toBe(true)
    })

    it('removes and writes nothing when a frame on the last page is refused', async () => {
      board = writeBoard({
        ...PROJECT,
        'studio/basics/broken.html': '<p>Broken</p>',
      })
      lay('studio/home/gone.light.png')

      const run = await capture(['--all-pages', '--prune', '--out', '../shots'])

      expect(run.json().error?.code).toBe('font-missing')
      expect(held('studio/home/gone.light.png')).toBe(true)
      expect(held('studio/home/hero.light.png')).toBe(false)
    })

    it('removes nothing from a project holding only hidden frames, and says so', async () => {
      board = writeBoard({
        'studio/archive/old.html': PROJECT['studio/archive/old.html'],
        'studio/archive/layout.json': PROJECT['studio/archive/layout.json'],
      })
      lay('studio/archive/old.light.png')

      const run = await capture(['--all-pages', '--prune', '--out', '../shots'])
      const human = await cli(
        ['capture', '--all-pages', '--prune', '--out', '../shots'],
        { cwd: board.root },
      )

      expect(run.json().data).toEqual({ images: [], removed: [] })
      expect(human.stdout).toContain('nothing was captured or removed')
      expect(held('studio/archive/old.light.png')).toBe(true)
    })

    it("refuses to prune the board's own project folder, writing nothing", async () => {
      board = writeBoard({
        ...PROJECT,
        'studio/home/logo.light.png': 'linked by a frame',
      })

      const run = await capture(['--all-pages', '--prune', '--out', '.'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.code).toBe('usage')
      expect(
        readFileSync(join(board.root, 'studio/home/logo.light.png'), 'utf8'),
      ).toBe('linked by a frame')
      expect(existsSync(join(board.root, 'studio/home/hero.light.png'))).toBe(
        false,
      )
    })

    it('names each removed file in the human output', async () => {
      board = writeBoard(PROJECT)
      lay('studio/home/gone.light.png')

      const { stdout } = await cli(
        ['capture', '--all-pages', '--prune', '--out', '../shots'],
        { cwd: board.root },
      )

      expect(stdout.trimEnd().split('\n').at(-1)).toBe(
        `Removed ${join(board.root, '../shots/studio/home/gone.light.png')}`,
      )
    })

    it.each([
      ['a frame ref', ['home/hero']],
      ['--page', ['--page', 'home']],
    ])('refuses %s with no --all-pages as usage', async (_beside, args) => {
      board = writeBoard(PROJECT)
      lay('studio/home/gone.light.png')

      const run = await capture([...args, '--prune', '--out', '../shots'])

      expect(run.exitCode).toBe(2)
      expect(run.json().error?.message).toContain('--all-pages')
      expect(held('studio/home/gone.light.png')).toBe(true)
    })
  })

  it('refuses --composite with no --page as usage', async () => {
    board = writeBoard(PAGE)

    const run = await capture(['home/hero', '--composite'])

    expect(run.exitCode).toBe(2)
    expect(run.json().error?.code).toBe('usage')
  })
})

// Skipped where the headless shell is not installed, as on the unit job.
describe.skipIf(shell === null)('capture from source', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  // A child process escapes the mocks, and Caveat, since Geist can pass as installed.
  it('loads a bundled face when the CLI runs from source', () => {
    board = writeBoard({
      'studio/home/hero.html': '<p style="font-family: Caveat">Hello</p>',
      'studio/home/layout.json': HERO['studio/home/layout.json'],
    })

    const run = spawnSync(
      'bun',
      [
        fileURLToPath(new URL('../index.ts', import.meta.url)),
        'capture',
        'studio/home/hero',
        '--theme',
        'light',
        '--json',
      ],
      { cwd: board.root, encoding: 'utf8' },
    )

    expect(JSON.parse(run.stdout).ok).toBe(true)
  }, 60_000)

  it('names a video with no picture on its image and under its file', () => {
    board = writeBoard({
      ...HERO,
      'studio/home/hero.html': '<p>Hello</p><video src="gone.webm"></video>',
    })
    const args = [
      fileURLToPath(new URL('../index.ts', import.meta.url)),
      'capture',
      'studio/home/hero',
      '--theme',
      'light',
    ]
    const options = { cwd: board.root, encoding: 'utf8' } as const

    const json = spawnSync('bun', [...args, '--json'], options)
    const human = spawnSync('bun', args, options)

    const [image] = captureResultSchema.parse(
      JSON.parse(json.stdout).data,
    ).images
    // html, head, body, p, video: the video is element 4.
    expect(image?.videos).toEqual([
      { ref: 'studio/home/hero', index: 4, src: 'gone.webm', state: 'error' },
    ])
    expect(human.status).toBe(0)
    expect(human.stdout.split('\n')[1]).toMatch(
      /^ {2}No picture for the video gone\.webm at element 4 of studio\/home\/hero/,
    )
  }, 60_000)

  it('writes a 2x image at twice the layout box', () => {
    board = writeBoard(HERO)

    const run = spawnSync(
      'bun',
      [
        fileURLToPath(new URL('../index.ts', import.meta.url)),
        'capture',
        'studio/home/hero',
        '--theme',
        'light',
        '--scale',
        '2',
        '--json',
      ],
      { cwd: board.root, encoding: 'utf8' },
    )
    const [image] = captureResultSchema.parse(
      JSON.parse(run.stdout).data,
    ).images
    const bytes = readFileSync(image?.path ?? '')

    // A PNG's IHDR chunk holds its width and height at bytes 16 and 20.
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([800, 600])
  }, 60_000)
})
