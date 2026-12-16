import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  copyFixtureBoard,
  type FixtureBoard,
} from '../../../test/support/fixture-board'
import { addFolder, removeFolders, renameFolder } from './folders'
import { fileProjects } from './projects'
import { scanBoard } from './scan'

describe('folders', () => {
  let board: FixtureBoard
  const now = new Date('2026-12-16T09:00:00.000Z')
  const made = now.toISOString()

  beforeEach(() => {
    board = copyFixtureBoard('basic')
  })

  afterEach(() => {
    board.cleanup()
  })

  const folders = async () => (await scanBoard(board.root)).folders
  /** Each project's folder, by name. */
  const groups = async () =>
    Object.fromEntries(
      (await scanBoard(board.root)).projects.map((project) => [
        project.name,
        project.group,
      ]),
    )
  /** Files a project as an agent or an older Frameboard does, in its own file alone. */
  const fileByHand = (name: string, keys: object) =>
    writeFileSync(
      join(board.root, name, 'project.json'),
      JSON.stringify({ version: 1, pages: [], ...keys }),
    )

  describe('addFolder', () => {
    it('adds an empty folder', async () => {
      expect(await addFolder(board.root, ' Dev ', [], { now })).toEqual({
        name: 'Dev',
        createdAt: made,
      })
      expect(await folders()).toEqual([{ name: 'Dev', createdAt: made }])
    })

    it('files the projects named, keeping the folder each one leaves', async () => {
      fileByHand('webapp', { group: 'Client', createdAt: made })

      await addFolder(board.root, 'Dev', ['webapp', 'marketing'], { now })

      expect(await groups()).toEqual({ webapp: 'Dev', marketing: 'Dev' })
      expect((await folders())?.map((folder) => folder.name)).toEqual([
        'Client',
        'Dev',
      ])
    })

    it.each(['Client', 'client'])(
      'refuses %s beside a Client folder, filing nothing',
      async (name) => {
        await addFolder(board.root, 'Client')

        await expect(
          addFolder(board.root, name, ['webapp']),
        ).rejects.toMatchObject({
          code: 'name-taken',
          details: { taken: 'Client' },
        })
        expect((await groups()).webapp).toBeNull()
      },
    )

    it('refuses a blank name', async () => {
      await expect(addFolder(board.root, '  ')).rejects.toMatchObject({
        code: 'invalid-name',
      })
    })
  })

  describe('renameFolder', () => {
    it('renames the folder and every project in it, archived ones too, keeping its time', async () => {
      await addFolder(board.root, 'Client', ['webapp', 'marketing'], { now })
      await fileProjects(board.root, ['marketing'], { archived: true })

      await renameFolder(board.root, 'client', 'Customers')

      expect(await groups()).toEqual({
        webapp: 'Customers',
        marketing: 'Customers',
      })
      expect(await folders()).toEqual([{ name: 'Customers', createdAt: made }])
    })

    it('renames an empty folder to another case of its name', async () => {
      await addFolder(board.root, 'dev', [], { now })

      await renameFolder(board.root, 'dev', 'Dev')

      expect(await folders()).toEqual([{ name: 'Dev', createdAt: made }])
    })

    it('refuses the name of another folder, in any case', async () => {
      await addFolder(board.root, 'Client')
      await addFolder(board.root, 'Dev')

      await expect(
        renameFolder(board.root, 'Dev', 'CLIENT'),
      ).rejects.toMatchObject({ code: 'name-taken' })
    })

    it('refuses a folder the board lacks', async () => {
      await expect(
        renameFolder(board.root, 'Dev', 'Client'),
      ).rejects.toMatchObject({ code: 'group-not-found' })
    })
  })

  describe('removeFolders', () => {
    it('takes the folder away and its projects out of it, archived ones too', async () => {
      await addFolder(board.root, 'Client', ['webapp', 'marketing'])
      await fileProjects(board.root, ['marketing'], { archived: true })

      await removeFolders(board.root, ['Client'])

      expect(await groups()).toEqual({ webapp: null, marketing: null })
      expect(await folders()).toEqual([])
    })

    it('removes a folder no one recorded', async () => {
      fileByHand('webapp', { group: 'Client' })

      await removeFolders(board.root, ['client'])

      expect(await folders()).toEqual([])
    })

    it('deletes the projects named with it', async () => {
      await addFolder(board.root, 'Client', ['webapp'])

      expect(await removeFolders(board.root, ['Client'], ['webapp'])).toEqual({
        removed: ['Client'],
        deleted: ['webapp'],
      })
      expect(existsSync(join(board.root, 'webapp'))).toBe(false)
      expect(await folders()).toEqual([])
    })

    it('keeps the folder of a project deleted beside it from elsewhere', async () => {
      await addFolder(board.root, 'Dev')
      fileByHand('webapp', { group: 'Client' })

      await removeFolders(board.root, ['Dev'], ['webapp'])

      expect((await folders())?.map((folder) => folder.name)).toEqual([
        'Client',
      ])
    })

    it('refuses a folder the board lacks, taking none away', async () => {
      await addFolder(board.root, 'Client', ['webapp'])

      await expect(
        removeFolders(board.root, ['Client', 'Dev'], ['webapp']),
      ).rejects.toMatchObject({ code: 'group-not-found' })
      expect(existsSync(join(board.root, 'webapp'))).toBe(true)
      expect((await folders())?.length).toBe(1)
    })
  })

  it('leaves a title and an unknown folder key alone', async () => {
    const path = join(board.root, 'board.json')
    writeFileSync(
      path,
      JSON.stringify({
        version: 1,
        title: 'Bakery',
        folders: [{ name: 'Dev', createdAt: made, color: 'red' }],
      }),
    )

    await renameFolder(board.root, 'Dev', 'Build')

    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      version: 1,
      title: 'Bakery',
      folders: [{ name: 'Build', createdAt: made, color: 'red' }],
    })
  })
})
