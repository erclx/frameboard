import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  boardTitle,
  openFolderTarget,
  renameBoard,
  resolveBoard,
  startBoard,
} from './root'

describe('root', () => {
  let dir: string

  beforeEach(() => {
    dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'frameboard-root-')))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function folder(...parts: string[]): string {
    const path = join(dir, ...parts)
    mkdirSync(path, { recursive: true })
    return path
  }

  function marker(...parts: string[]): void {
    writeFileSync(join(folder(...parts), 'board.json'), '{ "version": 1 }\n')
  }

  describe('resolveBoard', () => {
    it('finds board.json in a folder above the working one', async () => {
      marker('boards')

      expect(await resolveBoard({ cwd: folder('boards', 'a', 'b') })).toBe(
        join(dir, 'boards'),
      )
    })

    it('finds .frameboard/board.json at the repository top', async () => {
      folder('repo', '.git')
      marker('repo', '.frameboard')

      expect(await resolveBoard({ cwd: folder('repo', 'src') })).toBe(
        join(dir, 'repo', '.frameboard'),
      )
    })

    it('stops walking at the first folder holding .git', async () => {
      marker()
      folder('repo', '.git')

      await expect(
        resolveBoard({ cwd: folder('repo', 'src') }),
      ).rejects.toMatchObject({ code: 'board-not-found', exitCode: 3 })
    })

    it('takes --root as the board without a marker', async () => {
      folder('canvas')

      expect(await resolveBoard({ root: 'canvas', cwd: dir })).toBe(
        join(dir, 'canvas'),
      )
    })

    it('fails board-not-found on a missing --root', async () => {
      await expect(
        resolveBoard({ root: 'missing', cwd: dir }),
      ).rejects.toMatchObject({ code: 'board-not-found' })
    })
  })

  describe('startBoard', () => {
    it('starts .frameboard/ in the working folder inside a repository with one empty page', async () => {
      folder('repo', '.git')

      const result = await startBoard(
        { cwd: folder('repo', 'src') },
        new Date('2026-10-18T09:30:00.000Z'),
      )

      expect(result).toEqual({
        root: join(dir, 'repo', 'src', '.frameboard'),
        created: true,
      })
      expect(existsSync(join(dir, 'repo', '.frameboard'))).toBe(false)
      expect(readdirSync(join(result.root, 'untitled', 'page-1'))).toEqual([])
      expect(
        JSON.parse(
          readFileSync(join(result.root, 'untitled', 'project.json'), 'utf8'),
        ),
      ).toEqual({
        version: 1,
        pages: ['page-1'],
        createdAt: '2026-10-18T09:30:00.000Z',
      })
    })

    it('starts .frameboard/ in the working folder outside a repository', async () => {
      const result = await startBoard({ cwd: folder('loose') })

      expect(result.root).toBe(join(dir, 'loose', '.frameboard'))
    })

    it('writes board.json alone into a folder that already has projects', async () => {
      writeFileSync(join(folder('canvas', 'web', 'home'), 'hero.html'), '')

      const result = await startBoard({ root: 'canvas', cwd: dir })

      expect(result.created).toBe(false)
      expect(readdirSync(join(dir, 'canvas')).sort()).toEqual([
        'board.json',
        'web',
      ])
    })

    it('reuses a board the walk finds', async () => {
      marker('boards')
      folder('boards', 'web')

      const result = await startBoard({ cwd: folder('boards', 'web') })

      expect(result).toEqual({ root: join(dir, 'boards'), created: false })
      expect(existsSync(join(dir, 'boards', 'web', '.frameboard'))).toBe(false)
    })

    it('reuses .frameboard/ at the repository top from a subfolder', async () => {
      folder('repo', '.git')
      marker('repo', '.frameboard')
      folder('repo', '.frameboard', 'web')

      const result = await startBoard({ cwd: folder('repo', 'src') })

      expect(result).toEqual({
        root: join(dir, 'repo', '.frameboard'),
        created: false,
      })
      expect(existsSync(join(dir, 'repo', 'src', '.frameboard'))).toBe(false)
    })
  })
  describe('the populated-root guard', () => {
    /** The Documents-like folder groundwork 70's spike 1 built. */
    function documents(): string {
      folder('Documents', 'Taxes 2025', 'receipts')
      writeFileSync(join(folder('Documents', 'notes'), 'todo.txt'), '')
      writeFileSync(join(folder('Documents', 'Photos'), 'old.html'), '')
      return join(dir, 'Documents')
    }

    it('refuses a Documents-like --root with root-populated and writes nothing', async () => {
      const root = documents()

      await expect(startBoard({ root, cwd: dir })).rejects.toMatchObject({
        code: 'root-populated',
        exitCode: 16,
        details: { root, entries: ['Photos', 'Taxes 2025', 'notes'] },
      })
      expect(readdirSync(root).sort()).toEqual([
        'Photos',
        'Taxes 2025',
        'notes',
      ])
    })

    it('refuses a loose file beside the projects', async () => {
      writeFileSync(join(folder('canvas', 'web', 'home'), 'hero.html'), '')
      writeFileSync(join(dir, 'canvas', 'README.txt'), '')

      await expect(
        startBoard({ root: 'canvas', cwd: dir }),
      ).rejects.toMatchObject({
        code: 'root-populated',
        details: { entries: ['README.txt'] },
      })
    })

    it('serves a hand-made board with no board.json', async () => {
      writeFileSync(join(folder('canvas', 'web'), 'project.json'), '{}')
      folder('canvas', 'app', 'home')
      writeFileSync(join(dir, 'canvas', 'app', 'home', 'layout.json'), '{}')
      writeFileSync(join(dir, 'canvas', 'tokens.css'), '')

      const result = await startBoard({ root: 'canvas', cwd: dir })

      expect(result).toEqual({ root: join(dir, 'canvas'), created: false })
    })

    it('starts a board in an empty folder', async () => {
      folder('empty', '.DS_Store')

      const result = await startBoard({ root: 'empty', cwd: dir })

      expect(result).toEqual({ root: join(dir, 'empty'), created: true })
    })

    it('serves a folder holding board.json beside unrelated folders', async () => {
      marker('canvas')
      folder('canvas', 'Photos')

      const result = await startBoard({ root: 'canvas', cwd: dir })

      expect(result.root).toBe(join(dir, 'canvas'))
    })

    it('names the .frameboard/ board of a populated --root in its refusal', async () => {
      marker('repo', '.frameboard')
      folder('repo', 'src')

      await expect(
        startBoard({ root: 'repo', cwd: dir }),
      ).rejects.toMatchObject({
        code: 'root-populated',
        details: { board: join(dir, 'repo', '.frameboard') },
      })
    })

    it('leaves the walk alone, since it only ever lands on a marker or a new .frameboard/', async () => {
      documents()

      const result = await startBoard({ cwd: join(dir, 'Documents') })

      expect(result.root).toBe(join(dir, 'Documents', '.frameboard'))
    })
  })

  describe('openFolderTarget', () => {
    it('opens a folder holding board.json as itself', async () => {
      marker('canvas')
      folder('canvas', 'Photos')

      expect(await openFolderTarget({ folder: join(dir, 'canvas') })).toBe(
        join(dir, 'canvas'),
      )
    })

    it('opens the .frameboard/ board of a repository', async () => {
      marker('repo', '.frameboard')
      folder('repo', 'src')

      expect(await openFolderTarget({ folder: join(dir, 'repo') })).toBe(
        join(dir, 'repo', '.frameboard'),
      )
    })

    it('opens an empty folder as itself', async () => {
      expect(await openFolderTarget({ folder: folder('empty') })).toBe(
        join(dir, 'empty'),
      )
    })

    it('refuses a populated folder named without a board folder', async () => {
      folder('Documents', 'Photos')

      await expect(
        openFolderTarget({ folder: join(dir, 'Documents') }),
      ).rejects.toMatchObject({ code: 'root-populated' })
    })

    it('opens a named board folder inside a populated one', async () => {
      folder('Documents', 'Photos')

      expect(
        await openFolderTarget({
          folder: join(dir, 'Documents'),
          name: 'Frameboard',
        }),
      ).toBe(join(dir, 'Documents', 'Frameboard'))
      expect(existsSync(join(dir, 'Documents', 'Frameboard'))).toBe(false)
    })

    it("makes the named board folder beside a repository's .frameboard/ board", async () => {
      marker('repo', '.frameboard')
      folder('repo', 'src')

      expect(
        await openFolderTarget({ folder: join(dir, 'repo'), name: 'Sketches' }),
      ).toBe(join(dir, 'repo', 'Sketches'))
    })

    it('refuses a named board folder inside a board, so boards never nest', async () => {
      marker('canvas')

      await expect(
        openFolderTarget({ folder: join(dir, 'canvas'), name: 'Sketches' }),
      ).rejects.toMatchObject({
        code: 'usage',
        details: { root: join(dir, 'canvas') },
      })
    })

    it('refuses a board folder name the naming rule refuses', async () => {
      await expect(
        openFolderTarget({ folder: folder('empty'), name: '../out' }),
      ).rejects.toMatchObject({ code: 'invalid-name' })
    })

    it('refuses a named board folder that is itself populated', async () => {
      folder('Documents', 'Photos', 'raw')

      await expect(
        openFolderTarget({ folder: join(dir, 'Documents'), name: 'Photos' }),
      ).rejects.toMatchObject({ code: 'root-populated' })
    })

    it('refuses a folder that does not exist', async () => {
      await expect(
        openFolderTarget({ folder: join(dir, 'missing') }),
      ).rejects.toMatchObject({ code: 'board-not-found' })
    })
  })

  describe("a board's title", () => {
    const boardFile = () => join(dir, 'canvas', 'board.json')
    const stored = () => JSON.parse(readFileSync(boardFile(), 'utf8'))

    beforeEach(() => marker('canvas'))

    it('keeps a title trimmed, leaving the folder where it is', async () => {
      await renameBoard(join(dir, 'canvas'), '  Bakery opening ')

      expect(await boardTitle(join(dir, 'canvas'))).toBe('Bakery opening')
      expect(readdirSync(dir)).toEqual(['canvas'])
    })

    it.each(['', '   '])(
      'takes the title %j back to none, writing no key',
      async (blank) => {
        await renameBoard(join(dir, 'canvas'), 'Bakery opening')

        await renameBoard(join(dir, 'canvas'), blank)

        expect(await boardTitle(join(dir, 'canvas'))).toBeNull()
        expect(stored()).toEqual({ version: 1 })
      },
    )

    it('keeps a key it does not know through a rename', async () => {
      writeFileSync(boardFile(), '{ "version": 1, "later": { "a": 1 } }')

      await renameBoard(join(dir, 'canvas'), 'Bakery opening')

      expect(stored()).toEqual({
        version: 1,
        later: { a: 1 },
        title: 'Bakery opening',
      })
    })

    it.each([
      ['a title of another type', '{ "version": 1, "title": 7 }'],
      ['a blank title', '{ "version": 1, "title": " " }'],
      ['a file that does not parse', '{ "version": 1'],
    ])('reads %s as none', async (_case, text) => {
      writeFileSync(boardFile(), text)

      expect(await boardTitle(join(dir, 'canvas'))).toBeNull()
    })

    it('reads none where the folder holds no board file', async () => {
      expect(await boardTitle(join(dir, 'missing'))).toBeNull()
    })

    it('refuses a title past the limit, writing nothing', async () => {
      await expect(
        renameBoard(join(dir, 'canvas'), 'a'.repeat(257)),
      ).rejects.toMatchObject({ code: 'invalid-name' })
      expect(stored()).toEqual({ version: 1 })
    })

    it('refuses a board file that does not parse rather than writing over it', async () => {
      writeFileSync(boardFile(), '{ "version": 1')

      await expect(
        renameBoard(join(dir, 'canvas'), 'Bakery opening'),
      ).rejects.toMatchObject({ code: 'board-file-invalid' })
      expect(readFileSync(boardFile(), 'utf8')).toBe('{ "version": 1')
    })
  })
})
