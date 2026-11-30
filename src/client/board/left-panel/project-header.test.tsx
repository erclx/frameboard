import '../../styles.css'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

import { TooltipProvider } from '@/client/components/ui/tooltip'
import { liveStore } from '@/client/live/store'
import { openOverlay, overlayStore } from '@/client/palette/overlay'
import { boardListStore, leaveBoardList } from '@/client/servers/servers'
import { boardOf, pageOf } from '@/test/board'

import { ProjectHeader } from './project-header'

const STUDIO = boardOf(pageOf([])).projects[0]!

function renderHeader() {
  render(
    <Router hook={memoryLocation({ path: '/' }).hook}>
      <TooltipProvider>
        <ProjectHeader project={STUDIO} page="home" />
      </TooltipProvider>
    </Router>,
  )
}

async function openProjectMenu() {
  await userEvent.click(screen.getByRole('button', { name: 'Project menu' }))
  return screen.findByRole('menuitem', { name: 'Switch project' })
}

describe('Running boards', () => {
  beforeEach(() => {
    liveStore.setState({ canWrite: true })
    vi.stubGlobal('fetch', async () =>
      Response.json({
        ok: true,
        data: {
          servers: [
            {
              url: 'http://127.0.0.1:4174',
              root: '/home/ada/repos/compass/.frameboard',
              name: 'compass',
              folder: '~/repos/compass',
              port: 4174,
              startedAt: '2026-11-30T10:00:00.000Z',
              version: '0.56.1',
            },
          ],
        },
      }),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    leaveBoardList()
    openOverlay(null)
    liveStore.setState({ canWrite: false })
  })

  async function openRunningBoards() {
    await openProjectMenu()
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Running boards' }),
    )
  }

  it('lists the other running boards by name and port', async () => {
    renderHeader()

    await openRunningBoards()

    expect(
      await screen.findByRole('menuitem', { name: 'compass :4174' }),
    ).toBeInTheDocument()
  })

  it("opens the palette's Stop list from Stop a board", async () => {
    renderHeader()
    await openRunningBoards()

    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Stop a board…' }),
    )

    expect([
      overlayStore.getState().open,
      boardListStore.getState().list,
    ]).toEqual(['commands', 'stop'])
  })

  it('is absent from a reading tab', async () => {
    liveStore.setState({ canWrite: false })
    renderHeader()

    await openProjectMenu()

    expect(
      screen.queryByRole('menuitem', { name: 'Running boards' }),
    ).toBeNull()
  })
})
