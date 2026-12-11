import '../../styles.css'

import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { liveStore } from '@/client/live/store'
import { VIEWER_FILE } from '@/shared/model-viewer'
import type { AssetFile } from '@/shared/records/assets'

import { FilesView } from './files'

const HERO: AssetFile = { path: 'hero.png', kind: 'image', size: 1_200 }
const VIEWER: AssetFile = { path: VIEWER_FILE, kind: 'other', size: 800_000 }

function renderFiles(files: AssetFile[]) {
  render(
    <FilesView
      project="studio"
      load={async () => ({ files })}
      loadFonts={async () => ({ version: 1, project: 'studio', fonts: [] })}
    />,
  )
}

beforeEach(() => {
  act(() => liveStore.setState({ canWrite: true }))
})

afterEach(() => {
  act(() => liveStore.setState({ canWrite: false, board: null }))
})

describe('the model viewer runtime', () => {
  it('stays out of the grid and the count', async () => {
    renderFiles([HERO, VIEWER])

    expect(
      await screen.findByRole('heading', { name: 'assets/, 1 file' }),
    ).toBeVisible()
    expect(screen.queryByText(VIEWER_FILE)).toBeNull()
  })

  it('leaves the empty state showing when it is the only file', async () => {
    renderFiles([VIEWER])

    expect(
      await screen.findByRole('heading', { name: 'assets/, 0 files' }),
    ).toBeVisible()
    expect(screen.getByText(/^No files yet/)).toBeVisible()
  })
})

describe('the empty state', () => {
  it('says there are no files once', async () => {
    renderFiles([])

    await screen.findByRole('heading', { name: 'assets/, 0 files' })

    expect(screen.getAllByText(/No file/)).toHaveLength(1)
  })

  it('points at the drop and at Find and Generate', async () => {
    renderFiles([])

    expect(
      await screen.findByText(
        'No files yet. Drop them here, or use Find or Generate above.',
      ),
    ).toBeVisible()
  })

  it('asks for a drop in one line for a project holding files', async () => {
    renderFiles([HERO])

    expect(await screen.findByText('Drop files to add them')).toBeVisible()
    expect(screen.queryByText(/A frame links one/)).not.toBeInTheDocument()
  })
})
