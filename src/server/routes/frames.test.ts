import {
  mkdirSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { tokenSheetPaths } from '@/server/checks/tokens'
import { contentHash } from '@/server/edit/address'
import { version } from '@/shared/version'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { installedFontFiles } from '../../../test/support/installed-font'
import { frameRoutes } from './frames'

describe('frameRoutes', () => {
  let board: FixtureBoard

  beforeEach(() => {
    board = copyFixtureBoard('live')
    mkdirSync(join(board.root, '.run'))
    writeFileSync(join(board.root, '.run/address.json'), '{"token":"secret"}')
  })

  afterEach(() => {
    board.cleanup()
  })

  function get(path: string) {
    return frameRoutes(board.root, {
      sheets: (project) => tokenSheetPaths(board.root, project, null),
    }).request(path)
  }

  it('serves a frame file as html that is never cached', async () => {
    const response = await get('/frames/studio/home/hero.html')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    )
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).toContain('<h1>Studio</h1>')
  })

  it('serves a stylesheet beside the frame in its page folder', async () => {
    const response = await get('/frames/studio/home/styles.css')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/css; charset=utf-8')
  })

  it("serves a file from the project's assets folder", async () => {
    const response = await get('/frames/studio/assets/dot.svg')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
  })

  it('decodes each segment of the path', async () => {
    writeFileSync(join(board.root, 'studio/home/two words.html'), '<p>two</p>')

    const response = await get('/frames/studio/home/two%20words.html')

    expect(await response.text()).toMatch(/<\/script><p>two<\/p>$/)
  })

  it('answers 404 for a file that does not exist', async () => {
    const response = await get('/frames/studio/home/missing.html')

    expect(response.status).toBe(404)
  })

  describe('the injected look', () => {
    function frameFile(path: string): string {
      return readFileSync(join(board.root, path), 'utf8')
    }

    it("splices the look first into the frame's head and keeps every other byte", async () => {
      const response = await get('/frames/studio/home/hero.html')

      const served = await response.text()
      const head =
        /<style data-frameboard[^>]*>.*?<\/script><script data-frameboard src="[^"]+"><\/script>/s.exec(
          served,
        )?.[0]
      expect(head).toBeDefined()
      expect(served.indexOf(head ?? '')).toBe(
        served.indexOf('<head>') + '<head>'.length,
      )
      expect(served.replace(head ?? '', '')).toBe(
        frameFile('studio/home/hero.html'),
      )
    })

    it.each([
      ['the file as it is', ''],
      ['a file opening with a BOM', '\uFEFF'],
    ])('stamps the content hash of %s', async (_case, prefix) => {
      const path = join(board.root, 'studio/home/hero.html')
      writeFileSync(path, prefix + frameFile('studio/home/hero.html'))

      const served = await (await get('/frames/studio/home/hero.html')).text()

      expect(/data-hash="([0-9a-f]{64})"/.exec(served)?.[1]).toBe(
        contentHash(readFileSync(path)),
      )
    })

    it('imports every face, then the board sheet, then the project sheet', async () => {
      writeFileSync(join(board.root, 'tokens.css'), ':root { --fg: black }')
      writeFileSync(
        join(board.root, 'studio/tokens.css'),
        ':root { --fg: navy }',
      )

      const served = await (await get('/frames/studio/home/hero.html')).text()

      expect(importsOf(served)).toEqual([
        `/frameboard/faces/v${version}/geist/index.css`,
        `/frameboard/faces/v${version}/geist-mono/index.css`,
        `/frameboard/faces/v${version}/inter/index.css`,
        `/frameboard/faces/v${version}/source-serif-4/index.css`,
        `/frameboard/faces/v${version}/caveat/index.css`,
        '/frameboard/tokens.css',
        '/frames/studio/tokens.css',
      ])
    })

    describe('with components', () => {
      function addMain(name: string, html: string): void {
        mkdirSync(join(board.root, 'studio/assets/components'), {
          recursive: true,
        })
        writeFileSync(
          join(board.root, `studio/assets/components/${name}.html`),
          html,
        )
      }

      it("loads the project's component script into a frame as a module", async () => {
        addMain('fb-button', '<button><slot></slot></button>')

        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(served).toContain(
          '<script data-frameboard type="module" src="/frames/studio/components.js"></script>',
        )
      })

      it('loads no component script into a frame of a project with no main', async () => {
        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(served).not.toContain('components.js')
      })

      it('serves a script defining each main by its tag, never cached', async () => {
        addMain('fb-button', '<button><slot></slot></button>')
        addMain('fb-chip', '<span part="chip"><slot></slot></span>')

        const response = await get('/frames/studio/components.js')
        const script = await response.text()

        expect(response.headers.get('content-type')).toBe(
          'text/javascript; charset=utf-8',
        )
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(script).toContain('"fb-button":"<button><slot></slot></button>"')
        expect(script).toContain(
          '"fb-chip":"<span part=\\"chip\\"><slot></slot></span>"',
        )
      })

      it('serves the main as it reads after an edit', async () => {
        addMain('fb-button', '<button>One</button>')
        await get('/frames/studio/components.js')
        addMain('fb-button', '<button>Two</button>')

        const script = await (await get('/frames/studio/components.js')).text()

        expect(script).toContain('<button>Two</button>')
      })

      it("serves a main asked for as its surface under a frame's head, a copy per variant", async () => {
        addMain(
          'fb-button',
          '<style>:host([variant="primary"]) b {}</style><b><slot>Go</slot></b>',
        )

        const response = await get(
          '/frames/studio/assets/components/fb-button.html?main=1&theme=dark',
        )
        const served = await response.text()

        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(served).toContain('data-frameboard')
        expect(served).toContain('src="/frames/studio/components.js"')
        expect(served).toContain('<fb-button variant="primary"></fb-button>')
      })

      it('serves the raw main without the surface query', async () => {
        addMain('fb-button', '<b><slot>Go</slot></b>')

        const served = await (
          await get('/frames/studio/assets/components/fb-button.html')
        ).text()

        expect(served).toBe('<b><slot>Go</slot></b>')
      })

      it('leaves out a file whose name no custom element may take', async () => {
        addMain('button', '<button>Plain</button>')

        const response = await get('/frames/studio/components.js')

        expect(response.status).toBe(404)
      })

      it.each([
        ['a project with no main', '/frames/studio/components.js'],
        ['a project that does not exist', '/frames/nope/components.js'],
      ])('answers 404 for the component script of %s', async (_case, path) => {
        const response = await get(path)

        expect(response.status).toBe(404)
      })
    })

    describe('with installed fonts', () => {
      function install(): void {
        const files = installedFontFiles('studio', 'lora', 'Lora')
        for (const [path, contents] of Object.entries(files)) {
          mkdirSync(join(board.root, path, '..'), { recursive: true })
          writeFileSync(join(board.root, path), contents)
        }
      }

      it("imports the project's font sheet after the faces and before its tokens", async () => {
        install()
        writeFileSync(join(board.root, 'tokens.css'), ':root { --fg: black }')

        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(importsOf(served).slice(-3)).toEqual([
          `/frameboard/faces/v${version}/caveat/index.css`,
          '/frames/studio/fonts.css',
          '/frameboard/tokens.css',
        ])
      })

      it('serves a sheet declaring each installed file where the route serves it', async () => {
        install()

        const response = await get('/frames/studio/fonts.css')
        const css = await response.text()
        const file = /url\("([^"]+)"\)/.exec(css)?.[1]
        const served = await get(`/frames/studio/${file}`)

        expect(response.headers.get('content-type')).toBe(
          'text/css; charset=utf-8',
        )
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(css).toContain('font-family:"Lora"')
        expect(served.status).toBe(200)
        expect(served.headers.get('content-type')).toBe('font/woff2')
      })

      it('imports no font sheet into a frame of a project with none', async () => {
        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(importsOf(served)).not.toContain('/frames/studio/fonts.css')
      })

      it.each([
        ['a project with no fonts', '/frames/studio/fonts.css'],
        ['a project that does not exist', '/frames/nope/fonts.css'],
        ['a dot-named folder', '/frames/.run/fonts.css'],
      ])('answers 404 for the font sheet of %s', async (_case, path) => {
        const response = await get(path)

        expect(response.status).toBe(404)
      })

      it('answers 404 for the font sheet of a project linked from outside the board', async () => {
        install()
        const outside = copyFixtureBoard('live')
        mkdirSync(join(outside.root, 'studio/assets/fonts/lora'), {
          recursive: true,
        })
        writeFileSync(
          join(outside.root, 'studio/assets/fonts/lora/font.license.json'),
          installedFontFiles('studio', 'lora', 'Lora')[
            'studio/assets/fonts/lora/font.license.json'
          ] ?? '',
        )
        symlinkSync(join(outside.root, 'studio'), join(board.root, 'linked'))

        const response = await get('/frames/linked/fonts.css')
        outside.cleanup()

        expect(response.status).toBe(404)
      })
    })

    describe('with kits', () => {
      /** Writes board-relative files, making each folder on the way. */
      function write(files: Record<string, string>): void {
        for (const [path, contents] of Object.entries(files)) {
          mkdirSync(join(board.root, path, '..'), { recursive: true })
          writeFileSync(join(board.root, path), contents)
        }
      }

      /** Names a kit on the hero frame's layout entry, leaving its neighbor plain. */
      function nameKit(kit: unknown): void {
        const path = join(board.root, 'studio/home/layout.json')
        const layout = JSON.parse(readFileSync(path, 'utf8'))
        layout.frames.hero.kit = kit
        writeFileSync(path, JSON.stringify(layout))
      }

      const SKETCH = {
        'studio/tokens.css': ':root { --fg: navy }',
        'studio/assets/kits/sketch/tokens.css': ':root { --fg: teal }',
        'studio/assets/kits/sketch/kit.css': '.kit-card { border: 2px solid }',
      }

      it("imports the frame's kit tokens then its stylesheet after the project sheet", async () => {
        write(SKETCH)
        nameKit('sketch')

        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(importsOf(served).slice(-3)).toEqual([
          '/frames/studio/tokens.css',
          '/frames/studio/assets/kits/sketch/tokens.css',
          '/frames/studio/assets/kits/sketch/kit.css',
        ])
      })

      it('imports no kit sheet into the plain frame beside a kit frame', async () => {
        write(SKETCH)
        nameKit('sketch')

        const served = await (
          await get('/frames/studio/home/mobile.html')
        ).text()

        expect(importsOf(served).at(-1)).toBe('/frames/studio/tokens.css')
      })

      it.each([
        ['a kit the project lacks', 'wireframe'],
        [
          'a name climbing out of the kits folder',
          '../../../studio/assets/kits/sketch',
        ],
      ])('serves a frame naming %s with no kit sheet', async (_label, kit) => {
        write(SKETCH)
        nameKit(kit)

        const response = await get('/frames/studio/home/hero.html')

        expect(response.status).toBe(200)
        expect(importsOf(await response.text()).at(-1)).toBe(
          '/frames/studio/tokens.css',
        )
      })

      it('serves the files of a kit the frame imports', async () => {
        write(SKETCH)

        const response = await get(
          '/frames/studio/assets/kits/sketch/tokens.css',
        )

        expect(await response.text()).toBe(':root { --fg: teal }')
      })

      it('imports a project-wide kit into every frame where its folder holds kit.json, ahead of the frame’s own kit', async () => {
        write({
          ...SKETCH,
          'studio/assets/kit/kit.json': '{ "version": 1 }',
          'studio/assets/kit/kit.css': '.kit-card { border: 0 }',
        })
        nameKit('sketch')

        const hero = await (await get('/frames/studio/home/hero.html')).text()
        const mobile = await (
          await get('/frames/studio/home/mobile.html')
        ).text()

        expect(importsOf(hero).slice(-3)).toEqual([
          '/frames/studio/assets/kit/kit.css',
          '/frames/studio/assets/kits/sketch/tokens.css',
          '/frames/studio/assets/kits/sketch/kit.css',
        ])
        expect(importsOf(mobile).at(-1)).toBe(
          '/frames/studio/assets/kit/kit.css',
        )
      })

      it('imports no hand-built assets/kit/kit.css whose folder holds no kit.json', async () => {
        write({
          'studio/tokens.css': ':root { --fg: navy }',
          'studio/assets/kit/kit.css': '.kit-card { border: 0 }',
        })

        const served = await (await get('/frames/studio/home/hero.html')).text()

        expect(importsOf(served).at(-1)).toBe('/frames/studio/tokens.css')
      })
    })

    it('imports no token sheet that does not exist', async () => {
      const served = await (await get('/frames/studio/home/hero.html')).text()

      expect(importsOf(served)).not.toContain('/frameboard/tokens.css')
      expect(importsOf(served)).not.toContain('/frames/studio/tokens.css')
    })

    it.each([
      ['a stylesheet in a page folder', 'studio/home/styles.css'],
      ['an svg in the assets folder', 'studio/assets/dot.svg'],
    ])('serves %s byte for byte', async (_case, path) => {
      const response = await get(`/frames/${path}`)

      expect(await response.text()).toBe(frameFile(path))
    })

    it('serves an html file in the assets folder byte for byte', async () => {
      writeFileSync(join(board.root, 'studio/assets/embed.html'), '<p>e</p>')

      const response = await get('/frames/studio/assets/embed.html')

      expect(await response.text()).toBe('<p>e</p>')
    })

    it("serves the project's token sheet as css", async () => {
      writeFileSync(
        join(board.root, 'studio/tokens.css'),
        ':root { --fg: navy }',
      )

      const response = await get('/frames/studio/tokens.css')

      expect(response.headers.get('content-type')).toBe(
        'text/css; charset=utf-8',
      )
      expect(await response.text()).toBe(':root { --fg: navy }')
    })

    it('answers 404 for a project token sheet that does not exist', async () => {
      const response = await get('/frames/studio/tokens.css')

      expect(response.status).toBe(404)
    })

    it('serves a frame in a page named tokens', async () => {
      mkdirSync(join(board.root, 'studio/tokens'))
      writeFileSync(join(board.root, 'studio/tokens/swatch.html'), '<p>s</p>')

      const response = await get('/frames/studio/tokens/swatch.html')

      expect(await response.text()).toContain('<p>s</p>')
    })
  })

  describe('refusals', () => {
    it.each([
      ['a layout file', '/frames/studio/home/layout.json'],
      ['a notes file', '/frames/studio/home/notes.json'],
      ['the project file', '/frames/studio/project.json'],
      [
        'the address file through dot segments',
        '/frames/studio/home/../../.run/address.json',
      ],
      [
        'the address file through encoded dot segments',
        '/frames/studio/home/%2e%2e/%2e%2e/.run/address.json',
      ],
      [
        'an encoded slash inside a segment',
        '/frames/studio/home/..%2f..%2f.run%2faddress.json',
      ],
      ['a dot-named project', '/frames/.run/address.json'],
      ['a dot-named file', '/frames/studio/home/.hidden.html'],
      ['a nested path inside a page', '/frames/studio/home/deep/hero.html'],
    ])('refuses %s', async (_case, path) => {
      writeFileSync(join(board.root, 'studio/home/.hidden.html'), 'hidden')

      const response = await get(path)

      expect(response.status).toBe(404)
      expect(await response.text()).not.toContain('secret')
    })

    it('refuses a symlink that leaves the project', async () => {
      symlinkSync(
        join(board.root, '.run/address.json'),
        join(board.root, 'studio/home/leak.html'),
      )

      const response = await get('/frames/studio/home/leak.html')

      expect(response.status).toBe(404)
    })

    it('refuses a project folder that is a symlink out of the board', async () => {
      const outside = join(board.root, '../outside')
      mkdirSync(join(outside, 'assets'), { recursive: true })
      writeFileSync(join(outside, 'assets/secret.txt'), 'secret')
      symlinkSync(outside, join(board.root, 'escape'))

      const response = await get('/frames/escape/assets/secret.txt')

      expect(response.status).toBe(404)
    })

    it('refuses a project token sheet that is a symlink out of the project', async () => {
      symlinkSync(
        join(board.root, '.run/address.json'),
        join(board.root, 'studio/tokens.css'),
      )

      const response = await get('/frames/studio/tokens.css')

      expect(response.status).toBe(404)
    })
  })

  it.each([
    ['clip.mov', 'video/quicktime'],
    ['clip.m4v', 'video/x-m4v'],
    ['voice.ogg', 'audio/ogg'],
    ['voice.m4a', 'audio/mp4'],
    ['phone.glb', 'model/gltf-binary'],
    ['scene.gltf', 'model/gltf+json'],
  ])('types the media file %s as %s', async (file, type) => {
    writeFileSync(join(board.root, 'studio/assets', file), 'media')

    const response = await get(`/frames/studio/assets/${file}`)

    expect(response.headers.get('content-type')).toBe(type)
  })

  describe('a byte range', () => {
    const CLIP = `0123456789${'x'.repeat(980)}ABCDEFGHIJ`

    beforeEach(() => {
      writeFileSync(join(board.root, 'studio/assets/clip.mp4'), CLIP)
    })

    function getRange(path: string, range: string, method = 'GET') {
      return frameRoutes(board.root, {
        sheets: (project) => tokenSheetPaths(board.root, project, null),
      }).request(path, { method, headers: { Range: range } })
    }

    it('advertises ranges on a whole media file', async () => {
      const response = await get('/frames/studio/assets/clip.mp4')

      expect(response.status).toBe(200)
      expect(response.headers.get('accept-ranges')).toBe('bytes')
      expect(response.headers.get('cache-control')).toBe('no-cache')
    })

    it('answers the asked bytes with 206', async () => {
      const response = await getRange(
        '/frames/studio/assets/clip.mp4',
        'bytes=0-9',
      )

      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes 0-9/1000')
      expect(response.headers.get('content-length')).toBe('10')
      expect(response.headers.get('content-type')).toBe('video/mp4')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.text()).toBe('0123456789')
    })

    it.each([
      ['an open-ended range', 'bytes=990-'],
      ['a suffix range', 'bytes=-10'],
      ['an end past the file', 'bytes=990-5000'],
    ])('reads the tail through %s', async (_case, range) => {
      const response = await getRange('/frames/studio/assets/clip.mp4', range)

      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes 990-999/1000')
      expect(await response.text()).toBe('ABCDEFGHIJ')
    })

    it('answers a suffix longer than the file with the whole file', async () => {
      const response = await getRange(
        '/frames/studio/assets/clip.mp4',
        'bytes=-5000',
      )

      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes 0-999/1000')
      expect(await response.text()).toBe(CLIP)
    })

    it('answers bytes=0- on a one-byte file', async () => {
      writeFileSync(join(board.root, 'studio/assets/one.bin'), 'Z')

      const response = await getRange(
        '/frames/studio/assets/one.bin',
        'bytes=0-',
      )

      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes 0-0/1')
      expect(await response.text()).toBe('Z')
    })

    it.each([
      ['a malformed range', 'bytes=abc'],
      ['a multi-range', 'bytes=0-1,5-6'],
      ['an end before its start', 'bytes=5-2'],
      ['another unit', 'items=0-9'],
    ])('ignores %s with the whole file', async (_case, range) => {
      const response = await getRange('/frames/studio/assets/clip.mp4', range)

      expect(response.status).toBe(200)
      expect(response.headers.get('content-range')).toBeNull()
      expect(await response.text()).toBe(CLIP)
    })

    it.each([
      ['a start past the end', 'clip.mp4', 'bytes=2000-', 'bytes */1000'],
      ['a start at the end', 'clip.mp4', 'bytes=1000-1005', 'bytes */1000'],
      ['an empty suffix', 'clip.mp4', 'bytes=-0', 'bytes */1000'],
      ['a start on an empty file', 'empty.bin', 'bytes=0-', 'bytes */0'],
    ])('answers 416 for %s', async (_case, name, range, contentRange) => {
      writeFileSync(join(board.root, 'studio/assets/empty.bin'), '')

      const response = await getRange(`/frames/studio/assets/${name}`, range)

      expect(response.status).toBe(416)
      expect(response.headers.get('content-range')).toBe(contentRange)
      expect(await response.text()).toBe('')
    })

    it('ignores a suffix on an empty file with the empty 200', async () => {
      writeFileSync(join(board.root, 'studio/assets/empty.bin'), '')

      const response = await getRange(
        '/frames/studio/assets/empty.bin',
        'bytes=-10',
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('content-range')).toBeNull()
      expect(await response.text()).toBe('')
    })

    it('serves a ranged frame whole with its head', async () => {
      const response = await getRange(
        '/frames/studio/home/hero.html',
        'bytes=0-9',
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('accept-ranges')).toBeNull()
      expect(await response.text()).toContain('<h1>Studio</h1>')
    })

    it('answers a ranged HEAD with the headers and no body', async () => {
      const response = await getRange(
        '/frames/studio/assets/clip.mp4',
        'bytes=0-9',
        'HEAD',
      )

      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes 0-9/1000')
      expect(response.headers.get('content-length')).toBe('10')
      expect(await response.text()).toBe('')
    })

    it('refuses a ranged symlink that leaves the project', async () => {
      symlinkSync(
        join(board.root, '.run/address.json'),
        join(board.root, 'studio/assets/leak.txt'),
      )

      const response = await getRange(
        '/frames/studio/assets/leak.txt',
        'bytes=0-3',
      )

      expect(response.status).toBe(404)
    })
  })

  describe('revalidating a file served whole', () => {
    const ASSET = '/frames/studio/assets/dot.svg'

    function getWith(
      path: string,
      headers: Record<string, string>,
      method = 'GET',
    ) {
      return frameRoutes(board.root, {
        sheets: (project) => tokenSheetPaths(board.root, project, null),
      }).request(path, { method, headers })
    }

    async function tagOf(path: string): Promise<string> {
      return (await get(path)).headers.get('etag') ?? ''
    }

    it('answers a weak tag that the browser must revalidate', async () => {
      const response = await get(ASSET)

      expect(response.status).toBe(200)
      expect(response.headers.get('etag')).toMatch(/^W\/"[^"]+"$/)
      expect(response.headers.get('cache-control')).toBe('no-cache')
    })

    it('answers 304 with no body for the tag it served', async () => {
      const tag = await tagOf(ASSET)

      const response = await getWith(ASSET, { 'If-None-Match': tag })

      expect(response.status).toBe(304)
      expect(response.headers.get('etag')).toBe(tag)
      expect(response.headers.get('cache-control')).toBe('no-cache')
      expect(await response.text()).toBe('')
    })

    it.each([
      ['a list holding the tag', (tag: string) => `W/"stale", ${tag}`],
      ['the tag in its strong form', (tag: string) => tag.slice(2)],
      ['a wildcard', () => '*'],
    ])('answers 304 for %s', async (_case, header) => {
      const tag = await tagOf(ASSET)

      const response = await getWith(ASSET, { 'If-None-Match': header(tag) })

      expect(response.status).toBe(304)
    })

    it('answers the whole file for a stale tag', async () => {
      const response = await getWith(ASSET, { 'If-None-Match': 'W/"stale"' })

      expect(response.status).toBe(200)
      expect(await response.text()).toBe(
        readFileSync(join(board.root, 'studio/assets/dot.svg'), 'utf8'),
      )
    })

    it('answers a new tag and the new bytes once the file is rewritten', async () => {
      const path = join(board.root, 'studio/assets/dot.svg')
      const before = await tagOf(ASSET)
      writeFileSync(path, '<svg/>')

      const response = await getWith(ASSET, { 'If-None-Match': before })

      expect(response.status).toBe(200)
      expect(response.headers.get('etag')).not.toBe(before)
      expect(await response.text()).toBe('<svg/>')
    })

    it('answers a new tag for a same-size rewrite at a later mtime', async () => {
      const path = join(board.root, 'studio/assets/dot.svg')
      writeFileSync(path, 'aaaa')
      utimesSync(path, new Date(1_000_000), new Date(1_000_000))
      const before = await tagOf(ASSET)
      writeFileSync(path, 'bbbb')
      utimesSync(path, new Date(2_000_000), new Date(2_000_000))

      const response = await getWith(ASSET, { 'If-None-Match': before })

      expect(response.status).toBe(200)
      expect(await response.text()).toBe('bbbb')
    })

    it('answers a HEAD with the tag and no body', async () => {
      const tag = await tagOf(ASSET)

      const response = await getWith(ASSET, {}, 'HEAD')

      expect(response.status).toBe(200)
      expect(response.headers.get('etag')).toBe(tag)
      expect(response.headers.get('cache-control')).toBe('no-cache')
      expect(await response.text()).toBe('')
    })

    it.each([
      ['a frame', '/frames/studio/home/hero.html'],
      [
        'a held frame version',
        `/frames/studio/home/hero.html?at=${contentHash('<p>old</p>')}`,
      ],
    ])(
      'serves %s spliced and never cached, whatever it is sent',
      async (_case, path) => {
        const response = await frameRoutes(
          board.root,
          { sheets: (project) => tokenSheetPaths(board.root, project, null) },
          () => '<p>old</p>',
        ).request(path, { headers: { 'If-None-Match': '*' } })

        expect(response.status).toBe(200)
        expect(response.headers.get('etag')).toBeNull()
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(await response.text()).toContain('<style data-frameboard')
      },
    )

    it('answers a range on a file the browser holds whole with 206', async () => {
      writeFileSync(join(board.root, 'studio/assets/clip.mp4'), '0123456789')
      const tag = await tagOf('/frames/studio/assets/clip.mp4')

      const response = await getWith('/frames/studio/assets/clip.mp4', {
        'If-None-Match': tag,
        Range: 'bytes=0-3',
      })

      expect(response.status).toBe(206)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.text()).toBe('0123')
    })

    it('refuses a dot-named path before it answers any tag', async () => {
      writeFileSync(join(board.root, 'studio/assets/.secret'), 'x')

      const response = await getWith('/frames/studio/assets/.secret', {
        'If-None-Match': '*',
      })

      expect(response.status).toBe(404)
      expect(response.headers.get('etag')).toBeNull()
    })
  })

  describe('a version an agent write replaced', () => {
    const OLD = '<html><head></head><body><h1>Before</h1></body></html>'
    const OLD_HASH = contentHash(OLD)

    function getAt(path: string) {
      return frameRoutes(
        board.root,
        { sheets: (project) => tokenSheetPaths(board.root, project, null) },
        (ref, hash) =>
          ref === 'studio/home/hero' && hash === OLD_HASH ? OLD : null,
      ).request(path)
    }

    it('serves the held source with the look and its own hash', async () => {
      const response = await getAt(
        `/frames/studio/home/hero.html?at=${OLD_HASH}&theme=dark`,
      )

      const served = await response.text()
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(served).toContain('<h1>Before</h1>')
      expect(served).not.toContain('<h1>Studio</h1>')
      expect(served).toContain('<style data-frameboard')
      expect(/data-hash="([0-9a-f]{64})"/.exec(served)?.[1]).toBe(OLD_HASH)
    })

    it.each([
      [
        'a hash it does not hold',
        `/frames/studio/home/hero.html?at=${'0'.repeat(64)}`,
      ],
      [
        'a held hash under another frame',
        `/frames/studio/home/mobile.html?at=${OLD_HASH}`,
      ],
      ['an asset', `/frames/studio/assets/dot.svg?at=${OLD_HASH}`],
      [
        'a stylesheet in a page',
        `/frames/studio/home/styles.css?at=${OLD_HASH}`,
      ],
      ['a project token sheet', `/frames/studio/tokens.css?at=${OLD_HASH}`],
    ])('answers 404 for %s', async (_case, path) => {
      writeFileSync(join(board.root, 'studio/tokens.css'), ':root {}')

      const response = await getAt(path)

      expect(response.status).toBe(404)
    })

    it('answers 404 where the server holds no versions', async () => {
      const response = await get(`/frames/studio/home/hero.html?at=${OLD_HASH}`)

      expect(response.status).toBe(404)
    })
  })
})

function importsOf(html: string): string[] {
  return [...html.matchAll(/@import url\("([^"]+)"\)/g)].map(
    (match) => match[1] ?? '',
  )
}
