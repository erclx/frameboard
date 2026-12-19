import { PageExpiredError } from '@/server/capture/warm-browser'
import type { Finding } from '@/shared/records/check'

import { findingFor, type RuleDoc } from '../rule'
import type { RenderedTarget } from './layout'

export const NOT_CHECKED_RULES: RuleDoc[] = [
  {
    id: 'not-checked',
    tier: 'browser',
    severity: 'error',
    description:
      'The server could not finish checking a frame in its browser, as when a file it loads never arrives or a script never ends, so nothing the browser rules would find is known',
  },
]

const finding = findingFor(NOT_CHECKED_RULES)

/** The one finding for a frame whose browser check threw `error`, saying why and what to do. */
export function notChecked(
  { ref, path }: Pick<RenderedTarget, 'ref' | 'path'>,
  error: unknown,
): Finding {
  return finding('not-checked', {
    frame: ref,
    path,
    message: `${ref} was not checked in the browser, since ${reasonOf(error)}`,
  })
}

/** Whether `findings` come of a check that failed rather than of a whole reading. */
export function isUnchecked(findings: readonly Finding[]): boolean {
  return findings.some(({ rule }) => rule === 'not-checked')
}

function reasonOf(error: unknown): string {
  if (error instanceof PageExpiredError) {
    return `its page did not finish within ${error.life.ms / 1000} s. Look for a script that never ends, then check it again.`
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return 'its page did not load in time. Look for a script or a stylesheet that never arrives, then check it again.'
  }
  const message = error instanceof Error ? error.message : String(error)
  // A browser error goes on to its call log.
  return `its page failed with ${message.split('\n', 1)[0]}. Check it again.`
}
