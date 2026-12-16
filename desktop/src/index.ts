import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  Menu,
  Notification,
  shell,
} from 'electron'
import { AppImageUpdater, type AppUpdater, NsisUpdater } from 'electron-updater'

import { openFolderTarget } from '@/server/board/root'
import { listServers } from '@/server/servers/registry'
import {
  type CaptureBrowserState,
  DESKTOP_AGENT_TOKEN,
  type DesktopMessage,
} from '@/shared/desktop-pick'
import { FrameboardError } from '@/shared/errors'

import { hasCaptureBrowser, installCaptureBrowser } from './capture-browser'
import { LINKS } from './links'
import {
  boardRequest,
  desktopRequest,
  isBoardPage,
  isLoopback,
  launch,
  messageScript,
  startBoards,
} from './main'
import { type MenuSheet, menuTemplate, offerLabel } from './menu'
import { readAutomaticUpdates, writeAutomaticUpdates } from './preferences'
import { checkRelease } from './release-check'
import { appSpawn, createServers, runsOn } from './servers'
import type { OpenResult } from './start/preload'
import { updateDialog } from './update-dialog'
import {
  createUpdates,
  firstNotice,
  installSource,
  linkSource,
  offerOf,
  updateMode,
  type UpdateOffer,
  type Updates,
} from './updates'

const DAY_MS = 24 * 60 * 60 * 1000

const here = dirname(fileURLToPath(import.meta.url))
const startPage = join(here, 'start', 'index.html')
const startUrl = pathToFileURL(startPage).href
// Windows and macOS draw a window with the executable's own icon, which Linux leaves out.
const windowIcon =
  process.platform === 'linux' ? { icon: join(here, 'icon.png') } : {}
// Packaged, the CLI ships as extra resources. From source, it is the repository's own build.
const resources = app.isPackaged
  ? process.resourcesPath
  : join(here, '..', '..')
const cli = join(resources, 'dist', 'cli.js')
const playwrightCli = join(
  resources,
  'node_modules',
  'playwright-core',
  'cli.js',
)

const servers = createServers({
  spawn: appSpawn({ cli, env: process.env }),
  list: () => listServers(),
  ownedPid: (pid) => runsOn(pid, process.execPath),
})
let window: BrowserWindow | null = null
let firstLaunch = false
let updates: Updates | null = null
let updater: AppUpdater | null = null
let captureBrowser: CaptureBrowserState = 'missing'
/** One page a window shows, from its navigation on. */
interface Visit {
  /** The board's own origin, null on the start card, which takes no message, and until the board is confirmed. */
  origin: string | null
  /** Settles once the board is confirmed and its page listens. */
  ready: Promise<void>
}

const shown = new Map<BrowserWindow, Visit>()
let focused: BrowserWindow | null = null
/** Whether the menu was last built for a window on a board, so a focus change rebuilds it only when that turns. */
let onBoardInMenu = false
let checkingFromMenu = false
// Held so a clicked notification is not collected before its click arrives.
let notice: Notification | null = null
let restartIntoUpdate = false

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  void app.whenReady().then(ready)
}

