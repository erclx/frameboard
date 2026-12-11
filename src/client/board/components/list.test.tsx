import '../../styles.css'

import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { liveStore } from '@/client/live/store'
import type {
  BoardComponent,
  BoardComponentList,
} from '@/shared/records/components'
import { contrastOnPage } from '@/test/contrast'

import { ComponentsSection } from './list'

function component(overrides: Partial<BoardComponent>): BoardComponent {
  return {
    name: 'fb-button',
    path: 'assets/components/fb-button.html',
    frames: [],
    components: [],
    orphaned: false,
    variants: [],
    slots: [''],
    ...overrides,
  }
}

function listing(
  ...components: BoardComponent[]
): () => Promise<BoardComponentList> {
  return async () => ({ project: 'site', components })
}

beforeEach(() => {
  act(() =>
    liveStore.setState({
      canWrite: true,
      framePort: 4000,
      frameHost: 'localhost',
    }),
  )
})

afterEach(() => {
  act(() =>
    liveStore.setState({
      canWrite: false,
      board: null,
      framePort: null,
      frameHost: null,
    }),
  )
})

describe('ComponentsSection', () => {
  it('counts the mains in its heading and draws a tile per main, leaving out an orphaned tag', async () => {
    render(
      <ComponentsSection
        project="site"
        load={listing(
          component({
            name: 'fb-button',
            variants: [{ name: 'variant', values: ['primary', 'ghost'] }],
            frames: ['site/home/settings', 'site/home/checkout'],
          }),
          component({ name: 'fb-chip' }),
          component({ name: 'fb-gone', orphaned: true }),
        )}
      />,
    )

    expect(
      await screen.findByRole('button', { name: 'Components, 2' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', {
        name: 'Place a copy of fb-button, 2 variants, in 2 frames',
      }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', {
        name: 'Place a copy of fb-chip, 1 variant, unused',
      }),
    ).toBeVisible()
    expect(screen.queryByText('fb-gone')).toBeNull()
  })

  it("previews each main's variants from the frame port, in the board's theme", async () => {
    const { container } = render(
      <ComponentsSection
        project="my site"
        load={listing(component({ name: 'fb-button' }))}
      />,
    )

    await screen.findByText('fb-button')

    const preview = container.querySelector('iframe')
    expect(preview?.getAttribute('src')).toMatch(
      /^http:\/\/localhost:4000\/frames\/my%20site\/assets\/components\/fb-button\.html\?main=1&theme=(light|dark)&v=0$/,
    )
    expect(preview).toHaveAttribute('tabindex', '-1')
  })

  it('collapses its tiles and opens them again from its heading', async () => {
    const user = userEvent.setup()
    render(
      <ComponentsSection
        project="site"
        load={listing(component({ name: 'fb-button' }))}
      />,
    )
    const heading = await screen.findByRole('button', {
      name: 'Components, 1',
    })

    await user.click(heading)

    expect(heading).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('fb-button')).toBeNull()

    await user.click(heading)

    expect(screen.getByText('fb-button')).toBeVisible()
  })

  it('places a copy of the clicked main', async () => {
    const user = userEvent.setup()
    const place = vi.fn()
    render(
      <ComponentsSection
        project="site"
        load={listing(component({ name: 'fb-chip' }))}
        place={place}
      />,
    )

    await user.click(
      await screen.findByRole('button', { name: /Place a copy of fb-chip/ }),
    )

    expect(place).toHaveBeenCalledWith('fb-chip')
  })

  it('places nothing from a read-only tab', async () => {
    act(() => liveStore.setState({ canWrite: false }))
    render(
      <ComponentsSection
        project="site"
        load={listing(component({ name: 'fb-chip' }))}
      />,
    )

    expect(
      await screen.findByRole('button', { name: /Place a copy of fb-chip/ }),
    ).toBeDisabled()
  })

  it('says how to make the first component when the project holds none', async () => {
    render(<ComponentsSection project="site" load={listing()} />)

    expect(await screen.findByText(/^None yet/)).toHaveTextContent(
      'None yet. Right-click an element, then Create component.',
    )
  })

  it('says the list did not load when the read fails', async () => {
    render(<ComponentsSection project="site" load={async () => null} />)

    expect(await screen.findByText(/did not load/)).toBeVisible()
  })

  describe.each(['light', 'dark'])('in the %s theme', (theme) => {
    beforeEach(() => {
      document.documentElement.classList.toggle('dark', theme === 'dark')
    })

    afterEach(() => {
      document.documentElement.classList.remove('dark')
    })

    it('reads a tile caption at 4.5:1 or better on the tile', async () => {
      render(
        <ComponentsSection
          project="site"
          load={listing(component({ name: 'fb-chip' }))}
        />,
      )

      expect(
        contrastOnPage(await screen.findByText('1 variant')),
      ).toBeGreaterThanOrEqual(4.5)
    })
  })
})
