import { describe, expect, it } from 'vitest'

import { toast } from '@/client/components/ui/toast'
import { recentStore } from '@/client/home/rail/recent'
import { chooseTheme } from '@/client/theme/store'

import { createServers, type RunningBoard } from './servers'

const COMPASS: RunningBoard = {
  url: 'http://127.0.0.1:4174',
  root: '/home/ada/repos/compass/.frameboard',
  name: 'compass',
  folder: '~/repos/compass',
  port: 4174,
  startedAt: '2026-11-30T10:00:00.000Z',
  version: '0.56.1',
}

const LINK = 'http://127.0.0.1:4174/api/access/redeem?ticket=t1'
/** The viewer's choices a switch carries, at their defaults, with no rail list read yet. */
const CHOICES = 'rail=rail&layout=grid&keys=on'
/** The link a switch to another board follows, landing on its home under this tab's theme and choices. */
const SWITCH = `${LINK}&landing=home&theme=system&${CHOICES}`

/** A server answering every request with `body`, recording each path and body sent. */
function answering(body: unknown, status = 200) {
  const sent: { path: string; body: unknown }[] = []
  const send: typeof fetch = async (path, init) => {
    sent.push({ path: String(path), body: JSON.parse(String(init?.body)) })
    return Response.json(body, { status })
  }
  return { sent, send }
}

/** Where each opened link went. */
function navigation() {
  const went: string[] = []
  return {
    went,
    go: {
      here: (url: string) => went.push(`here ${url}`),
      newTab: (url: string) => went.push(`new tab ${url}`),
    },
  }
}

/** The toasts raised while `run` ran, by title. */
async function toastsDuring(run: () => Promise<void>): Promise<string[]> {
  const titles: string[] = []
  const add = toast.add
  toast.add = (options) => {
    titles.push(String(options.title))
    return add(options)
  }
  try {
    await run()
  } finally {
    toast.add = add
  }
  return titles
}

describe('servers', () => {
  it('lists the other running boards', async () => {
    const { sent, send } = answering({ ok: true, data: { servers: [COMPASS] } })

    const listed = await createServers(send).list()

    expect(listed).toEqual([COMPASS])
    expect(sent).toEqual([{ path: '/api/servers/list', body: {} }])
  })

  it("carries this tab's dark theme to the next board", async () => {
    const { send } = answering({
      ok: true,
      data: { root: COMPASS.root, url: LINK },
    })
    const { went, go } = navigation()
    chooseTheme('dark')

    try {
      await createServers(send, go).open(COMPASS)
    } finally {
      chooseTheme('system')
    }

    expect(went).toEqual([`here ${LINK}&landing=home&theme=dark&${CHOICES}`])
  })

  it('opens a board here through its own link', async () => {
    const { sent, send } = answering({
      ok: true,
      data: { root: COMPASS.root, url: LINK },
    })
    const { went, go } = navigation()

    await createServers(send, go).open(COMPASS)

    expect(sent).toEqual([
      { path: '/api/servers/open', body: { root: COMPASS.root } },
    ])
    expect(went).toEqual([`here ${SWITCH}`])
  })

  it('opens a board in a new tab, leaving this one', async () => {
    const { send } = answering({ ok: true, data: { url: LINK } })
    const { went, go } = navigation()

    await createServers(send, go).open(COMPASS, { newTab: true })

    expect(went).toEqual([`new tab ${SWITCH}`])
  })

  it('stops a board and says so', async () => {
    const { sent, send } = answering({
      ok: true,
      data: { root: COMPASS.root, stopped: true },
    })

    const titles = await toastsDuring(() => createServers(send).stop(COMPASS))

    expect(sent).toEqual([
      { path: '/api/servers/stop', body: { root: COMPASS.root } },
    ])
    expect(titles).toEqual(['Stopped compass'])
  })

  it('raises a toast and opens no tab when the board has gone away', async () => {
    const { send } = answering(
      {
        ok: false,
        error: {
          code: 'server-not-running',
          message: 'No Frameboard server is running for it any more.',
        },
      },
      404,
    )
    const { went, go } = navigation()

    const titles = await toastsDuring(() =>
      createServers(send, go).open(COMPASS),
    )

    expect(titles).toEqual(["Couldn't open compass"])
    expect(went).toEqual([])
  })
})

