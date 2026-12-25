import { spawn } from 'node:child_process'
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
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

interface Sandbox {
  root: string
  alpha: string
  beta: string
  env: Record<string, string>
  args: string[]
}

// Every folder the app or its servers read sits in one throwaway sandbox per
// drive, kept out of the OS temp folder so the rail still lists its boards,
// and away from the developer's recent boards, profile, and lock.
function newSandbox(root: string): Sandbox {
  const home = join(root, 'home')
  const state = join(root, 'state')
  const browsers = join(root, 'browsers')
  const sandbox = {
    root,
    alpha: join(root, 'boards', 'alpha'),
    beta: join(root, 'boards', 'beta'),
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_STATE_HOME: state,
      XDG_CONFIG_HOME: join(root, 'config'),
      LOCALAPPDATA: state,
      APPDATA: join(root, 'config'),
      PLAYWRIGHT_BROWSERS_PATH: browsers,
      // A packaged Windows drive would otherwise download and run an installer.
      FRAMEBOARD_UPDATES: 'off',
    } as Record<string, string>,
    // The single-instance lock keys on this folder, so every launch passes the same one.
    args: [`--user-data-dir=${join(root, 'user-data')}`],
  }
  for (const folder of [root, home, state, sandbox.alpha, sandbox.beta])
    mkdirSync(folder, { recursive: true })
  installedBrowser(browsers)
  return sandbox
}

/** Leaves the mark of a finished install, all the app reads to call the capture browser installed. */
function installedBrowser(browsers: string): void {
  const { browsers: pinned } = JSON.parse(
    readFileSync(
      join(
        import.meta.dirname,
        '../../node_modules/playwright-core/browsers.json',
      ),
      'utf8',
    ),
  ) as { browsers: { name: string; revision: string }[] }
  const shell = pinned.find(({ name }) => name === 'chromium-headless-shell')
  const place = join(browsers, `chromium_headless_shell-${shell?.revision}`)
  mkdirSync(place, { recursive: true })
  writeFileSync(join(place, 'INSTALLATION_COMPLETE'), '')
}

let box: Sandbox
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
    args: box.args,
    env: box.env,
    chromiumSandbox: true,
    timeout: 60_000,
  })
}

