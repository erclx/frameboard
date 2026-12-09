import '../../styles.css'

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BoardWriteError } from '@/client/live/write'
import type {
  BoardComponentList,
  ComponentAddResult,
} from '@/shared/records/components'

import { createSelectionStore } from '../selection'
import { createDialogStore } from './actions'
import type { CreateComponent } from './calls'
import { CreateComponentDialog } from './create-dialog'

const HASH = 'c'.repeat(64)
const ANSWERED = 'd'.repeat(64)

const HELD: BoardComponentList = {
  project: 'site',
  components: [
    {
      name: 'fb-button',
      path: 'assets/components/fb-button.html',
      frames: [],
      components: [],
      orphaned: false,
      variants: [],
      slots: [],
    },
  ],
}

function made(name: string): ComponentAddResult {
  return {
    ref: 'site/home/settings',
    name,
    path: `assets/components/${name}.html`,
    hash: ANSWERED,
    index: 5,
    dropped: [],
  }
}

/** Opens the dialog on element 5 of the settings frame, labeled `label`. */
function openOn(label: string) {
  act(() =>
    createDialogStore.setState({
      target: {
        page: 'site/home',
        key: { frame: 'site/home/settings', index: 5, hash: HASH },
        label,
      },
    }),
  )
}

function renderDialog(
  create: (body: CreateComponent) => Promise<ComponentAddResult> = async (
    body,
  ) => made(body.name),
) {
  const selection = createSelectionStore()
  const notify = vi.fn()
  render(
    <CreateComponentDialog
      load={async () => HELD}
      create={create}
      selection={selection}
      notify={notify}
    />,
  )
  return { selection, notify }
}

afterEach(() => {
  act(() => createDialogStore.setState({ target: null }))
})

describe('CreateComponentDialog', () => {
  it("prefills a name grown from the element's text, holding a hyphen", async () => {
    renderDialog()
    openOn('Save changes')

    expect(await screen.findByLabelText('Name')).toHaveValue('save-changes')
  })

  it.each([
    ['no hyphen', 'button', /Add a hyphen/],
    ['uppercase', 'Fb-Save', /lowercase/],
    ['a name a main holds', 'fb-button', /already holds fb-button/],
    ['the same name in another case', 'FB-BUTTON', /already holds fb-button/],
    ['nothing', ' ', /Name the component/],
  ])(
    'refuses a name with %s inline, sending nothing',
    async (_case, typed, message) => {
      const user = userEvent.setup()
      const create = vi.fn(async (body: CreateComponent) => made(body.name))
      renderDialog(create)
      openOn('Save changes')
      const field = await screen.findByLabelText('Name')
      await waitFor(() => expect(field).toHaveFocus())

      await user.clear(field)
      await user.type(field, typed)
      await user.click(screen.getByRole('button', { name: 'Create' }))

      expect(screen.getByRole('alert')).toHaveTextContent(message)
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(create).not.toHaveBeenCalled()
    },
  )

  it('clears the refusal once the name is fixed', async () => {
    const user = userEvent.setup()
    renderDialog()
    openOn('Save changes')
    const field = await screen.findByLabelText('Name')
    await user.clear(field)
    await user.type(field, 'save')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await user.type(field, '-it')

    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('posts the element and the name, then selects the copy and closes', async () => {
    const user = userEvent.setup()
    const create = vi.fn(async (body: CreateComponent) => made(body.name))
    const { selection, notify } = renderDialog(create)
    openOn('Save changes')
    await screen.findByLabelText('Name')

    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(create).toHaveBeenCalledWith({
      ref: 'site/home/settings',
      index: 5,
      hash: HASH,
      name: 'save-changes',
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(selection.getState().element).toEqual({
      frame: 'site/home/settings',
      index: 5,
      hash: ANSWERED,
    })
    expect(notify).toHaveBeenCalledWith(made('save-changes'))
  })

  it("keeps the dialog open on the server's refusal, showing it by the field", async () => {
    const user = userEvent.setup()
    renderDialog(async () => {
      throw new BoardWriteError(
        'stale-address',
        'site/home/settings changed since its hash was read, so nothing was written.',
      )
    })
    openOn('Save changes')
    await screen.findByLabelText('Name')

    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'changed since its hash was read',
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('closes on Cancel, writing nothing', async () => {
    const user = userEvent.setup()
    const create = vi.fn(async (body: CreateComponent) => made(body.name))
    renderDialog(create)
    openOn('Save changes')
    await screen.findByLabelText('Name')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(create).not.toHaveBeenCalled()
  })
})