async function ready(): Promise<void> {
  firstLaunch = await markLaunched()
  // A Windows toast shows only for the ID the installer's shortcut carries.
  if (process.platform === 'win32')
    app.setAppUserModelId('dev.frameboard.desktop')
  // Lets a board page tell it runs inside the app, which routes the rail's opens here.
  app.userAgentFallback = `${app.userAgentFallback} ${DESKTOP_AGENT_TOKEN}${app.getVersion()}`
  app.setAboutPanelOptions({
    applicationName: 'Frameboard',
    applicationVersion: app.getVersion(),
    website: LINKS.repository,
    // The copy `asarUnpack` leaves outside the archive, which the panel cannot read into.
    iconPath: join(here, 'icon.png').replace('app.asar', 'app.asar.unpacked'),
  })
  handleStartCard()
  updates = await createAppUpdates()
  menu()
  window = createWindow()
  await launch({
    openBoard: (root) => servers.open(root),
    showBoard: (url) => show(url),
    showStart: () => showStart(),
  })
  updates.start(DAY_MS)
  await readCaptureBrowser()
}

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 400,
    title: 'Frameboard',
    show: false,
    ...windowIcon,
    webPreferences: {
      // Exposes nothing outside the start card's own `file:` page.
      preload: join(here, 'start', 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  created.once('ready-to-show', () => created.show())
  created.on('closed', () => {
    window = null
  })
  connectWindow(created)
  return created
}

/**
 * Wires a window to the app: the links it may follow, the requests its board
 * page makes, and the state that page hears. Every window gets the same, since
 * a board opened in a new tab is the same board.
 */
function connectWindow(created: BrowserWindow): void {
  shown.set(created, { origin: null, ready: Promise.resolve() })
  created.on('closed', () => {
    shown.delete(created)
    if (focused === created) focused = null
  })
  created.webContents.on('did-navigate', (_event, url) =>
    noteShown(created, url),
  )
  created.webContents.on('will-navigate', (event, url) => {
    if (desktopRequest(url)) {
      event.preventDefault()
      // Only a board's own page asks, never a frame's direct link or its page loaded into the window.
      const main = created.webContents.mainFrame
      if (event.initiator?.frameTreeNodeId === main.frameTreeNodeId) {
        void answerBoard(url, main.url, created)
      }
      return
    }
    if (isStartPage(url) || isLoopback(url)) return
    event.preventDefault()
    openOutside(url)
  })
  created.webContents.setWindowOpenHandler(({ url }) => {
    if (isLoopback(url)) openBoardWindow(url)
    else openOutside(url)
    return { action: 'deny' }
  })
}

/** The window the menu acts on, the one last used or else the first. */
function usedWindow(): BrowserWindow | null {
  return focused ?? window
}

/** Keeps which board a window shows, which the menu's board items and every message wait on. */
function noteShown(created: BrowserWindow, url: string): void {
  const listening = new Promise<void>((resolve) => {
    created.webContents.once('dom-ready', () => resolve())
  })
  const confirm = async () => {
    const onBoard = isBoardPage(url, await listServers())
    // A later navigation or a closed window has put this visit behind it.
    if (shown.get(created) !== visit) return
    visit.origin = onBoard ? new URL(url).origin : null
    menu()
    await listening
    tellState([created])
  }
  const visit: Visit = { origin: null, ready: Promise.resolve() }
  shown.set(created, visit)
  visit.ready = confirm()
}

/** Opens a sheet once the window's page can hear it, so a pick made as a board loads still lands. */
async function openSheet(
  target: BrowserWindow,
  sheet: MenuSheet,
  byKey: boolean,
): Promise<void> {
  const visit = shown.get(target)
  await visit?.ready
  if (shown.get(target) === visit) tell(target, { type: 'open', sheet, byKey })
}

/** Raises a message in a window's own page while that page is a running board's. */
function tell(target: BrowserWindow, message: DesktopMessage): void {
  const origin = shown.get(target)?.origin
  if (!origin) return
  const main = target.webContents.mainFrame
  if (!isBoardPage(main.url, [{ url: origin }])) return
  // A page gone before the script lands hears the state again on its next load.
  main.executeJavaScript(messageScript(message)).catch(() => {})
}

function tellState(targets: Iterable<BrowserWindow> = shown.keys()): void {
  if (!updates) return
  const message: DesktopMessage = {
    type: 'state',
    state: {
      version: app.getVersion(),
      update: updates.state(),
      captureBrowser,
    },
  }
  for (const target of targets) tell(target, message)
}

/** A frame or board a page opens in a new tab, in a window of its own with no preload. */
function openBoardWindow(url: string): void {
  const opened = new BrowserWindow({
    width: 1280,
    height: 800,
    ...windowIcon,
    webPreferences: { sandbox: true, contextIsolation: true },
  })
  connectWindow(opened)
  void opened.loadURL(url)
}

async function show(url: string): Promise<void> {
  await window?.loadURL(url)
}

async function showStart(populated?: string): Promise<void> {
  if (!window) window = createWindow()
  else if (window.isVisible()) window.focus()
  await window.loadFile(startPage, populated ? { query: { populated } } : {})
}

/** The start card's calls, each answered only for the start card's own page. */
function handleStartCard(): void {
  const handle = (
    channel: string,
    answer: (...args: unknown[]) => Promise<unknown> | unknown,
  ) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!isStartPage(event.senderFrame?.url ?? '')) {
        throw new Error('Only the start card may call the app.')
      }
      return answer(...args)
    })
  handle('start:recent', () => startBoards())
  handle('start:first-launch', () => firstLaunch)
  handle('start:open-recent', (root) => openRoot(String(root)))
  handle('start:open-folder', () => chooseAndOpen('open'))
  handle('start:new-board', () => chooseAndOpen('new'))
  handle('start:open-named', (folder, name) =>
    openPicked(String(folder), String(name)),
  )
}

