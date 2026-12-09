import '../../../styles.css'

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { recorder, SHADOW, tokenValueOf } from './fixtures'
import { ShadowSection } from './shadow'

describe('ShadowSection', () => {
  it('shows a raw shadow by its value with no mark', () => {
    render(
      <ShadowSection
        boxShadow={{ value: '0 2px 4px #0003', token: null, percent: 100 }}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={recorder().write}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'Shadow' })
    expect(trigger).toHaveTextContent('0 2px 4px #0003')
    expect(within(trigger).queryByRole('img')).toBeNull()
  })

  it('writes a shadow token from the menu', async () => {
    const { changes, write } = recorder()
    render(
      <ShadowSection
        boxShadow={{ value: '0 2px 4px #0003', token: null, percent: 100 }}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={write}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Shadow' }))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'shadow-sm' }),
    )

    expect(changes).toEqual([
      { kind: 'style', property: 'box-shadow', value: 'var(--shadow-sm)' },
    ])
  })

  it('writes none for None, which also covers a shadow a rule sets', async () => {
    const { changes, write } = recorder()
    render(
      <ShadowSection
        boxShadow={tokenValueOf('--shadow-sm')}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={write}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Shadow' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'None' }))

    expect(changes).toEqual([
      { kind: 'style', property: 'box-shadow', value: 'none' },
    ])
  })

  it.each([
    ['no shadow', null],
    ['a shadow of none', { value: 'none', token: null, percent: 100 }],
  ])('shows %s as the header and a + alone', (_name, boxShadow) => {
    render(
      <ShadowSection
        boxShadow={boxShadow}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={recorder().write}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Shadow' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Shadow' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add shadow' })).toBeEnabled()
  })

  it('writes the first shadow token from the +', async () => {
    const { changes, write } = recorder()
    render(
      <ShadowSection
        boxShadow={null}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={write}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Add shadow' }))

    expect(changes).toEqual([
      { kind: 'style', property: 'box-shadow', value: 'var(--shadow-sm)' },
    ])
  })

  it('writes a raw shadow from the + where the project names no shadow token', async () => {
    const { changes, write } = recorder()
    render(
      <ShadowSection
        boxShadow={null}
        shadows={[]}
        theme="light"
        disabled={false}
        write={write}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Add shadow' }))

    expect(changes).toEqual([
      {
        kind: 'style',
        property: 'box-shadow',
        value: '0 1px 3px rgb(0 0 0 / 0.2)',
      },
    ])
  })

  it('holds the + off while a shadow is set', () => {
    render(
      <ShadowSection
        boxShadow={tokenValueOf('--shadow-sm')}
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={recorder().write}
      />,
    )

    expect(screen.getByRole('button', { name: 'Add shadow' })).toBeDisabled()
  })

  it('shows differing shadows as Mixed rather than the empty header', () => {
    render(
      <ShadowSection
        boxShadow={null}
        mixed
        shadows={[SHADOW]}
        theme="light"
        disabled={false}
        write={recorder().write}
      />,
    )

    expect(screen.getByRole('button', { name: 'Shadow' })).toHaveTextContent(
      'Mixed',
    )
  })
})