/** The pids of the servers this sandbox's registry records, being every one the app started. */
function serverPids(): number[] {
  const folder = serversDir(box.env)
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

/** The main process's record of the error boxes the app showed. */
interface Refusals {
  shown?: string[]
  refused?: (message: string) => void
}

/**
 * Answers the app's error box in the main process, so a refused open reaches
 * `refusal` rather than a dialog nobody can close.
 */
async function answerErrors(target: ElectronApplication): Promise<void> {
  await target.evaluate(({ dialog }) => {
    const refusals = globalThis as Refusals
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const { message } = args.at(-1) as { message: string }
      refusals.shown = [...(refusals.shown ?? []), message]
      refusals.refused?.(message)
      return { response: 0, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  })
}

/** Forgets the error boxes shown so far, so `refusal` reads only later ones. */
async function forgetRefusals(target: ElectronApplication): Promise<void> {
  await target.evaluate(() => {
    ;(globalThis as Refusals).shown = []
  })
}

/**
 * Rejects with the first error box shown since `forgetRefusals`, so a box
 * shown before this watch settles in the main process still counts.
 */
function refusal(target: ElectronApplication): Promise<never> {
  return target
    .evaluate(
      () =>
        new Promise<string>((resolve) => {
          const refusals = globalThis as Refusals
          const first = refusals.shown?.[0]
          if (first === undefined) refusals.refused = resolve
          else resolve(first)
        }),
    )
    .then((message) => {
      throw new Error(`The app refused the open: ${message}`)
    })
}

/**
 * Settles with `work`, or fails at once with the refusal that beat it. The
 * loser is left pending, so its later rejection is caught here.
 */
function unlessRefused<T>(
  work: Promise<T>,
  refused: Promise<never>,
): Promise<T> {
  work.catch(() => {})
  refused.catch(() => {})
  return Promise.race([work, refused])
}

/** The part of Electron's menu this spec reads, whose types only `desktop/` installs. */
interface MenuItem {
  label: string
  type: string
  enabled: boolean
  click: (event: { triggeredByAccelerator?: boolean }, picked?: unknown) => void
  submenu?: { items: MenuItem[] }
}

/** A menu's items as the running app built them, separators left out. */
function menuItems(
  target: ElectronApplication,
  menu: string,
): Promise<{ label: string; enabled: boolean }[]> {
  return target.evaluate(
    ({ Menu }, name) =>
      (
        ((Menu.getApplicationMenu()?.items ?? []) as MenuItem[]).find(
          (item) => item.label === name,
        )?.submenu?.items ?? []
      )
        .filter((item) => item.type !== 'separator')
        .map(({ label, enabled }) => ({ label, enabled })),
    menu,
  )
}

/** The menu holding Settings, the app's own on macOS and File elsewhere. */
const SETTINGS_MENU = process.platform === 'darwin' ? 'Frameboard' : 'File'

/** Whether the running app's Settings item can be picked. */
async function settingsEnabled(): Promise<boolean | undefined> {
  const items = await menuItems(running(), SETTINGS_MENU)
  return items.find((item) => item.label === 'Settings…')?.enabled
}

/** Picks Settings from the menu, as used in the app's first window or the second it opened. */
async function pickSettings(used: 'first' | 'second' = 'first'): Promise<void> {
  await running().evaluate(
    ({ Menu, BrowserWindow }, { name, at }) => {
      const windows = (BrowserWindow.getAllWindows() as { id: number }[]).sort(
        (a, b) => a.id - b.id,
      )
      const items = (Menu.getApplicationMenu()?.items ?? []) as MenuItem[]
      items
        .find((item) => item.label === name)
        ?.submenu?.items.find((item) => item.label === 'Settings…')
        ?.click({}, windows[at])
    },
    { name: SETTINGS_MENU, at: used === 'first' ? 0 : 1 },
  )
}

/** Reloads the second window, answering as its new page commits rather than once it loads. */
async function reloadSecond(): Promise<void> {
  await running().evaluate(({ BrowserWindow }) => {
    const second = BrowserWindow.getAllWindows().sort(
      (a: { id: number }, b: { id: number }) => a.id - b.id,
    )[1]
    return new Promise<void>((resolve) => {
      second.webContents.once('did-navigate', () => resolve())
      second.webContents.reload()
    })
  })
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
})

test.beforeEach(() => {
  box = newSandbox(test.info().outputPath('sandbox'))
  seen.clear()
})

// A drive that fails mid-way still quits the app, and stops any server the
// quit missed, so no `serve` outlives the job step.
test.afterEach(async () => {
  if (app) await quit(app)
  app = undefined
  for (const pid of [...seen, ...serverPids()].filter(alive)) process.kill(pid)
  // Windows can briefly hold a stopped server's files, which leaves a folder, not a failure.
  try {
    rmSync(box.root, { recursive: true, force: true })
  } catch (error) {
    test.info().annotations.push({
      type: 'cleanup',
      description: `Left ${box.root}: ${String(error)}`,
    })
  }
})

test('opens, reopens, switches through the rail, and stops its servers on quit', async () => {
  let window = await test.step('launch onto the start card', async () => {
    app = await launch()
    await answerErrors(app)
    const first = await app.firstWindow()
    await expect(
      first.getByRole('button', { name: 'Open folder…' }),
    ).toBeVisible()
    return first
  })

  await test.step('hold Settings back on the start card and offer Help', async () => {
    expect(await settingsEnabled()).toBe(false)
    const help = await menuItems(running(), 'Help')
    expect(
      help.filter((item) => item.enabled).map((item) => item.label),
    ).toEqual(
      expect.arrayContaining([
        'Frameboard Help',
        expect.stringMatching(/^What's New in \d+\.\d+\.\d+$/),
        'Report a Bug…',
        'Request a Feature…',
        'Install Capture Browser',
      ]),
    )
  })

  await test.step('open a folder as a board', async () => {
    await running().evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      })
    }, box.alpha)
    await window.getByRole('button', { name: 'Open folder…' }).click()
    // The card reports a refused open on its status line rather than in a box.
    const failed = window.locator('#status.failed')
    await unlessRefused(
      window.waitForURL(LOOPBACK, { timeout: 60_000 }),
      failed.waitFor({ timeout: 60_000 }).then(async () => {
        throw new Error(
          `The start card refused the open: ${await failed.textContent()}`,
        )
      }),
    )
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
    await answerErrors(app)
    return relaunched
  })

  await test.step('a second launch hands off to the first and exits', async () => {
    const second = spawn(APP, box.args, { env: box.env, stdio: 'ignore' })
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
    }, box.beta)
    await window.locator('a[href="/"]').first().click()
    const rail = window.getByRole('navigation', { name: 'Boards' })
    // The click waits on the app loading beta, which a refused open never does.
    await forgetRefusals(running())
    await unlessRefused(
      rail.getByRole('button', { name: 'New board…' }).click(),
      refusal(running()),
    )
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

  await test.step("open settings on the board with the app's version", async () => {
    const version = await running().evaluate(({ app: electron }) =>
      electron.getVersion(),
    )
    const sheet = window.getByRole('dialog', { name: 'Settings' })
    await expect.poll(settingsEnabled).toBe(true)
    // The page binds its keys before it draws, and a press sent earlier is lost.
    await expect(
      window.getByRole('heading', { name: 'Projects' }),
    ).toBeVisible()

    await window.keyboard.press('ControlOrMeta+,')
    await expect(sheet.getByText(`Version ${version}`)).toBeVisible()
    // Only the app's own state names the setting this run launched it with.
    await expect(sheet.getByText(/FRAMEBOARD_UPDATES/)).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(sheet).toBeHidden()

    await pickSettings()
    await expect(sheet).toBeVisible()
    // The app asks the installer, whose answer comes only once its process exits.
    await expect(
      sheet.getByText(/pictures on home\. Installed\./),
    ).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  })

  await test.step('speak to a board opened in a window of its own', async () => {
    const opening = running().waitForEvent('window')
    await window.evaluate(() => void globalThis.open('/', '_blank'))
    const second = await opening
    const sheet = second.getByRole('dialog', { name: 'Settings' })
    await expect(
      second.getByRole('heading', { name: 'Projects' }),
    ).toBeVisible()

    // The reload leaves the app confirming the board again, when a pick must still land.
    await reloadSecond()
    await pickSettings('second')

    await expect(sheet.getByText(/FRAMEBOARD_UPDATES/)).toBeVisible()
    await expect(window.getByRole('dialog', { name: 'Settings' })).toBeHidden()
    await second.close()
  })

  await test.step('quit stops every server the app started', async () => {
    const pids = serverPids()
    expect(pids).toHaveLength(2)
    await quit(running())
    app = undefined
    await expect.poll(() => pids.filter(alive), { timeout: 30_000 }).toEqual([])
  })
})