/** Picks a folder and opens it in `into`, the first window unless a board window asked. */
async function chooseAndOpen(
  kind: 'open' | 'new',
  into: BrowserWindow | null = window,
): Promise<OpenResult> {
  const options: Electron.OpenDialogOptions = {
    title:
      kind === 'new'
        ? 'Choose or create a folder for the new board'
        : 'Open a folder as a board',
    buttonLabel: kind === 'new' ? 'Create board' : 'Open',
    properties: ['openDirectory', 'createDirectory'],
  }
  const picked = into
    ? await dialog.showOpenDialog(into, options)
    : await dialog.showOpenDialog(options)
  const folder = picked.filePaths[0]
  if (picked.canceled || folder === undefined) {
    return { ok: false, reason: 'cancelled' }
  }
  return openPicked(folder, undefined, into)
}

/** Opens a picked folder as Open folder does on the board, asking a name for a populated one. */
async function openPicked(
  folder: string,
  name?: string,
  into: BrowserWindow | null = window,
): Promise<OpenResult> {
  let target: string
  try {
    target = await openFolderTarget(
      name === undefined ? { folder } : { folder, name },
    )
  } catch (error) {
    if (
      error instanceof FrameboardError &&
      error.code === 'root-populated' &&
      name === undefined
    ) {
      return { ok: false, reason: 'populated', folder }
    }
    // A folder the system will not let the app read, among others, answers the card too.
    return {
      ok: false,
      reason: 'failed',
      message:
        error instanceof FrameboardError
          ? error.message
          : `Frameboard could not read ${folder}. Check that the app may open it, or pick another folder.`,
    }
  }
  return openRoot(target, into)
}

async function openRoot(
  root: string,
  into: BrowserWindow | null = window,
): Promise<OpenResult> {
  const url = await servers.open(root)
  if (url === null) {
    return {
      ok: false,
      reason: 'failed',
      message: `Frameboard could not start the board in ${root}. Try again, or open another folder.`,
    }
  }
  if (into && !into.isDestroyed()) {
    await into.loadURL(url)
    return { ok: true }
  }
  window ??= createWindow()
  await window.loadURL(url)
  return { ok: true }
}

/** Does what a board page asked for, once the page that asked proves a running board's own. */
async function answerBoard(
  target: string,
  from: string,
  asking: BrowserWindow,
): Promise<void> {
  switch (boardRequest(target, from, await listServers())) {
    case 'pick/open':
      return openFromMenu('open', asking)
    case 'pick/new':
      return openFromMenu('new', asking)
    case 'update/check':
      await updates?.check()
      return
    case 'update/restart':
      return restartToUpdate()
    case 'updates/on':
      return setAutomaticUpdates(true)
    case 'updates/off':
      return setAutomaticUpdates(false)
    case 'capture-browser/install':
      return installFromPage()
    case null:
  }
}

/** The menu's opens, which have no card to report to, so a refusal shows in a dialog. */
async function openFromMenu(
  kind: 'open' | 'new',
  into: BrowserWindow | null,
): Promise<void> {
  const result = await chooseAndOpen(kind, into)
  if (result.ok || result.reason === 'cancelled') return
  if (result.reason === 'populated') return showStart(result.folder)
  void dialog.showMessageBox({ type: 'error', message: result.message })
}

async function installFromMenu(): Promise<void> {
  const result = await installBrowser()
  void dialog.showMessageBox(
    result.ok
      ? {
          type: 'info',
          message: 'Capture browser installed, so home shows each frame',
        }
      : { type: 'error', message: result.message },
  )
}

/** Installs for the settings sheet, whose row shows a success, so only a failure takes a dialog. */
async function installFromPage(): Promise<void> {
  const result = await installBrowser({ again: captureBrowser === 'installed' })
  if (!result.ok)
    void dialog.showMessageBox({ type: 'error', message: result.message })
}

async function installBrowser(
  options?: Parameters<typeof installCaptureBrowser>[1],
): ReturnType<typeof installCaptureBrowser> {
  captureBrowser = 'installing'
  tellState()
  const result = await installCaptureBrowser(playwrightCli, options)
  await readCaptureBrowser()
  return result
}

async function readCaptureBrowser(): Promise<void> {
  captureBrowser = (await hasCaptureBrowser(playwrightCli))
    ? 'installed'
    : 'missing'
  tellState()
}

/** Checks and shows the answer, again for as long as the person retries. One dialog answers two presses in a row. */
async function checkFromMenu(): Promise<void> {
  if (!updates || checkingFromMenu) return
  checkingFromMenu = true
  try {
    for (;;) {
      const { options, press } = updateDialog(
        await updates.check(),
        app.getVersion(),
      )
      const used = usedWindow()
      const { response } = used
        ? await dialog.showMessageBox(used, options)
        : await dialog.showMessageBox(options)
      if (press === null || response !== 0) return
      if (press !== 'retry') return takeUpdate(press)
    }
  } finally {
    checkingFromMenu = false
  }
}

