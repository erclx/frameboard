import { afterEach, describe, expect, it } from 'vitest'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { componentUsage } from './usage'

let board: TempBoard | undefined

afterEach(() => {
  board?.cleanup()
  board = undefined
})

describe('componentUsage', () => {
  it('lists each component with the frames holding its tag, in page then frame order', async () => {
    board = writeBoard({
      'site/project.json': '{ "version": 1, "pages": ["home", "about"] }',
      'site/home/hero.html': '<fb-chip>Draft</fb-chip>',
      'site/home/list.html': '<fb-chip></fb-chip><fb-chip></fb-chip>',
      'site/about/team.html': '<fb-button>Go</fb-button>',
      'site/assets/components/fb-chip.html': '<span></span>',
      'site/assets/components/fb-button.html': '<button></button>',
    })

    expect(await componentUsage(board.root, 'site')).toEqual([
      {
        name: 'fb-button',
        frames: ['site/about/team'],
        components: [],
        orphaned: false,
      },
      {
        name: 'fb-chip',
        frames: ['site/home/hero', 'site/home/list'],
        components: [],
        orphaned: false,
      },
    ])
  })

  it('lists a component another main holds, whether or not a frame draws that main', async () => {
    board = writeBoard({
      'site/home/hero.html': '<p>x</p>',
      'site/assets/components/fb-card.html': '<fb-chip></fb-chip>',
      'site/assets/components/fb-chip.html': '<span></span>',
    })

    expect(await componentUsage(board.root, 'site')).toEqual([
      { name: 'fb-card', frames: [], components: [], orphaned: false },
      { name: 'fb-chip', frames: [], components: ['fb-card'], orphaned: false },
    ])
  })

  it('lists a main no frame uses with no frames', async () => {
    board = writeBoard({
      'site/home/hero.html': '<p>x</p>',
      'site/assets/components/fb-chip.html': '<span></span>',
    })

    expect(await componentUsage(board.root, 'site')).toEqual([
      { name: 'fb-chip', frames: [], components: [], orphaned: false },
    ])
  })

  it('lists a tag copies hold with no main as orphaned, by the frames holding it', async () => {
    board = writeBoard({ 'site/home/hero.html': '<fb-chip></fb-chip>' })

    expect(await componentUsage(board.root, 'site')).toEqual([
      {
        name: 'fb-chip',
        frames: ['site/home/hero'],
        components: [],
        orphaned: true,
      },
    ])
  })

  it('lists no tag a custom element may not take, such as model-viewer', async () => {
    board = writeBoard({
      'site/home/hero.html': '<model-viewer></model-viewer><p>x</p>',
    })

    expect(await componentUsage(board.root, 'site')).toEqual([])
  })
})
