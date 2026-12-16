import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { recordingJournal } from '../../../test/support/recording-journal'
import {
  addProject,
  deleteProject,
  duplicateProject,
  fileProjects,
  keepingTimes,
  renameProject,
  retitleProject,
  setProjectRule,
} from './projects'
import { scanBoard } from './scan'

describe('projects', () => {
  let board: FixtureBoard

  beforeEach(() => {
    board = copyFixtureBoard('basic')
  })

  afterEach(() => {
    board.cleanup()
  })

  describe('addProject', () => {
    it('creates the project with one empty page', async () => {
      const project = await addProject(board.root, 'brand')

      expect(project).toMatchObject({
        name: 'brand',
        projectFileError: null,
        pages: [{ ref: 'brand/page-1', index: 0, frames: [] }],
      })
    })

    it('records when it was made, once, in project.json', async () => {
      await addProject(
        board.root,
        'brand',
        new Date('2026-10-18T09:30:00.000Z'),
      )

      expect(
        JSON.parse(
          readFileSync(join(board.root, 'brand', 'project.json'), 'utf8'),
        ),
      ).toEqual({
        version: 1,
        pages: ['page-1'],
        createdAt: '2026-10-18T09:30:00.000Z',
      })
    })

    it('files the project under the folder it is given', async () => {
      await addProject(board.root, 'brand', new Date(), { group: 'Drives' })

      expect(
        JSON.parse(
          readFileSync(join(board.root, 'brand', 'project.json'), 'utf8'),
        ).group,
      ).toBe('Drives')
    })

    it('writes no group key when given no folder', async () => {
      await addProject(board.root, 'brand')

      expect(
        JSON.parse(
          readFileSync(join(board.root, 'brand', 'project.json'), 'utf8'),
        ),
      ).not.toHaveProperty('group')
    })

    it('fails name-taken on a name held in another case', async () => {
      await expect(addProject(board.root, 'WebApp')).rejects.toMatchObject({
        code: 'name-taken',
        exitCode: 4,
      })
    })

    it('fails invalid-name and writes nothing', async () => {
      await expect(addProject(board.root, '.hidden')).rejects.toMatchObject({
        code: 'invalid-name',
      })
      expect(readdirSync(board.root).sort()).toEqual([
        'board.json',
        'marketing',
        'tokens.css',
        'webapp',
      ])
    })
  })

  describe('renameProject', () => {
    it('moves the folder and keeps its pages', async () => {
      const project = await renameProject(board.root, 'webapp', 'app')

      expect(project.pages.map((page) => page.ref)).toEqual([
        'app/settings',
        'app/home',
      ])
      expect(existsSync(join(board.root, 'webapp'))).toBe(false)
    })

    it('fails name-taken on another project name', async () => {
      await expect(
        renameProject(board.root, 'webapp', 'marketing'),
      ).rejects.toMatchObject({ code: 'name-taken' })
    })
  })

  describe('retitleProject', () => {
    const read = (name: string) =>
      JSON.parse(readFileSync(join(board.root, name, 'project.json'), 'utf8'))

    it('keeps a title with a space and moves the folder to the name made from it', async () => {
      const project = await retitleProject(board.root, 'webapp', 'Manual drive')

      expect([project.name, project.title, read('manual-drive').title]).toEqual(
        ['manual-drive', 'Manual drive', 'Manual drive'],
      )
      expect(existsSync(join(board.root, 'webapp'))).toBe(false)
    })

    it('takes the next free folder when another project holds the name', async () => {
      const project = await retitleProject(board.root, 'webapp', 'Marketing')

      expect([project.name, project.title]).toEqual([
        'marketing-2',
        'Marketing',
      ])
      expect(read('marketing').title).toBeUndefined()
    })

    it('keeps the folder when the title names it', async () => {
      const project = await retitleProject(board.root, 'webapp', 'WebApp')

      expect([project.name, project.title]).toEqual(['webapp', 'WebApp'])
    })

    it('keeps the folder when the title holds nothing a name may', async () => {
      const project = await retitleProject(board.root, 'webapp', '!!!')

      expect([project.name, project.title]).toEqual(['webapp', '!!!'])
    })

    it('takes the title out on a blank one', async () => {
      await retitleProject(board.root, 'webapp', 'WebApp')

      const project = await retitleProject(board.root, 'webapp', '   ')

      expect([project.title, read('webapp').title]).toEqual([null, undefined])
    })

    it('keeps every other key in the file', async () => {
      writeFileSync(
        join(board.root, 'webapp', 'project.json'),
        JSON.stringify({
          version: 1,
          pages: ['settings', 'home'],
          group: 'Client',
          checks: { off: ['no-script'] },
        }),
      )

      await retitleProject(board.root, 'webapp', 'Web app')

      expect(read('web-app')).toEqual({
        version: 1,
        pages: ['settings', 'home'],
        group: 'Client',
        checks: { off: ['no-script'] },
        title: 'Web app',
      })
    })

    it('leaves the project file time as it was', async () => {
      const past = new Date('2026-01-01T00:00:00.000Z')
      const file = join(board.root, 'webapp', 'project.json')
      utimesSync(file, past, past)

      await retitleProject(board.root, 'webapp', 'WebApp')

      expect(statSync(file).mtime.toISOString()).toBe(past.toISOString())
    })

    it('refuses a title past the length limit as invalid-name', async () => {
      await expect(
        retitleProject(board.root, 'webapp', 'a'.repeat(257)),
      ).rejects.toMatchObject({ code: 'invalid-name' })
    })

    it('refuses a file that does not parse before moving anything', async () => {
      writeFileSync(join(board.root, 'webapp', 'project.json'), '{ broken')

      await expect(
        retitleProject(board.root, 'webapp', 'Web app'),
      ).rejects.toMatchObject({ code: 'project-file-invalid' })
      expect(existsSync(join(board.root, 'webapp'))).toBe(true)
    })
  })

  describe('deleteProject', () => {
    it('removes the folder outright', async () => {
      expect(await deleteProject(board.root, 'marketing')).toEqual({
        deleted: 'marketing',
      })
      expect(existsSync(join(board.root, 'marketing'))).toBe(false)
    })
  })

  describe('duplicateProject', () => {
    it('copies the pages under the next free name, leaving notes behind', async () => {
      const project = await duplicateProject(board.root, 'webapp')

      expect(project.pages.map((page) => page.ref)).toEqual([
        'webapp-2/settings',
        'webapp-2/home',
      ])
      expect(existsSync(join(board.root, 'webapp-2/home/hero.html'))).toBe(true)
      expect(existsSync(join(board.root, 'webapp-2/home/notes.json'))).toBe(
        false,
      )
      expect(existsSync(join(board.root, 'webapp/home/notes.json'))).toBe(true)
    })

    it('stamps the copy with its own createdAt', async () => {
      await duplicateProject(
        board.root,
        'webapp',
        new Date('2026-10-19T08:00:00.000Z'),
      )

      expect(
        JSON.parse(
          readFileSync(join(board.root, 'webapp-2', 'project.json'), 'utf8'),
        ),
      ).toEqual({
        version: 1,
        pages: ['settings', 'home'],
        createdAt: '2026-10-19T08:00:00.000Z',
      })
    })

    it('keeps the folder on the copy and leaves the archive behind', async () => {
      await fileProjects(board.root, ['webapp'], { group: 'Client' })
      await fileProjects(board.root, ['webapp'], { archived: true })

      const copy = await duplicateProject(board.root, 'webapp')

      expect([copy.group, copy.archived]).toEqual(['Client', false])
    })

    it('takes the next free name past an earlier copy', async () => {
      await duplicateProject(board.root, 'webapp')

      const project = await duplicateProject(board.root, 'webapp')

      expect(project.name).toBe('webapp-3')
    })

    it('fails not-found on a project the board lacks', async () => {
      await expect(duplicateProject(board.root, 'brand')).rejects.toMatchObject(
        { code: 'project-not-found' },
      )
    })
  })

  describe('duplicateProject with assets', () => {
    let live: FixtureBoard

    beforeEach(() => {
      live = copyFixtureBoard('live')
    })

    afterEach(() => {
      live.cleanup()
    })

    it('keeps the project assets byte for byte', async () => {
      await duplicateProject(live.root, 'studio')

      expect(readFileSync(join(live.root, 'studio-2/assets/dot.svg'))).toEqual(
        readFileSync(join(live.root, 'studio/assets/dot.svg')),
      )
    })
  })

  describe('fileProjects', () => {
    const projectFile = (name: string) => join(board.root, name, 'project.json')
    const read = (name: string) =>
      JSON.parse(readFileSync(projectFile(name), 'utf8'))

    it('files several projects in one folder, keeping every other key', async () => {
      writeFileSync(
        projectFile('webapp'),
        JSON.stringify({
          version: 1,
          pages: ['settings', 'home'],
          createdAt: '2026-09-02T08:00:00.000Z',
          checks: { noUppercase: true },
          later: { kept: 1 },
        }),
      )

      const records = await fileProjects(board.root, ['webapp', 'marketing'], {
        group: '  Client work ',
      })

      expect(records.map((record) => record.group)).toEqual([
        'Client work',
        'Client work',
      ])
      expect(read('webapp')).toEqual({
        version: 1,
        pages: ['settings', 'home'],
        createdAt: '2026-09-02T08:00:00.000Z',
        checks: { noUppercase: true },
        later: { kept: 1 },
        group: 'Client work',
      })
    })

    it('leaves the project file and folder times as they were', async () => {
      const past = new Date('2026-01-01T00:00:00.000Z')
      utimesSync(projectFile('webapp'), past, past)
      utimesSync(join(board.root, 'webapp'), past, past)

      await fileProjects(board.root, ['webapp'], { group: 'Client' })

      expect([
        statSync(projectFile('webapp')).mtime.toISOString(),
        statSync(join(board.root, 'webapp')).mtime.toISOString(),
      ]).toEqual([past.toISOString(), past.toISOString()])
    })

    it('takes a project out of its folder on a null group', async () => {
      await fileProjects(board.root, ['webapp'], { group: 'Client' })

      const [record] = await fileProjects(board.root, ['webapp'], {
        group: null,
      })

      expect(record?.group).toBeNull()
      expect(read('webapp')).toEqual({
        version: 1,
        pages: ['settings', 'home'],
      })
    })

    it('archives and restores a project, keeping its folder', async () => {
      await fileProjects(board.root, ['webapp'], { group: 'Client' })

      const [archived] = await fileProjects(board.root, ['webapp'], {
        archived: true,
      })
      const [restored] = await fileProjects(board.root, ['webapp'], {
        archived: false,
      })

      expect([archived?.archived, restored?.archived]).toEqual([true, false])
      expect(read('webapp')).toEqual({
        version: 1,
        pages: ['settings', 'home'],
        group: 'Client',
      })
    })

    it('refuses the whole filing when one project file fails to parse', async () => {
      writeFileSync(projectFile('webapp'), '{ not json')

      await expect(
        fileProjects(board.root, ['marketing', 'webapp'], { group: 'Client' }),
      ).rejects.toMatchObject({ code: 'project-file-invalid' })
      expect(readFileSync(projectFile('webapp'), 'utf8')).toBe('{ not json')
      expect(read('marketing')).toEqual({
        version: 1,
        pages: ['launch', 'states'],
      })
    })

    it('fails not-found on a project the board lacks', async () => {
      await expect(
        fileProjects(board.root, ['nope'], { group: 'Client' }),
      ).rejects.toMatchObject({ code: 'project-not-found' })
    })
  })

  describe('the folders a filing records', () => {
    const boardFile = () => join(board.root, 'board.json')
    const stored = () => JSON.parse(readFileSync(boardFile(), 'utf8'))
    const now = new Date('2026-12-16T09:00:00.000Z')
    const made = now.toISOString()
    /** Files a project as an agent or an older Frameboard does, in its own file alone. */
    const fileByHand = (name: string, keys: object) =>
      writeFileSync(
        join(board.root, name, 'project.json'),
        JSON.stringify({ version: 1, pages: [], ...keys }),
      )

    it('records a new folder beside every other key in the board file', async () => {
      writeFileSync(
        boardFile(),
        JSON.stringify({ version: 1, title: 'Bakery', later: 1 }),
      )

      await fileProjects(board.root, ['webapp'], { group: ' Client ' }, { now })

      expect(stored()).toEqual({
        version: 1,
        title: 'Bakery',
        later: 1,
        folders: [{ name: 'Client', createdAt: made }],
      })
    })

    it('records one folder for a second spelling of it', async () => {
      await fileProjects(board.root, ['webapp'], { group: 'Client' }, { now })

      await fileProjects(board.root, ['marketing'], { group: 'client' })

      expect(stored().folders).toEqual([{ name: 'Client', createdAt: made }])
    })

    it.each([
      [
        'moved out',
        () => fileProjects(board.root, ['webapp'], { group: null }, { now }),
      ],
      [
        'archived',
        () => fileProjects(board.root, ['webapp'], { archived: true }, { now }),
      ],
      ['deleted', () => deleteProject(board.root, 'webapp', { now })],
    ])(
      'keeps a folder no one recorded once its last project is %s, made when that project was',
      async (_case, leave) => {
        fileByHand('webapp', {
          group: 'Client',
          createdAt: '2026-09-02T08:00:00.000Z',
        })

        await leave()

        expect((await scanBoard(board.root)).folders).toEqual([
          { name: 'Client', createdAt: '2026-09-02T08:00:00.000Z' },
        ])
      },
    )

    it('records the folder an undated project leaves as made now', async () => {
      fileByHand('webapp', { group: 'Client' })

      await fileProjects(board.root, ['webapp'], { group: null }, { now })

      expect(stored().folders).toEqual([{ name: 'Client', createdAt: made }])
    })

    it('records the folder a new project starts in', async () => {
      await addProject(board.root, 'brand', now, { group: 'Client' })

      expect(stored().folders).toEqual([{ name: 'Client', createdAt: made }])
    })

    it('records no folder for an archived project leaving one', async () => {
      fileByHand('webapp', { group: 'Client', archived: true })

      await fileProjects(board.root, ['webapp'], { group: null }, { now })

      expect((await scanBoard(board.root)).folders).toEqual([])
    })

    it('refuses a filing over a board file that does not parse, writing nothing', async () => {
      writeFileSync(boardFile(), '{ broken')

      await expect(
        fileProjects(board.root, ['webapp'], { group: 'Client' }),
      ).rejects.toMatchObject({ code: 'board-file-invalid' })
      expect(readFileSync(boardFile(), 'utf8')).toBe('{ broken')
      expect(
        readFileSync(join(board.root, 'webapp', 'project.json'), 'utf8'),
      ).not.toContain('Client')
    })

    it('reports the project and then the folder to the journal', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await fileProjects(
        board.root,
        ['webapp'],
        { group: 'Client' },
        { journal, now },
      )

      expect(calls).toEqual([
        {
          kind: 'project',
          file: 'webapp/project.json',
          before: {},
          after: { group: 'Client' },
        },
        {
          kind: 'folder',
          name: 'Client',
          before: undefined,
          after: { name: 'Client', createdAt: made },
        },
      ])
    })
  })

  describe('setProjectRule', () => {
    const projectFile = (name: string) => join(board.root, name, 'project.json')
    const read = (name: string) =>
      JSON.parse(readFileSync(projectFile(name), 'utf8'))
    const write = (name: string, file: unknown) =>
      writeFileSync(projectFile(name), JSON.stringify(file))

    it('adds the rule to checks.off, keeping every other key', async () => {
      write('webapp', {
        version: 1,
        pages: ['settings', 'home'],
        checks: { noUppercase: true, later: 1 },
        group: 'Client',
        later: { kept: 1 },
      })

      const result = await setProjectRule(
        board.root,
        'webapp',
        'generic-font',
        true,
      )

      expect(result).toEqual({ project: 'webapp', off: ['generic-font'] })
      expect(read('webapp')).toEqual({
        version: 1,
        pages: ['settings', 'home'],
        checks: { noUppercase: true, later: 1, off: ['generic-font'] },
        group: 'Client',
        later: { kept: 1 },
      })
    })

    it('holds the id once when the rule is turned off twice', async () => {
      await setProjectRule(board.root, 'webapp', 'generic-font', true)

      const result = await setProjectRule(
        board.root,
        'webapp',
        'generic-font',
        true,
      )

      expect(result.off).toEqual(['generic-font'])
      expect(read('webapp').checks.off).toEqual(['generic-font'])
    })

    it('leaves a rule turned off by hand as written', async () => {
      write('webapp', {
        version: 1,
        pages: ['home'],
        checks: { off: ['theme', 'generic-font'] },
      })
      const before = readFileSync(projectFile('webapp'), 'utf8')

      await setProjectRule(board.root, 'webapp', 'generic-font', true)

      expect(readFileSync(projectFile('webapp'), 'utf8')).toBe(before)
    })

    it('turns one rule back on and leaves the others off', async () => {
      write('webapp', {
        version: 1,
        pages: ['home'],
        checks: { off: ['theme', 'generic-font'] },
      })

      const result = await setProjectRule(board.root, 'webapp', 'theme', false)

      expect(result.off).toEqual(['generic-font'])
      expect(read('webapp').checks).toEqual({ off: ['generic-font'] })
    })

    it('leaves no empty checks behind when the last rule comes back on', async () => {
      const before = read('webapp')
      await setProjectRule(board.root, 'webapp', 'theme', true)

      await setProjectRule(board.root, 'webapp', 'theme', false)

      expect(read('webapp')).toEqual(before)
    })

    it('replaces an off value that is not a list of ids', async () => {
      write('webapp', { version: 1, pages: ['home'], checks: { off: 3 } })

      await setProjectRule(board.root, 'webapp', 'theme', true)

      expect(read('webapp').checks).toEqual({ off: ['theme'] })
    })

    it('refuses a checks value that is not an object and writes nothing', async () => {
      write('webapp', { version: 1, pages: ['home'], checks: 'strict' })

      await expect(
        setProjectRule(board.root, 'webapp', 'theme', true),
      ).rejects.toMatchObject({ code: 'project-file-invalid' })
      expect(read('webapp').checks).toBe('strict')
    })

    it('refuses a project the board does not hold', async () => {
      await expect(
        setProjectRule(board.root, 'nope', 'theme', true),
      ).rejects.toMatchObject({ code: 'project-not-found' })
    })

    it('reports the off list on each side to the journal, and nothing for a repeat', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await setProjectRule(board.root, 'webapp', 'theme', true, { journal })
      await setProjectRule(board.root, 'webapp', 'theme', true, { journal })

      expect(calls).toEqual([
        {
          kind: 'project',
          file: 'webapp/project.json',
          before: {},
          after: { off: ['theme'] },
        },
      ])
    })
  })

  describe('keepingTimes', () => {
    it("keeps the time a writer gave the file before the filing's lock", async () => {
      const file = join(board.root, 'webapp', 'project.json')
      const folder = join(board.root, 'webapp')
      const past = new Date('2026-01-01T00:00:00.000Z')
      const agent = new Date('2026-06-01T00:00:00.000Z')
      utimesSync(file, past, past)
      utimesSync(folder, past, past)

      await keepingTimes([file], async (keep) => {
        writeFileSync(file, JSON.stringify({ version: 1, pages: ['home'] }))
        utimesSync(file, agent, agent)
        utimesSync(folder, agent, agent)
        await keep(file)
        writeFileSync(file, JSON.stringify({ version: 1, pages: ['home'] }))
      })

      expect([
        statSync(file).mtime.toISOString(),
        statSync(folder).mtime.toISOString(),
      ]).toEqual([agent.toISOString(), agent.toISOString()])
    })
  })

  describe('with a journal', () => {
    it('add reports the project folder it created', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await addProject(board.root, 'brand', new Date(), { journal })

      expect(calls).toEqual([{ kind: 'created', path: 'brand' }])
    })

    it('rename moves the folder through the journal', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await renameProject(board.root, 'webapp', 'site', { journal })

      expect(calls).toEqual([{ kind: 'moved', from: 'webapp', to: 'site' }])
    })

    it('a retitle reports the title under the old folder and then the move', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await retitleProject(board.root, 'webapp', 'Web app', { journal })

      expect(calls).toEqual([
        {
          kind: 'project',
          file: 'webapp/project.json',
          before: {},
          after: { title: 'Web app' },
        },
        { kind: 'moved', from: 'webapp', to: 'web-app' },
      ])
    })

    it('delete takes the folder out through the journal', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await deleteProject(board.root, 'webapp', { journal })

      expect(calls).toEqual([{ kind: 'removed', path: 'webapp' }])
    })

    it('a filing reports both keys on each side of each file it changed', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await fileProjects(
        board.root,
        ['webapp', 'marketing'],
        { archived: true },
        { journal },
      )

      expect(calls).toEqual([
        {
          kind: 'project',
          file: 'webapp/project.json',
          before: {},
          after: { archived: true },
        },
        {
          kind: 'project',
          file: 'marketing/project.json',
          before: {},
          after: { archived: true },
        },
      ])
    })

    it('a filing that changes nothing reports nothing', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await fileProjects(board.root, ['webapp'], { group: null }, { journal })

      expect(calls).toEqual([])
    })

    it('duplicate reports the copy it created', async () => {
      const { journal, calls } = recordingJournal(board.root)

      await duplicateProject(board.root, 'webapp', new Date(), { journal })

      expect(calls).toEqual([{ kind: 'created', path: 'webapp-2' }])
    })
  })
})