function menu(): void {
  const used = usedWindow()
  onBoardInMenu = used !== null && !!shown.get(used)?.origin
  const template = menuTemplate(
    {
      platform: process.platform,
      version: app.getVersion(),
      offer: offerOf(updates?.state().known ?? null),
      onBoard: onBoardInMenu,
    },
    {
      newBoard: () => void openFromMenu('new', usedWindow()),
      openFolder: () => void openFromMenu('open', usedWindow()),
      showStart: () => void showStart(),
      openSheet: (sheet, byKey, picked) => {
        const target = picked instanceof BrowserWindow ? picked : usedWindow()
        if (target) void openSheet(target, sheet, byKey)
      },
      openPage: openOutside,
      installCaptureBrowser: () => void installFromMenu(),
      checkForUpdates: () => void checkFromMenu(),
      showAbout: () => app.showAboutPanel(),
      takeUpdate,
    },
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Downloads updates where this copy can install them, and links the release elsewhere. */
async function createAppUpdates(): Promise<Updates> {
  const mode = updateMode(process.platform, process.env)
  // Built per platform rather than through `autoUpdater`, so a deb never reaches its updater.
  if (mode === 'auto')
    updater =
      process.platform === 'win32' ? new NsisUpdater() : new AppImageUpdater()
  return createUpdates({
    mode,
    automatic: await readAutomaticUpdates(inProfile('preferences.json')),
    source: updater
      ? installSource(updater)
      : linkSource((forced) =>
          checkRelease({
            version: app.getVersion(),
            statePath: inProfile('release-check.json'),
            forced,
          }),
        ),
    onChange: () => {
      menu()
      tellState()
    },
    onOffer: (offer, { asked }) => void notifyOffer(offer, asked),
  })
}

/** Shows an offer in one notification the first time its version is seen, unless a person just asked. */
async function notifyOffer(offer: UpdateOffer, asked: boolean): Promise<void> {
  const fresh = await firstNotice(
    offer.version,
    inProfile('update-notice.json'),
  )
  if (!fresh || asked || !Notification.isSupported()) return
  notice = new Notification({
    title: offerLabel(offer),
    body:
      offer.action === 'restart'
        ? 'The new version is downloaded. Restart to install it.'
        : 'A new version is out. Download it from the release page.',
  })
  notice.on('click', () => takeUpdate(offer))
  notice.show()
}

function takeUpdate(taken: UpdateOffer): void {
  if (taken.action === 'download') {
    void shell.openExternal(taken.url)
    return
  }
  restartIntoUpdate = true
  app.quit()
}

/** Restarts for a page only while an update is downloaded, since a restart quits the app. */
function restartToUpdate(): void {
  const offer = offerOf(updates?.state().known ?? null)
  if (offer?.action === 'restart') takeUpdate(offer)
}

async function setAutomaticUpdates(on: boolean): Promise<void> {
  if (!updates || updates.state().mode === 'off') return
  updates.setAutomatic(on)
  await writeAutomaticUpdates(inProfile('preferences.json'), on)
}

/** A file in the user data folder, which every choice and record of the app sits in. */
function inProfile(name: string): string {
  return join(app.getPath('userData'), name)
}

/** True on the very first launch, leaving a mark so the hint shows once. */
async function markLaunched(): Promise<boolean> {
  const mark = inProfile('launched')
  if (existsSync(mark)) return false
  try {
    await mkdir(dirname(mark), { recursive: true })
    await writeFile(mark, `${new Date().toISOString()}\n`)
  } catch {
    // An unwritable profile shows the hint again, which costs nothing.
  }
  return true
}

function isStartPage(url: string): boolean {
  return url.split(/[?#]/)[0] === startUrl
}

function openOutside(url: string): void {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
}

let stopping = false
app.on('before-quit', (event) => {
  if (stopping) return
  stopping = true
  event.preventDefault()
  // An update installs only after every started board server has stopped.
  void servers.stopStarted().finally(() => {
    // A failed install quits all the same, rather than leaving the app open with its servers stopped.
    if (restartIntoUpdate && updater) updater.quitAndInstall(false, true)
    app.quit()
  })
})

// An update the app installs on a plain quit goes last, once every window has closed.
app.on('quit', (_event, code) => {
  if (code !== 0 || restartIntoUpdate || !updates?.installsOnQuit()) return
  updater?.quitAndInstall(true, false)
})

app.on('browser-window-focus', (_event, used) => {
  focused = used
  if (onBoardInMenu !== !!shown.get(used)?.origin) menu()
})

app.on('window-all-closed', () => app.quit())
