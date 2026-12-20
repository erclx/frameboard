import { afterEach, describe, expect, it } from 'vitest'

import { createLiveStore } from '@/client/live/store'

import { ANSWERED, HASH, HERO, mount, server } from '../place/write-harness'
import { createSelectionStore } from '../selection'
import { newTextStore } from './new-text'
import { writeText } from './write-text'

describe('writeText', () => {
  // Indices: html 0, head 1, body 2, then the element at 3.
  const KEY = { frame: HERO.ref, index: 3, hash: HASH }
  const EMPTIED = { kind: 'text', value: ' ' } as const

  afterEach(() => {
    newTextStore.setState({ key: null })
  })

  function serving() {
    const { sent, urls, send } = server(200, {
      ok: true,
      data: { ref: HERO.ref, index: 3, hash: ANSWERED },
    })
    const deps = {
      selection: createSelectionStore(),
      live: createLiveStore(),
      send,
      catchUp: async () => {},
    }
    return { sent, urls, deps }
  }

  it('deletes an emptied text in place of writing the empty tag', async () => {
    const { sent, urls, deps } = serving()

    await writeText('studio/home', KEY, [EMPTIED], { ...deps, ownBox: false })

    expect(urls).toEqual(['/api/frames/remove'])
    expect(sent).toEqual([{ ref: HERO.ref, index: 3, hash: HASH }])
  })

  it('asks the frame what draws a box where the caller holds no reading', async () => {
    await mount('<h1>Headline</h1>')
    const { urls, deps } = serving()

    await writeText('studio/home', KEY, [EMPTIED], deps)

    expect(urls).toEqual(['/api/frames/remove'])
  })

  it('empties an element drawing a box of its own, which stays', async () => {
    await mount('<button>Buy now</button>')
    const { urls, deps } = serving()

    await writeText('studio/home', KEY, [EMPTIED], deps)

    expect(urls).toEqual(['/api/frames/edit'])
  })

  it('empties one run beside a child, whose element stays', async () => {
    const { urls, deps } = serving()

    await writeText('studio/home', KEY, [{ ...EMPTIED, run: 0 }], {
      ...deps,
      ownBox: false,
    })

    expect(urls).toEqual(['/api/frames/edit'])
  })

  it('leaves a placed Text not yet used to its own removal', async () => {
    newTextStore.setState({ key: KEY })
    const { urls, deps } = serving()

    await writeText('studio/home', KEY, [EMPTIED], { ...deps, ownBox: false })

    expect(urls).toEqual(['/api/frames/edit'])
  })

  it('writes words as any text edit does', async () => {
    const { sent, urls, deps } = serving()

    await writeText(
      'studio/home',
      KEY,
      [{ kind: 'text', value: 'Doors open' }],
      { ...deps, ownBox: false },
    )

    expect(urls).toEqual(['/api/frames/edit'])
    expect(sent).toMatchObject([
      { change: { kind: 'text', value: 'Doors open' } },
    ])
  })
})
