import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { readFrame } from '@/server/checks/frame-source'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import {
  listMains,
  mainDefinition,
  mainNamesIn,
  readMains,
  usedMains,
} from './mains'

let board: TempBoard | undefined

afterEach(() => {
  board?.cleanup()
  board = undefined
})

/** The hero frame on page `home` of project `site`, with `files` beside it. */
function heroOf(html: string, files: Record<string, string> = {}) {
  board = writeBoard({ 'site/home/hero.html': html, ...files })
  return readFrame({
    root: board.root,
    project: 'site',
    page: 'home',
    name: 'hero',
  })
}

describe('mainDefinition', () => {
  it("joins the head's style to the body's content, each as written", () => {
    const definition = mainDefinition(
      '<!doctype html><html><head><title>x</title><style>:host{display:block}</style></head><body>\n<button part="root"><slot>Go</slot></button>\n</body></html>',
    )

    expect(definition).toBe(
      '<style>:host{display:block}</style>\n<button part="root"><slot>Go</slot></button>',
    )
  })

  it('keeps a stylesheet link from the head', () => {
    const definition = mainDefinition(
      '<head><link rel="stylesheet" href="button.css"></head><body><button></button></body>',
    )

    expect(definition).toBe(
      '<link rel="stylesheet" href="button.css">\n<button></button>',
    )
  })

  it('reads a main written with no head or body', () => {
    const definition = mainDefinition('<style>b{color:red}</style><b>Bold</b>')

    expect(definition).toBe('<style>b{color:red}</style>\n<b>Bold</b>')
  })

  it('reads a main opening with a BOM', () => {
    expect(mainDefinition('﻿<b>Bold</b>')).toBe('<b>Bold</b>')
  })

  it('reads an empty main as empty', () => {
    expect(mainDefinition('')).toBe('')
  })
})

describe('listMains', () => {
  it('lists each main by its tag, sorted', async () => {
    board = writeBoard({
      'site/assets/components/fb-chip.html': '',
      'site/assets/components/fb-button.html': '',
    })

    expect(await listMains(join(board.root, 'site'))).toEqual([
      'fb-button',
      'fb-chip',
    ])
  })

  it('leaves out a name no custom element may take and a file of another type', async () => {
    board = writeBoard({
      'site/assets/components/button.html': '',
      'site/assets/components/model-viewer.html': '',
      'site/assets/components/fb-button.css': '',
    })

    expect(await listMains(join(board.root, 'site'))).toEqual([])
  })

  it('lists none for a project with no components folder', async () => {
    board = writeBoard({ 'site/home/hero.html': '' })

    expect(await listMains(join(board.root, 'site'))).toEqual([])
  })
})

describe('readMains', () => {
  it('reads each main into its definition', async () => {
    board = writeBoard({
      'site/assets/components/fb-chip.html': '<body><span>Chip</span></body>',
    })

    expect(await readMains(join(board.root, 'site'))).toEqual([
      { name: 'fb-chip', definition: '<span>Chip</span>' },
    ])
  })
})

describe('mainNamesIn', () => {
  it('names each tag whose main exists once, in document order', () => {
    const hero = heroOf(
      '<fb-chip></fb-chip><fb-button></fb-button><fb-chip></fb-chip>',
      {
        'site/assets/components/fb-button.html': '',
        'site/assets/components/fb-chip.html': '',
      },
    )

    expect(mainNamesIn(hero)).toEqual(['fb-chip', 'fb-button'])
  })

  it('names no custom tag that has no main', () => {
    const hero = heroOf('<model-viewer></model-viewer><x-unknown></x-unknown>')

    expect(mainNamesIn(hero)).toEqual([])
  })
})

describe('usedMains', () => {
  it('reaches the mains a main holds, each once, under the frame’s ref', () => {
    const hero = heroOf('<fb-card></fb-card><fb-button></fb-button>', {
      'site/assets/components/fb-card.html': '<fb-button></fb-button>',
      'site/assets/components/fb-button.html': '<button></button>',
    })

    const mains = usedMains(hero)

    expect(mains.map(({ name, ref }) => ({ name, ref }))).toEqual([
      { name: 'fb-card', ref: 'site/home/hero' },
      { name: 'fb-button', ref: 'site/home/hero' },
    ])
  })

  it('reads a main against the components folder and the project', () => {
    const hero = heroOf('<fb-card></fb-card>', {
      'site/assets/components/fb-card.html': '<p>x</p>',
    })

    const [main] = usedMains(hero)

    expect(main?.pageDir).toBe(join(hero.projectDir, 'assets/components'))
    expect(main?.projectDir).toBe(hero.projectDir)
  })

  it('stops at a main that holds itself', () => {
    const hero = heroOf('<fb-loop></fb-loop>', {
      'site/assets/components/fb-loop.html': '<fb-loop></fb-loop>',
    })

    expect(usedMains(hero).map(({ name }) => name)).toEqual(['fb-loop'])
  })
})
