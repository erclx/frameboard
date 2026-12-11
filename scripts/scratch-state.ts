import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface ScratchState {
  /** Both variables the machine-wide state folder resolves from, so it lands here on every OS. */
  env: { XDG_STATE_HOME: string; LOCALAPPDATA: string }
  dispose: () => void
}

/**
 * A throwaway state folder for a board a script serves, so the copy never
 * joins the developer's recent boards, as the e2e servers already do.
 */
export function scratchState(): ScratchState {
  const folder = mkdtempSync(join(tmpdir(), 'frameboard-state-'))
  return {
    env: { XDG_STATE_HOME: folder, LOCALAPPDATA: folder },
    dispose: () => rmSync(folder, { recursive: true, force: true }),
  }
}
