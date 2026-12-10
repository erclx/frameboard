import { describe, expect, it } from 'vitest'

import { nameRefusal, suggestName, tileCaption, usedIn } from './describe'

describe('suggestName', () => {
  it('joins the first words of the text with hyphens', () => {
    expect(suggestName('Save changes now please', [])).toBe('save-changes-now')
  })

  it('puts fb- ahead of a single word, so the tag holds a hyphen', () => {
    expect(suggestName('Button', [])).toBe('fb-button')
  })

  it('drops leading digits and marks, since a tag opens on a letter', () => {
    expect(suggestName('3 Café items!', [])).toBe('cafe-items')
  })

  it('numbers a name a main already holds', () => {
    expect(suggestName('Button', ['fb-button', 'fb-button-2'])).toBe(
      'fb-button-3',
    )
  })

  it('falls back to fb-component for text with no letters', () => {
    expect(suggestName('★ 42', [])).toBe('fb-component')
  })
})

describe('nameRefusal', () => {
  it('takes a lowercase name holding a hyphen', () => {
    expect(nameRefusal('fb-save', ['fb-button'])).toBeNull()
  })

  it.each([
    ['an empty name', '  ', /^Name the component/],
    ['a name with no hyphen', 'button', /Add a hyphen/],
    ['a name with uppercase', 'Fb-Save', /lowercase/],
    ['a name opening on a digit', '1-up', /opening on a letter/],
    [
      'a name a built-in element reserves',
      'font-face',
      /browser or the board keeps/,
    ],
  ])('refuses %s', (_case, name, message) => {
    expect(nameRefusal(name, [])).toMatch(message)
  })

  it('refuses a name a main holds in any case, as one element', () => {
    expect(nameRefusal('FB-Button', ['fb-button'])).toBe(
      'assets/components/ already holds fb-button. Pick another name.',
    )
  })
})

describe('tileCaption', () => {
  it('counts every combination of variant values', () => {
    expect(
      tileCaption({
        variants: [
          { name: 'size', values: ['sm', 'md'] },
          { name: 'variant', values: ['primary', 'ghost', 'link'] },
        ],
        frames: ['a/b/c'],
        components: [],
      }),
    ).toEqual(['6 variants', 'in 1 frame'])
  })
})

describe('usedIn', () => {
  it('names the frames and the mains holding a copy', () => {
    expect(usedIn(2, 1)).toBe('in 2 frames, 1 component')
  })

  it('says unused when nothing holds a copy', () => {
    expect(usedIn(0, 0)).toBe('unused')
  })
})
