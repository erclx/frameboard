import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { FrameboardError } from '@/shared/errors'
import { publishedSnapshotSchema } from '@/shared/records/publish'
import { version } from '@/shared/version'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { addFolder } from '../board/folders'
import { publishSite } from './site'

const LAYOUT = JSON.stringify({
  version: 1,
  frames: { hero: { x: 0, y: 0, width: 640, height: 400, order: 0 } },
})

const HERO = `<!doctype html>
<html>
  <head><link rel="stylesheet" href="styles.css" /></head>
  <body><img src="../assets/dot.svg" alt="" /><img src="photo.png" alt="" /></body>
</html>
`

describe('publishSite', () => {
  let board: TempBoard
  let parent: string
  let out: string
  let clientDir: string
  let facesDir: string

  beforeEach(() => {
    board = writeBoard({
      'tokens.css': '@import "tailwindcss";\n:root { --ink: #111; }\n',
      'my studio/project.json': '{ "version": 1, "pages": ["v1.2"] }\n',
      'my studio/v1.2/layout.json': LAYOUT,
      'my studio/v1.2/hero.html': HERO,
      'my studio/v1.2/styles.css': 'body { margin: 0; }\n',
      'my studio/v1.2/photo.png': 'png',
      'my studio/v1.2/notes.json': '{"notes":[]}',
      'my studio/assets/dot.svg': '<svg/>',
      'other/project.json': '{ "version": 1, "pages": ["home"] }\n',
      'other/home/layout.json': LAYOUT,
      'other/home/hero.html': '<p>other</p>',
      '.run/address.json': '{"token":"secret"}',
    })
    parent = join(board.root, '..')
    out = join(parent, 'site')
    clientDir = join(parent, 'client')
    mkdirSync(join(clientDir, 'assets'), { recursive: true })
    writeFileSync(
      join(clientDir, 'index.html'),
      '<!doctype html><html><head><title>Frameboard</title></head><body></body></html>',
    )
    writeFileSync(join(clientDir, 'assets', 'app.js'), 'console.log(1)')
    facesDir = join(parent, 'faces')
    mkdirSync(join(facesDir, 'geist'), { recursive: true })
    writeFileSync(join(facesDir, 'geist', 'index.css'), '@font-face {}')
  })

  afterEach(() => {
    board.cleanup()
  })

  const publish = (options: { projects?: string[]; clean?: boolean } = {}) =>
    publishSite({
      root: board.root,
      out,
      projects: options.projects ?? [],
      clientDir,
      facesDir,
      clean: options.clean,
    })

  const read = (path: string) => readFileSync(join(out, path), 'utf8')

  it('writes every frame with the sheets, bridge, and faces it imports', async () => {
    await publish()

    const hero = read('frames/my studio/v1.2/hero.html')
    expect(hero).toContain('/frameboard/tokens.css')
    expect(hero).toContain(`/frameboard/bridge/v${version}/frame-bridge.js`)
    expect(existsSync(join(out, 'frameboard/tokens.css'))).toBe(true)
    expect(
      existsSync(join(out, `frameboard/bridge/v${version}/frame-bridge.js`)),
    ).toBe(true)
    expect(read(`frameboard/faces/v${version}/geist/index.css`)).toBe(
      '@font-face {}',
    )
  })

  it('writes the files a frame links in its page folder and in assets', async () => {
    await publish()

    expect(read('frames/my studio/v1.2/styles.css')).toBe(
      'body { margin: 0; }\n',
    )
    expect(read('frames/my studio/v1.2/photo.png')).toBe('png')
    expect(read('frames/my studio/assets/dot.svg')).toBe('<svg/>')
  })

  it('writes the component script and each main beside the frames loading them', async () => {
    mkdirSync(join(board.root, 'my studio/assets/components'))
    writeFileSync(
      join(board.root, 'my studio/assets/components/fb-chip.html'),
      '<span><slot></slot></span>',
    )

    await publish()

    expect(read('frames/my studio/v1.2/hero.html')).toContain(
      'type="module" src="/frames/my%20studio/components.js"',
    )
    expect(read('frames/my studio/components.js')).toContain('"fb-chip"')
    expect(read('frames/my studio/assets/components/fb-chip.html')).toBe(
      '<span><slot></slot></span>',
    )
  })

  it('writes no component script for a project with no main', async () => {
    await publish()

    expect(existsSync(join(out, 'frames/my studio/components.js'))).toBe(false)
  })

  it('leaves out the records, the run folder, and any 404 page', async () => {
    await publish()

    expect(existsSync(join(out, 'frames/my studio/v1.2/layout.json'))).toBe(
      false,
    )
    expect(existsSync(join(out, 'frames/my studio/v1.2/notes.json'))).toBe(
      false,
    )
    expect(existsSync(join(out, 'frames/my studio/project.json'))).toBe(false)
    expect(existsSync(join(out, '404.html'))).toBe(false)
    expect(JSON.stringify(readdirSync(out, { recursive: true }))).not.toContain(
      'address',
    )
  })

  it('copies the client with the marker that turns its static mode on', async () => {
    await publish()

    expect(read('index.html')).toContain(
      '<meta name="frameboard-static" content="1" />',
    )
    expect(read('assets/app.js')).toBe('console.log(1)')
  })

  it('drops the board sheet import a static host cannot answer, warning on it', async () => {
    const result = await publish()

    expect(read('frameboard/tokens.css')).toBe('\n:root { --ink: #111; }\n')
    expect(result.warnings).toContainEqual({
      code: 'import-dropped',
      path: 'frameboard/tokens.css',
      message: expect.stringContaining('tailwindcss') as string,
    })
  })

  it('names no home folder of its own, so a copy of some projects tells of no other', async () => {
    await addFolder(board.root, 'Client work')

    await publish()

    expect(read('snapshot.json')).not.toContain('Client work')
  })

  it('writes a snapshot of the board naming no folder on this machine', async () => {
    await publish()

    const snapshot = publishedSnapshotSchema.parse(
      JSON.parse(read('snapshot.json')),
    )
    expect(snapshot.board.root).toBe('.')
    expect(snapshot.board.projects.map(({ name }) => name)).toEqual([
      'my studio',
      'other',
    ])
    expect(snapshot.board.projects[0]?.pages[0]?.frames[0]?.path).toBe(
      'my studio/v1.2/hero.html',
    )
    expect(read('snapshot.json')).not.toContain(board.root)
  })

  it("writes a project's own transitions where present mode reads them in the copy", async () => {
    mkdirSync(join(board.root, 'other/assets/transitions'), {
      recursive: true,
    })
    writeFileSync(
      join(board.root, 'other/assets/transitions/wipe.css'),
      '@keyframes enter { from { opacity: 0 } }',
    )

    await publish()

    expect(JSON.parse(read('transitions/other.json'))).toEqual({
      ok: true,
      data: {
        transitions: [
          {
            name: 'wipe',
            css: '@keyframes fb-own-other--wipe-enter { from { opacity: 0 } }',
          },
        ],
      },
    })
    expect(existsSync(join(out, 'transitions/my studio.json'))).toBe(false)
  })

  it('publishes only the projects named', async () => {
    const result = await publish({ projects: ['other'] })

    expect(result.projects).toEqual(['other'])
    expect(existsSync(join(out, 'frames/other/home/hero.html'))).toBe(true)
    expect(existsSync(join(out, 'frames/my studio'))).toBe(false)
  })

  it('answers what it wrote', async () => {
    const result = await publish()

    expect(result).toMatchObject({
      out,
      projects: ['my studio', 'other'],
      frames: 2,
    })
    expect(result.files).toBeGreaterThan(8)
    expect(result.bytes).toBeGreaterThan(0)
  })

  it('refuses a folder already holding files, writing nothing', async () => {
    mkdirSync(out)
    writeFileSync(join(out, 'keep.txt'), 'mine')

    await expect(publish()).rejects.toMatchObject({ code: 'out-not-empty' })
    expect(readdirSync(out)).toEqual(['keep.txt'])
  })

  it('replaces only what it writes when told to clean, keeping the rest', async () => {
    await publish()
    writeFileSync(join(out, '_headers'), 'mine')
    writeFileSync(join(out, 'frames', 'stale.html'), 'old')

    await publish({ clean: true })

    expect(read('_headers')).toBe('mine')
    expect(existsSync(join(out, 'frames', 'stale.html'))).toBe(false)
    expect(existsSync(join(out, 'frames/my studio/v1.2/hero.html'))).toBe(true)
  })

  it('refuses a folder inside the board', async () => {
    out = join(board.root, 'site')

    await expect(publish()).rejects.toBeInstanceOf(FrameboardError)
    expect(existsSync(out)).toBe(false)
  })
})
