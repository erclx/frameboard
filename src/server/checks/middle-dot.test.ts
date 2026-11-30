import { afterEach, describe, expect, it } from 'vitest'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { readFrame } from './frame-source'
import { checkMiddleDot } from './middle-dot'

let board: TempBoard | undefined

afterEach(() => {
  board?.cleanup()
  board = undefined
})

function middleDotOf(html: string) {
  board = writeBoard({ 'site/home/hero.html': html })
  return checkMiddleDot(
    readFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    }),
  )
}

describe('checkMiddleDot', () => {
  it('reports short runs joined by a middle dot in one text run', () => {
    expect(middleDotOf('<p>Mar 4 · 3 min read · Design</p>')).toMatchObject([
      { rule: 'middle-dot', severity: 'warning', location: { line: 1 } },
    ])
  })

  it('reports a middle dot standing as its own node between two spans', () => {
    expect(
      middleDotOf('<p><span>editing</span> · <span>40s</span></p>'),
    ).toMatchObject([{ rule: 'middle-dot' }])
  })

  it('reports short runs joined by a bullet', () => {
    expect(middleDotOf('<p>Two items • ships Thursday</p>')).toMatchObject([
      { rule: 'middle-dot' },
    ])
  })

  it('counts every element carrying a joined run in one finding', () => {
    const [finding] = middleDotOf('<p>Mar 4 · Design</p>\n<p>editing · 40s</p>')

    expect(finding?.message).toContain('2 elements')
  })

  it('passes a list item opening on a bullet', () => {
    expect(middleDotOf('<ul><li>• Ships Thursday</li></ul>')).toEqual([])
  })

  it('passes a bullet list kept on separate lines inside a pre', () => {
    expect(middleDotOf('<pre>• Fast\n• Cheap</pre>')).toEqual([])
  })

  it('reports short runs joined on one line inside a pre', () => {
    expect(middleDotOf('<pre>Mar 4 · Design\n• Cheap</pre>')).toMatchObject([
      { rule: 'middle-dot' },
    ])
  })

  it('passes a dot joining a run longer than 32 characters', () => {
    expect(
      middleDotOf(
        '<p>Mar 4 · the longer sentence that runs past the short limit</p>',
      ),
    ).toEqual([])
  })

  it('passes a dot written between two characters with no space', () => {
    expect(middleDotOf('<p>A price of 4·2 units</p>')).toEqual([])
  })
})