describe('board rail calls', () => {
  const CANON = { root: '/home/ada/repos/canon/.frameboard', name: 'canon' }

  it('lists the recent boards', async () => {
    const board = {
      ...CANON,
      folder: '~/repos/canon',
      running: false,
      self: false,
    }
    const { sent, send } = answering({ ok: true, data: { boards: [board] } })

    expect(await createServers(send).recent()).toEqual([board])
    expect(sent).toEqual([{ path: '/api/boards/list', body: {} }])
  })

  it('starts a recorded board and opens it in a new tab on request', async () => {
    const { sent, send } = answering({
      ok: true,
      data: { root: CANON.root, url: LINK },
    })
    const { went, go } = navigation()

    const started = await createServers(send, go).start(CANON, { newTab: true })

    expect(started).toBe(true)
    expect(sent).toEqual([
      { path: '/api/boards/start', body: { root: CANON.root } },
    ])
    expect(went).toEqual([`new tab ${SWITCH}`])
  })

  it('carries the rail list with the started board marked open', async () => {
    const { send } = answering({
      ok: true,
      data: { root: CANON.root, url: LINK },
    })
    const { went, go } = navigation()
    const there = {
      ...CANON,
      folder: '~/repos/canon',
      running: false,
      self: false,
      missing: false,
    }
    const here = { ...there, root: '/home/ada/here', running: true, self: true }
    recentStore.setState({ boards: [here, there] })

    try {
      await createServers(send, go).start(CANON)
    } finally {
      recentStore.setState({ boards: null })
    }

    const carried = new URL(went[0]?.replace(/^here /, '') ?? '').searchParams
    expect(JSON.parse(carried.get('boards') ?? 'null')).toEqual([
      { ...here, self: false },
      { ...there, running: true, self: true },
    ])
  })

  it('raises a toast and opens nothing when a start is refused', async () => {
    const { send } = answering(
      {
        ok: false,
        error: { code: 'server-not-running', message: 'It did not start.' },
      },
      404,
    )
    const { went, go } = navigation()
    let started: boolean | undefined

    const titles = await toastsDuring(async () => {
      started = await createServers(send, go).start(CANON)
    })

    expect(started).toBe(false)
    expect(titles).toEqual(["Couldn't open canon"])
    expect(went).toEqual([])
  })

  it('browses the home folder when no path is named', async () => {
    const { sent, send } = answering({ ok: true, data: { path: '/home/ada' } })

    await createServers(send).browse()
    await createServers(send).browse('/home/ada/Documents')

    expect(sent).toEqual([
      { path: '/api/boards/browse', body: {} },
      { path: '/api/boards/browse', body: { path: '/home/ada/Documents' } },
    ])
  })

  it('opens a named board folder inside a picked folder, here', async () => {
    const { sent, send } = answering({
      ok: true,
      data: { root: '/home/ada/Documents/Frameboard', url: LINK },
    })
    const { went, go } = navigation()

    await createServers(send, go).openFolder(
      '/home/ada/Documents',
      'Frameboard',
    )

    expect(sent).toEqual([
      {
        path: '/api/boards/open',
        body: { folder: '/home/ada/Documents', name: 'Frameboard' },
      },
    ])
    expect(went).toEqual([`here ${LINK}`])
  })

  it('throws an open-folder refusal for the dialog to show', async () => {
    const { send } = answering(
      {
        ok: false,
        error: { code: 'root-populated', message: 'Name a board folder.' },
      },
      409,
    )

    await expect(
      createServers(send).openFolder('/home/ada/Documents'),
    ).rejects.toMatchObject({ code: 'root-populated' })
  })

  it("asks the desktop app for each of its pickers through the page's own address", () => {
    const { went, go } = navigation()
    const calls = createServers(answering({}).send, go)

    calls.systemPicker('open')
    calls.systemPicker('new')

    expect(went).toEqual([
      'here /_desktop/pick/open',
      'here /_desktop/pick/new',
    ])
  })

  it('forgets a board', async () => {
    const { sent, send } = answering({
      ok: true,
      data: { root: CANON.root, forgotten: true },
    })

    expect(await createServers(send).forget(CANON)).toBe(true)
    expect(sent).toEqual([
      { path: '/api/boards/forget', body: { root: CANON.root } },
    ])
  })
})
