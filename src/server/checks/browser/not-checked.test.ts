import { describe, expect, it } from 'vitest'

import { PageExpiredError } from '@/server/capture/warm-browser'

import { notChecked } from './not-checked'

const HERO = { ref: 'site/home/hero', path: 'site/home/hero.html' }

function timeout(message: string): Error {
  const error = new Error(message)
  error.name = 'TimeoutError'
  return error
}

describe('notChecked', () => {
  it.each([
    [
      'names the time a page ran past',
      new PageExpiredError({ ms: 30_000, of: HERO.ref }),
      'did not finish within 30 s',
    ],
    [
      'says a page never loaded',
      timeout('page.goto: Timeout 10000ms exceeded.'),
      'did not load in time',
    ],
    [
      "carries another failure's first line",
      new Error('page.evaluate: Target crashed\nCall log: long'),
      'failed with page.evaluate: Target crashed.',
    ],
  ])('%s', (_name, error, reason) => {
    const { message } = notChecked(HERO, error)

    expect(message).toContain(`site/home/hero was not checked`)
    expect(message).toContain(reason)
    expect(message).not.toContain('Call log')
  })
})
