import { spawn } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  _electron,
  type ElectronApplication,
  expect,
  type Page,
  test,
} from '@playwright/test'

import { serversDir } from '@/server/servers/registry'

// The unpacked binary electron-builder leaves beside each installer:
// linux-unpacked/frameboard-desktop, win-unpacked\Frameboard.exe, or
// mac-arm64/Frameboard.app/Contents/MacOS/Frameboard.
const APP = process.env.FRAMEBOARD_APP ?? ''
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d+\//

// Every folder the app or its servers read sits in one throwaway sandbox, so
// no launch reads or writes the developer's recent boards, profile, or lock.
const sandbox = mkdtempSync(join(tmpdir(), 'frameboard-desktop-'))
const home = join(sandbox, 'home')
const state = join(sandbox, 'state')
const alpha = join(sandbox, 'boards', 'alpha')
const beta = join(sandbox, 'boards', 'beta')
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  XDG_STATE_HOME: state,
  XDG_CONFIG_HOME: join(sandbox, 'config'),
  LOCALAPPDATA: state,
  APPDATA: join(sandbox, 'config'),
} as Record<string, string>
// The single-instance lock keys on this folder, so every launch passes the same one.
const args = [`--user-data-dir=${join(sandbox, 'user-data')}`]

let app: ElectronApplication | undefined
// Every server pid the run has read, so cleanup stops each whatever the registry holds by then.
const seen = new Set<number>()

/** The app this run launched last, refusing when no launch is open. */
function running(): ElectronApplication {
  if (!app) throw new Error('The app is not running.')
  return app
}

/** Launches the packaged app with the Chromium sandbox on, as a user's copy runs. */
function launch(): Promise<ElectronApplication> {
  return _electron.launch({
    executablePath: APP,
    args,
    env,
    chromiumSandbox: true,
    timeout: 60_000,
  })
}

/** The pids of the servers this sandbox's registry records, being every one the app started. */
function serverPids(): number[] {
  const folder = serversDir(env)
  let names: string[]
  try {
    names = readdirSync(folder).filter((name) => name.endsWith('.json'))
  } catch {
    return []
  }
  const pids = names.map(
    (name) =>
      (JSON.parse(readFileSync(join(folder, name), 'utf8')) as { pid: number })
        .pid,
  )
  for (const pid of pids) seen.add(pid)
  return pids
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function portOf(page: Page): string {
  return new URL(page.url()).port
}

/** Quits through the app's own path, killing its process when it has not closed in time. */
async function quit(running: ElectronApplication): Promise<boolean> {
  const closed = new Promise<boolean>((resolve) => {
    running.once('close', () => resolve(true))
    setTimeout(() => resolve(false), 30_000)
  })
  await running.evaluate(({ app: electron }) => electron.quit()).catch(() => {})
  const quitted = await closed
  if (!quitted) running.process().kill()
  return quitted
}

test.beforeAll(() => {
  if (!APP) throw new Error('Set FRAMEBOARD_APP to the packaged app binary.')
  for (const folder of [home, state, alpha, beta])
    mkdirSync(folder, { recursive: true })
})

// A run that fails mid-way still quits the app, and stops any server the quit
// missed, so no `serve` outlives the job step.
test.afterAll(async () => {
  if (app) await quit(app)
  for (const pid of [...seen, ...serverPids()].filter(alive)) process.kill(pid)
  rmSync(sandbox, { recursive: true, force: true })
})

test('opens, reopens, switches through the rail, and stops its servers on quit', async () => {
  let window = await test.step('launch onto the start card', async () => {
    app = await launch()
    const first = await app.firstWindow()
    await expect(
      first.getByRole('button', { name: 'Open folder…' }),
    ).toBeVisible()
    return first
  })

  await test.step('open a folder as a board', async () => {
    await running().evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      })
    }, alpha)
    await window.getByRole('button', { name: 'Open folder…' }).click()
    await window.waitForURL(LOOPBACK, { timeout: 60_000 })
    expect(serverPids()).toHaveLength(1)
  })

  window = await test.step('relaunch onto the same board', async () => {
    const pids = serverPids()
    expect(pids).toHaveLength(1)
    await quit(running())
    app = undefined
    await expect.poll(() => pids.filter(alive), { timeout: 30_000 }).toEqual([])
    app = await launch()
    const relaunched = await app.firstWindow()
    await relaunched.waitForURL(LOOPBACK, { timeout: 60_000 })
    return relaunched
  })

  await test.step('a second launch hands off to the first and exits', async () => {
    const second = spawn(APP, args, { env, stdio: 'ignore' })
    const code = await new Promise<number | string | null>((resolve) => {
      second.once('exit', resolve)
      setTimeout(() => {
        second.kill()
        resolve('still running')
      }, 30_000)
    })
    expect(code).toBe(0)
    expect(running().windows()).toHaveLength(1)
  })

  const alphaPort = portOf(window)

  await test.step('start a second board from the rail', async () => {
    // Inside the app the rail opens the system picker, answered here with an empty folder.
    await running().evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      })
    }, beta)
    await window.locator('a[href="/"]').first().click()
    const rail = window.getByRole('navigation', { name: 'Boards' })
    await rail.getByRole('button', { name: 'New board…' }).click()
    await expect
      .poll(() => portOf(window), { timeout: 60_000 })
      .not.toBe(alphaPort)
    expect(serverPids()).toHaveLength(2)
  })

  await test.step('switch back to the first board through the rail', async () => {
    await window.locator('a[href="/"]').first().click()
    const rail = window.getByRole('navigation', { name: 'Boards' })
    await rail.getByRole('button', { name: /^alpha,/ }).click()
    await expect.poll(() => portOf(window), { timeout: 60_000 }).toBe(alphaPort)
  })

  await test.step('quit stops every server the app started', async () => {
    const pids = serverPids()
    expect(pids).toHaveLength(2)
    await quit(running())
    app = undefined
    await expect.poll(() => pids.filter(alive), { timeout: 30_000 }).toEqual([])
  })
})
