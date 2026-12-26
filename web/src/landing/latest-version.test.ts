import { describe, expect, it, vi } from 'vitest'

import { latestVersion } from './latest-version'

function answering(body: unknown, status = 200): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status })
}

describe('latestVersion', () => {
  it('names the latest release without its v', async () => {
    const version = await latestVersion({
      request: answering({ tag_name: 'v0.77.0' }),
    })

    expect(version).toBe('0.77.0')
  })

  it('answers null when GitHub refuses the read', async () => {
    const version = await latestVersion({
      request: answering({ message: 'API rate limit exceeded' }, 403),
    })

    expect(version).toBeNull()
  })

  it('answers null when the read never reaches GitHub', async () => {
    const version = await latestVersion({
      request: () => Promise.reject(new TypeError('fetch failed')),
    })

    expect(version).toBeNull()
  })

  it.each([
    ['no tag', {}],
    ['a tag that is no version', { tag_name: 'nightly' }],
    ['a body that is no object', null],
  ])('answers null on %s', async (_case, body) => {
    const version = await latestVersion({ request: answering(body) })

    expect(version).toBeNull()
  })

  it('answers null when the body is not JSON', async () => {
    const version = await latestVersion({
      request: async () => new Response('<html>busy</html>'),
    })

    expect(version).toBeNull()
  })

  it('gives up on a read GitHub never answers', async () => {
    const version = await latestVersion({
      timeoutMs: 1,
      request: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error()))
        }),
    })

    expect(version).toBeNull()
  })

  it('sends the token when the build has one', async () => {
    const request = vi.fn(answering({ tag_name: 'v1.2.3' }))

    await latestVersion({ token: 'build-token', request })

    const headers = new Headers(request.mock.calls[0]?.[1]?.headers)
    expect(headers.get('authorization')).toBe('Bearer build-token')
  })

  it('sends no token when the build has none', async () => {
    const request = vi.fn(answering({ tag_name: 'v1.2.3' }))

    await latestVersion({ token: '', request })

    const headers = new Headers(request.mock.calls[0]?.[1]?.headers)
    expect(headers.has('authorization')).toBe(false)
  })
})
