import { describe, expect, it } from 'vitest'

import { toast } from '@/client/components/ui/toast'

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
    expect(went).toEqual([`here ${LINK}`])
  })

  it('opens a board in a new tab, leaving this one', async () => {
    const { send } = answering({ ok: true, data: { url: LINK } })
    const { went, go } = navigation()

    await createServers(send, go).open(COMPASS, { newTab: true })

    expect(went).toEqual([`new tab ${LINK}`])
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
