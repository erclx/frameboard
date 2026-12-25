import { randomUUID } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { readFile, stat } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, relative, sep } from 'node:path'

import { serve } from '@hono/node-server'

import { viewDevice } from '@/shared/frame-widths'
import type { FrameChange } from '@/shared/records/changes'
import type { Finding } from '@/shared/records/check'
import type { FrameRecord, ListResult } from '@/shared/records/list'
import { THEMES } from '@/shared/theme'

import { type Access } from './access/guard'
import { cookieName, loadBoardKey } from './access/key'
import { createTickets } from './access/tickets'
import { createApp, isBoardHost } from './app'
import { createAssetUsage } from './board/asset-usage'
import { FRAME_EXTENSION, scanBoard } from './board/scan'
import {
  launchCaptureBrowser,
  type Launcher,
  MEASURE_ARGS,
} from './capture/browser'
import { measureAcross } from './capture/fit'
import { createWarmFilmstripRenderer } from './capture/images'
import {
  createWarmRenderer,
  MEASURE_LIFE_MS,
  PAGE_LIFE_MS,
} from './capture/render'
import { createWarmSectionRenderer } from './capture/section-image'
import { createThumbnailStore, type ThumbnailStore } from './capture/thumbnails'
import { createWarmBrowser } from './capture/warm-browser'
import { type ChangeTracker, createChangeTracker } from './changes/tracker'
import { checkRendered } from './checks/browser/rendered'
import { readConfig } from './checks/frame'
import { boardPath, frameFrom, readFrame } from './checks/frame-source'
import { checkOutranked } from './checks/outranked'
import { landReserved } from './claims/land'
import { type ClaimsPush, createClaimsPush } from './claims/push'
import { clipboardFiles } from './clipboard/files'
import { type LiftRules, liftThrough } from './components/lift'
import { contentHash } from './edit/address'
import { startFrameOrigin } from './frame-origin/listener'
import { History } from './history/stack'
import { emptyTrash } from './history/trash'
import { type BoardFeed, createBoardFeed } from './live/feed'
import {
  type BoardFindings,
  createBoardFindings,
  recheckRefs,
} from './live/findings'
import { createHub, type LiveHub } from './live/hub'
import {
  createHug,
  type Hug,
  type MeasureFrame,
  ownFileRefs,
  writtenSinceLayout,
} from './live/hug'
import { openBoard } from './live/open-board'
import { readFolders } from './live/project-folders'
import {
  createFrameKeys,
  createRememberedStore,
  type KeyMaker,
  type RememberedFrame,
} from './live/remembered'
import {
  acrossWidths,
  createRenderedFindings,
  type RenderedFindings,
} from './live/rendered-findings'
import { createSelectionHolder } from './live/selection'
import { createStartChecks } from './live/start-checks'
import {
  type BoardWatcher,
  type MovedFolder,
  ownReloadRefs,
  placedRefs,
  rekittedRefs,
  relistedRefs,
  reloadRefs,
  unmovedRefs,
  watchBoard,
} from './live/watch'
import { createDelivery, type Delivery } from './notes/delivery'
import { createDispatcher } from './notes/dispatch'
import {
  boardView,
  markDelivered,
  NOTES_FILE,
  notesPath,
  pageView,
  queuedFor,
} from './notes/store'
import { createPreviewSlot } from './preview/listener'
import type { CliEntry } from './servers/spawn'

// Loopback only: the board serves the operator's own files, so it stays off the LAN.
const HOSTNAME = '127.0.0.1'

/**
 * How long a batch's changes wait, so a large hand write reaching a batch
 * before history records the step is withdrawn rather than marked.
 */
const OWN_GRACE_MS = 1000

/**
 * How long a folder a rename moved keeps its unchanged frames from reloading,
 * well past the watcher reporting the move under load.
 */
const MOVED_MS = 10_000

export interface StartOptions {
  clientDir: string
  /** The folder holding the faces every frame imports. */
  facesDir: string
  root: string
  /** The absolute `--tokens` sheet standing in for the board's `tokens.css`, when given. */
  tokens?: string
  port: number
  /** Fail on a taken port rather than falling back to one the OS assigns. */
  strictPort?: boolean
  /** Opens a browser tab, for a second `serve` asking this one to open the board. */
  openUrl: (url: string) => void
  /** Launches the warm browser, the headless shell unless a test stands in. */
  launch?: Launcher
  /** How long any page stays open on a warm browser, unless a test asks for less. */
  pageLifeMs?: number
  /** What runs ahead of each slice of the start's static check, unless a test stands in. */
  pause?: () => Promise<void>
  /** The command a note starts a session with, from `FRAMEBOARD_DISPATCH`, run in `cwd`. */
  dispatch?: { command: string; cwd: string; env: NodeJS.ProcessEnv }
  /** Mounts `GET /api/access/open`, which hands any local browser a writing tab. */
  openRoute?: boolean
  /** Gives a reading tab the Edit button and mounts the grant it posts. */
  editButton?: boolean
  /**
   * What `POST /api/shutdown` runs, the same stop `serve` runs on abort,
   * removing the address file and the machine-wide entry before closing.
   */
  shutdown?: () => void
  /** The environment the machine-wide servers folder resolves from, `process.env` when absent. */
  env?: NodeJS.ProcessEnv
  /** The running CLI, which a board the home rail starts runs `serve` as. Absent, nothing starts. */
  cliEntry?: CliEntry
}

/**
 * The live board tabs, counting writers apart, since `serve` waits on a
 * writer and a hand-typed tab cannot change the board.
 */
export class BoardTabs {
  #count = 0
  #writers = 0
  readonly #events = new EventEmitter()

  get count(): number {
    return this.#count
  }

  get writers(): number {
    return this.#writers
  }

  open(writer: boolean): void {
    this.#count += 1
    if (writer) {
      this.#writers += 1
      this.#events.emit('writer')
    }
  }

  close(writer: boolean): void {
    this.#count = Math.max(0, this.#count - 1)
    if (writer) this.#writers = Math.max(0, this.#writers - 1)
  }

  /** True once a writing tab is connected, false when none connects within `ms`. */
  async waitForWriter(ms: number): Promise<boolean> {
    if (this.#writers > 0) return true
    try {
      await once(this.#events, 'writer', { signal: AbortSignal.timeout(ms) })
      return true
    } catch {
      return false
    }
  }
}

export interface RunningServer {
  hostname: string
  /** The port actually bound, which differs from the requested one when that was 0 or taken. */
  port: number
  /** The port frames load from, a free one on each start, apart from the board's. */
  framePort: number
  tabs: BoardTabs
  /** The board folder's watcher, whose batches any later check can follow without a second one. */
  watcher: BoardWatcher
  /** Sets the token the write routes accept, once the address file records it. */
  authorize: (token: string) => void
  /** The board's address with a fresh single-use ticket, which a browser trades for the write cookie. */
  boardUrl: () => string
  /** Resolves once every queued turn has finished, and resolves again on a later call. */
  close: () => Promise<void>
}

export async function startServer({
  strictPort = true,
  port,
  ...options
}: StartOptions): Promise<RunningServer> {
  try {
    return await listen({ ...options, port })
  } catch (error) {
    const taken = (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
    if (strictPort || !taken || port === 0) throw error
    return listen({ ...options, port: 0 })
  }
}

async function listen({
  clientDir,
  facesDir,
  root,
  tokens,
  port,
  openUrl,
  launch,
  pageLifeMs: lifeMs = PAGE_LIFE_MS,
  pause,
  dispatch,
  openRoute,
  editButton,
  shutdown,
  env,
  cliEntry,
}: Omit<StartOptions, 'strictPort'>): Promise<RunningServer> {
  const tabs = new BoardTabs()
  const tickets = createTickets()
  let bound = 0
  let token: string | null = null
  const boundPort = () => bound
  const access: Access = {
    token: () => token,
    key: await loadBoardKey(root),
    cookieName: cookieName(root),
    isOwnOrigin: (host) => isBoardHost(host, bound),
  }
  const boardUrl = () =>
    `http://${HOSTNAME}:${bound}/api/access/redeem?ticket=${tickets.mint().ticket}`
  // One scan at a time, so a slow scan never sends an older board.
  let scanning: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
    const run = scanning.then(task)
    scanning = run.catch(() => {})
    return run
  }
  let closing: Promise<void> | undefined
  const findings = createBoardFindings(root, tokens ?? null)
  const delivery = createDelivery({
    pending: (session) => queuedFor(root, session),
    markDelivered: (id, session) =>
      markDelivered(root, id, session, new Date()),
    onListeners: (listeners) => hub.broadcast({ type: 'listeners', listeners }),
    now: () => new Date(),
  })
  const dispatcher = dispatch
    ? createDispatcher({ ...dispatch, root })
    : undefined
  // The history lives in memory, so a trash a previous server left holds nothing it can undo.
  await emptyTrash(root)
  const tracker = createChangeTracker(root)
  // A log that fails to save costs the next start its marks, never this one its changes.
  const saveLog = () => tracker.save().catch(() => {})
  const keys = createFrameKeys(root, { tokens })
  // The files each frame's keys cover past its folders, for the next start to key it by.
  const outside = new Map<string, string[]>()
  const keysOf = async (frame: FrameRecord) => {
    const now = await keys.of(frame)
    if (now) outside.set(frame.ref, now.outside)
    return now
  }
  // The key each hugging frame's stored size was measured under.
  const measured = new Map<string, string>()
  const store = createRememberedStore(root, () => {
    const frames: Record<string, RememberedFrame> = findings.kept()
    for (const { ref } of scanned.board ? framesOf(scanned.board) : []) {
      const key = measured.get(ref)
      if (key !== undefined) frames[ref] = { ...frames[ref], measured: key }
      const files = outside.get(ref) ?? []
      if (files.length > 0) frames[ref] = { ...frames[ref], outside: files }
    }
    return frames
  })
  /** Rechecks `refs` in the scan turn, keeping each result under what it was read from. */
  const recheck: Recheck = async (board, refs) => {
    const asked = new Set(refs)
    const named = await Promise.all(
      framesOf(board)
        .filter(({ ref }) => asked.has(ref))
        .map(async (frame) => {
          const key = (await keysOf(frame))?.checks
          return key === undefined ? [] : [[frame.ref, key] as const]
        }),
    )
    const changed = findings.update(board, refs, new Map(named.flat()))
    startChecks.drop(Object.keys(changed))
    if (Object.keys(changed).length > 0) store.saveSoon()
    return changed
  }
  const startChecks = createStartChecks({
    inTurn,
    pause,
    check: async (refs) => {
      if (closing || !scanned.board) return
      const changed = await recheck(scanned.board, refs)
      if (Object.keys(changed).length > 0) {
        hub.broadcast({ type: 'findings', findings: changed })
      }
    },
  })
  const settling = new Map<ReturnType<typeof setTimeout>, () => void>()
  // The bytes each frame's held `outranked` warning was raised against.
  const raised = new Map<string, string>()
  // The grace each frame's latest agent write waits out, which `check` waits on.
  const graces = new Map<string, Promise<void>>()
  const settleLater = (held: FrameChange[]) => {
    let release = () => {}
    const done = new Promise<void>((resolve) => {
      release = resolve
    })
    for (const change of held) graces.set(change.frame, done)
    const timer = setTimeout(() => {
      settling.delete(timer)
      void inTurn(async () => {
        const changes = tracker.settle(held)
        if (changes.length > 0) {
          hub.broadcast({ type: 'changes', changes })
          await saveLog()
        }
        const sent = changeFindings(root, changes, tracker, findings, raised)
        if (Object.keys(sent).length > 0) {
          hub.broadcast({ type: 'findings', findings: sent })
        }
      }).finally(() => {
        for (const change of held) {
          if (graces.get(change.frame) === done) graces.delete(change.frame)
        }
        release()
      })
    }, OWN_GRACE_MS)
    settling.set(timer, release)
  }
  // The board the tabs last received, which a moved frame's stamp is read against.
  const shown: { board: ListResult | null } = { board: null }
  // Not `shown`, since a tab's snapshot can scan a placement before its batch.
  const scanned: ScannedBoard = { board: null, unmeasured: [] }
  let moved: MovedFolder[] = []
  const recentlyMoved = () => {
    moved = moved.filter(({ at }) => Date.now() - at < MOVED_MS)
    return moved
  }
  // The board's own write rereads its frames in turn, so its batch reads as nothing new.
  const history = new History(
    root,
    (counts) => hub.broadcast({ type: 'history', ...counts }),
    (step, side) => {
      if (step.renamed) {
        for (const change of step.changes) {
          if (change.kind !== 'moved') continue
          moved = [
            ...recentlyMoved(),
            {
              from: side === 'after' ? change.from : change.to,
              path: side === 'after' ? change.to : change.from,
              at: Date.now(),
            },
          ]
        }
        const from = side === 'after' ? 'before' : 'after'
        feed.rename(step.renamed[from], step.renamed[side])
      }
      void inTurn(() => tracker.own(step))
    },
  )
  const selection = createSelectionHolder(() => tabs.writers)
  // A frame's script carries this port's `Origin`, which the guard refuses.
  const frameOrigin = await startFrameOrigin({
    root,
    facesDir,
    tokens,
    version: tracker.version,
  })
  const hub = createHub({
    tabs,
    port: boundPort,
    framePort: () => frameOrigin.port,
    access,
    snapshot: (deliver) =>
      inTurn(async () => {
        await feed.join(await feed.scan(), (board) => {
          shown.board = board
          deliver(board)
        })
      }),
    findings: () => inTurn(async () => findings.all()),
    notes: () => inTurn(() => boardView(root)),
    delivery,
    history: () => history.counts(),
    claims: () => inTurn(() => claims.read()),
    changes: () => inTurn(async () => tracker.log()),
    closeTab: selection.closeTab,
    dispatch: dispatcher !== undefined,
    editButton,
  })
  const feed = createBoardFeed(hub, {
    look: async () => {
      const board = await scanBoard(root)
      const names = board.projects.map(({ name }) => name)
      return { board, folders: await readFolders(root, names) }
    },
    onFound: (before, after) => {
      moved = [
        ...recentlyMoved(),
        { from: join(root, before), path: join(root, after), at: Date.now() },
      ]
    },
  })
  const claims = createClaimsPush(root, {
    broadcast: (list) => hub.broadcast({ type: 'claims', claims: list }),
    inTurn,
  })
  // One browser for every renderer, each on its own queue.
  const browser = createWarmBrowser(() =>
    launchCaptureBrowser({
      purpose: 'Board PNGs, thumbnails, and browser checks',
      launch,
    }),
  )
  // Renders, checks, and fits read frames where a tab does.
  const baseUrl = () => `http://${HOSTNAME}:${frameOrigin.port}`
  const renderFrame = createWarmRenderer({
    baseUrl,
    browser,
    scale: 2,
    lifeMs,
  })
  const renderFilmstrip = createWarmFilmstripRenderer({
    baseUrl,
    browser,
    lifeMs,
  })
  const renderSection = createWarmSectionRenderer({ baseUrl, browser, lifeMs })
  const thumbnails = createThumbnailStore({
    root,
    run: randomUUID().slice(0, 8),
    render: createWarmRenderer({ baseUrl, browser, scale: 0.5, lifeMs }),
    onRendered: (theme, stamps) =>
      hub.broadcast({ type: 'thumbnails', theme, stamps }),
  })
  // Captures a previous server left could show a frame edited while none ran.
  await thumbnails.empty()
  // The running recheck's key, read ahead of it. The queue runs one at a time.
  let rendering: string | undefined
  const rendered = createRenderedFindings({
    check: async (frame) => {
      rendering = (await keysOf(frame))?.rendered
      const path = boardPath(root, frame.path)
      const list = await acrossWidths({ ...frame, path }, (box) =>
        browser.use((shell) =>
          checkRendered(shell, {
            baseUrl: baseUrl(),
            root,
            frame: {
              ref: frame.ref,
              path,
              box,
              scroll: frame.scroll,
              hugHeight: frame.hugHeight,
              ...viewDevice(frame, box.width),
            },
            config: readConfig(root, frame.project),
            lifeMs,
          }),
        ),
      )
      if (list === null) return null
      // Left to a newer write's batch, since this read used the old box.
      return (await modifiedAt(frame.path)) === frame.modifiedAt ? list : null
    },
    onResult: (ref, list, ran) => {
      const before = findings.rendered([ref])[ref]
      // A failed recheck is no reading, so the next start runs it again.
      const changed = findings.setRendered(
        ref,
        list,
        ran ? rendering : undefined,
      )
      store.saveSoon()
      if (JSON.stringify(before) === JSON.stringify(list)) return
      if (Object.keys(changed).length > 0) {
        hub.broadcast({ type: 'findings', findings: changed })
      }
    },
  })
  // A second browser, since a fit holds text as the checks and desktop Chrome lay it out.
  const measureBrowser = createWarmBrowser(() =>
    launchCaptureBrowser({
      purpose: 'Frame fits and hugs',
      launch,
      args: MEASURE_ARGS,
    }),
  )
  const measure: MeasureFrame = (frame, box) =>
    browser.use((hinted) =>
      measureBrowser.use((unhinted) =>
        measureAcross([hinted, unhinted], {
          baseUrl: baseUrl(),
          ref: frame.ref,
          box: box ?? frame.box,
          hugWidth: box === undefined && frame.hugWidth,
          fonts: 'wait',
          lifeMs: Math.min(lifeMs, MEASURE_LIFE_MS),
        }),
      ),
    )
  const lift: LiftRules = (frame, index) =>
    browser.use((shell) => liftThrough(shell, baseUrl(), lifeMs)(frame, index))
  const hug = createHug({
    root,
    measure,
    remember: async (frame) => {
      const at = await keysOf(frame)
      return (size) => {
        if (!at) return
        measured.set(frame.ref, at.measured(size))
        store.saveSoon()
      }
    },
  })
  const assetUsage = createAssetUsage(root)
  const preview = createPreviewSlot({ root, facesDir, tokens })
  const app = createApp({
    clientDir,
    facesDir,
    tokens,
    root,
    port: boundPort,
    framePort: () => frameOrigin.port,
    tickets,
    openRoute,
    editButton,
    shutdown,
    env,
    cliEntry,
    delivery,
    dispatch: dispatcher,
    history,
    selection,
    renderFrame,
    renderFilmstrip,
    renderSection,
    clipboard: clipboardFiles(),
    preview,
    thumbnails,
    measure,
    lift,
    frameVersion: tracker.version,
    // Waits its turn behind a batch still logging the agent's write.
    settledVersion: (ref, hash) =>
      inTurn(async () => tracker.version(ref, hash)),
    assetUsage,
    checks: {
      refresh: (refs) =>
        inTurn(async () => {
          try {
            const board = await scanBoard(root)
            rendered.queue(board, rendered.retries(refs))
            startChecks.front(refs)
            rendered.front(refs)
            // Takes in an unbatched agent write, so its findings land before the answer.
            const held = await tracker.update(
              board,
              refs.map(
                (ref) => join(root, ...ref.split('/')) + FRAME_EXTENSION,
              ),
              await claims.read(),
            )
            if (held.length > 0) settleLater(held)
          } catch {
            // A board folder mid-removal does not scan, and the batch catches up.
          }
        }),
      settle: async (refs) => {
        await Promise.all(refs.map((ref) => graces.get(ref)))
        await startChecks.settle(refs)
        await rendered.settle(refs)
      },
      unheard: rendered.unheard,
      rendered: findings.rendered,
      changed: findings.changed,
      unavailable: rendered.unavailable,
    },
    actions: {
      access,
      // A running server's tabs have long since reconnected, so it waits for none.
      open: () =>
        openBoard({
          tabs,
          url: boardUrl,
          open: openUrl,
          graceMs: 0,
        }),
      // In the scan turn, the log's one writer, so tabs hear marks before the jump.
      show: (refs, author) =>
        inTurn(async () => {
          const changes = tracker.show(refs, author)
          if (changes.length > 0) {
            hub.broadcast({ type: 'changes', changes })
            await saveLog()
          }
          hub.broadcast({ type: 'show', ref: refs[0] ?? '' })
          return tabs.count
        }),
    },
  })

  const server = await new Promise<Server>((resolve, reject) => {
    const created = serve(
      { fetch: app.fetch, hostname: HOSTNAME, port },
      (info: AddressInfo) => {
        bound = info.port
        resolve(created as Server)
      },
    )
    created.once('error', reject)
  }).catch(async (error: unknown) => {
    // A taken board port retries the whole start, which binds frames anew.
    await frameOrigin.close()
    throw error
  })
  server.on('upgrade', hub.handleUpgrade)

  let checkedAtStart: Promise<void> = Promise.resolve()
  // Primed ahead of any hello, which the checks after it never hold.
  const sweep = inTurn(async () => {
    // A reserved frame written while no server ran lands in its box first.
    await landReserved(root, new Date()).catch(() => [])
    const board = await scanBoard(root)
    const written = await writtenSinceLayout(board).catch((): string[] => [])
    scanned.board = board
    const [stored] = await Promise.all([store.load(), tracker.prime(board)])
    const held = await unmoved(board, stored, keys)
    const refs = Object.keys(held)
    findings.prime(board, held)
    rendered.prime(
      board,
      refs.filter((ref) => held[ref]?.rendered),
    )
    for (const ref of refs) {
      const key = held[ref]?.measured
      if (key !== undefined) measured.set(ref, key)
      outside.set(ref, stored[ref]?.outside ?? [])
    }
    const stale = written.filter((ref) => !measured.has(ref))
    // A stale frame's box moves with its measure, so the checks wait on it.
    if (stale.length === 0) rendered.queue(board, [])
    hug.later(
      board,
      refs.filter((ref) => !measured.has(ref) && !stale.includes(ref)),
    )
    checkedAtStart = startChecks.run(refs.filter((ref) => !held[ref]?.checks))
    return { board, stale }
  })
  // Measured outside the turn, so a hello hears the stored sizes meanwhile.
  const measuredAtStart = sweep
    .then(async ({ board, stale }) => {
      if (stale.length === 0) return
      const trails = await hug.now(board, stale).catch(() => false)
      await inTurn(async () => {
        if (closing) return
        let latest = scanned.board ?? board
        if (trails) {
          latest = await feed.push(await feed.scan())
          // Measures nothing it finds newly placed, so those wait for the batch naming their layout.
          scanned.unmeasured = placedRefs(
            scanned.board ?? board,
            latest,
            undefined,
            scanned.unmeasured,
          )
          scanned.board = latest
          shown.board = latest
          const changed = await recheck(latest, stale)
          if (Object.keys(changed).length > 0) {
            hub.broadcast({ type: 'findings', findings: changed })
          }
        }
        rendered.queue(latest, [])
      })
    })
    .catch(() => {})
  // A claims file left by an earlier server arms the expiry from what it holds.
  void claims.push()
  const watcher = await watchBoard(root, tokens ? [tokens] : [])
  watcher.onBatch(assetUsage.drop)
  watcher.onBatch(keys.drop)
  watcher.onBatch((paths) => {
    // A claim or a renewal sends the claims alone, never a rescan or a check.
    const rest = paths.filter((path) => path !== claims.path)
    if (rest.length < paths.length) void claims.push()
    if (rest.length === 0) return
    void inTurn(() =>
      pushBatch(root, tokens ?? null, rest, {
        hub,
        feed,
        recheck,
        rendered,
        delivery,
        tracker,
        claims,
        thumbnails,
        hug,
        settleLater,
        moved: recentlyMoved,
        shown,
        scanned,
      }),
    )
  })

  return {
    hostname: HOSTNAME,
    port: bound,
    framePort: frameOrigin.port,
    tabs,
    watcher,
    authorize: (next) => {
      token = next
    },
    boardUrl,
    close: () => {
      closing ??= (async () => {
        startChecks.close()
        rendered.close()
        hug.close()
        claims.close()
        for (const [timer, release] of settling) {
          clearTimeout(timer)
          release()
        }
        await Promise.all([
          watcher.close(),
          hub.close(),
          browser.close(),
          measureBrowser.close(),
          emptyTrash(root),
          // No phone link outlives the board that opened it.
          preview.stop(),
          frameOrigin.close(),
        ])
        await new Promise<void>((done, fail) => {
          server.close((error) => (error ? fail(error) : done()))
          // A tab's keep-alive connection would hold close open indefinitely.
          server.closeAllConnections()
        })
        // Its last turn is queued only once the measure ends, so the drain waits on it.
        await measuredAtStart
        await checkedAtStart
        // Drains until the tail stops moving, so no turn writes into a removed folder.
        let tail: Promise<unknown>
        do {
          tail = scanning
          await tail
        } while (tail !== scanning)
        await store.close()
      })()
      return closing
    },
  }
}

/** The board the last batch scanned, replaced by each batch's first scan. */
interface ScannedBoard {
  board: ListResult | null
  /**
   * Hugging frames `board` holds placed that no batch measured. A batch
   * waiting its turn can scan a placement whose `layout.json` it does not
   * name, and the batch that names it would read the frame as placed already.
   */
  unmeasured: string[]
}

/** Runs the static rules on `refs` again, answering each one's merged findings. */
type Recheck = (
  board: ListResult,
  refs: readonly string[],
) => Promise<Record<string, Finding[]>>

/**
 * One rescan per batch, pushing the board, then reloads, then findings, then
 * notes, an agent's changes waiting out the grace before the board hears.
 */
async function pushBatch(
  root: string,
  tokens: string | null,
  paths: string[],
  {
    hub,
    feed,
    recheck,
    rendered,
    delivery,
    tracker,
    claims,
    thumbnails,
    hug,
    settleLater,
    moved,
    shown,
    scanned,
  }: {
    hub: LiveHub
    feed: BoardFeed
    recheck: Recheck
    rendered: RenderedFindings
    delivery: Delivery
    tracker: ChangeTracker
    claims: ClaimsPush
    thumbnails: ThumbnailStore
    hug: Hug
    /** Broadcasts the changes `own` has not withdrawn once the grace passes. */
    settleLater: (held: FrameChange[]) => void
    /** The folders renames recently moved, whose unchanged frames keep their page. */
    moved: () => readonly MovedFolder[]
    /** The board the tabs last received, replaced by this batch's unless a rename overtook it. */
    shown: { board: ListResult | null }
    scanned: ScannedBoard
  },
): Promise<void> {
  let found
  let board: ListResult
  let own: string[]
  let placed: string[]
  let relisted: string[] = []
  let rekitted: string[] = []
  try {
    // Lands reserved frames first, so the board first sees them in their box.
    await landReserved(root, new Date()).catch(() => [])
    found = await feed.scan()
    board = found.board
    const { board: previous, unmeasured } = scanned
    own = ownFileRefs(board, paths)
    // Measured here, since a placement changes only `layout.json`.
    placed = previous
      ? placedRefs(previous, board, paths, unmeasured).filter(
          (ref) => !own.includes(ref),
        )
      : []
    const measuring = new Set([...own, ...placed])
    scanned.board = board
    scanned.unmeasured = previous
      ? placedRefs(previous, board, undefined, unmeasured).filter(
          (ref) => !measuring.has(ref),
        )
      : []
    // New linked widths measure after the push, as `hug.now` queues them.
    relisted = previous ? relistedRefs(previous, board) : []
    rekitted = previous ? rekittedRefs(previous, board) : []
    // Measured first, so the board never shows a reloaded frame at its old size.
    if (await hug.now(board, [...own, ...placed]).catch(() => false)) {
      const measured = board
      found = await feed.scan()
      board = found.board
      scanned.board = board
      // Measures frames placed mid-measure once, since the next batch reads them as placed.
      const late = placedRefs(measured, board)
      if (late.length > 0) {
        placed = [...placed, ...late]
        if (await hug.now(board, late).catch(() => false)) {
          found = await feed.scan()
          board = found.board
        }
      }
    }
    board = await feed.push(found)
    if (board !== found.board) {
      // Measures nothing the overtaken scan missed, as the start's measure does.
      scanned.unmeasured = placedRefs(
        found.board,
        board,
        undefined,
        scanned.unmeasured,
      )
      scanned.board = board
    }
  } catch {
    // A board folder mid-removal does not scan, and the next batch catches up.
    return
  }
  const last = shown.board
  // An overtaken batch names old paths, so the rename's own batch still reads the stamps under them.
  if (board === found.board) shown.board = board
  const refs = [
    ...new Set([...reloadRefs(root, paths, board, tokens), ...rekitted]),
  ]
  // Measured after the push, since a token change reaches every frame.
  hug.later(
    board,
    [...new Set([...refs, ...relisted])].filter(
      (ref) => !own.includes(ref) && !placed.includes(ref),
    ),
  )
  if (refs.length > 0) {
    const reloads = unmovedRefs(refs, board, moved(), last)
    if (reloads.length > 0) {
      const hashes = await ownFileHashes(
        board,
        ownReloadRefs(root, paths, board, tokens).filter((ref) =>
          reloads.includes(ref),
        ),
      )
      hub.broadcast({
        type: 'reload',
        refs: reloads,
        ...(Object.keys(hashes).length > 0 ? { hashes } : {}),
      })
    }
    thumbnails.invalidate(refs)
    const stale = Object.fromEntries(refs.map((ref) => [ref, null]))
    for (const theme of THEMES) {
      hub.broadcast({ type: 'thumbnails', theme, stamps: stale })
    }
  }
  const held = await tracker.update(board, paths, await claims.read())
  if (held.length > 0) settleLater(held)
  // A kit set in `layout.json` moves what its frame's checks read.
  const due = [
    ...new Set([...recheckRefs(root, paths, board, tokens), ...rekitted]),
  ]
  const changed = await recheck(board, due)
  if (Object.keys(changed).length > 0) {
    hub.broadcast({ type: 'findings', findings: changed })
  }
  rendered.queue(board, due)
  await pushNotes(root, paths, hub, delivery)
}

function framesOf(board: ListResult): FrameRecord[] {
  return board.projects
    .flatMap((project) => project.pages)
    .flatMap((page) => page.frames)
}

/** Every frame's stored results whose inputs held still, keyed in board order. */
async function unmoved(
  board: ListResult,
  stored: Readonly<Record<string, RememberedFrame>>,
  keys: KeyMaker,
): Promise<Record<string, RememberedFrame>> {
  const frames = await Promise.all(
    framesOf(board).map(async (frame) => {
      const { checks, rendered, measured, outside } = stored[frame.ref] ?? {}
      const now = await keys.of(frame, outside ?? [])
      const held: RememberedFrame = {
        ...(now && checks?.key === now.checks ? { checks } : {}),
        ...(now && rendered?.key === now.rendered ? { rendered } : {}),
        ...(now && measured === now.measured() ? { measured } : {}),
      }
      return [frame.ref, held] as const
    }),
  )
  return Object.fromEntries(frames)
}

/**
 * The content hash of each named frame's file as it stands now, which is
 * what its reload will render. A file that cannot be read is left out, so
 * its frame reloads.
 */
async function ownFileHashes(
  board: ListResult,
  refs: readonly string[],
): Promise<Record<string, string>> {
  const named = new Set(refs)
  const frames = board.projects
    .flatMap((project) => project.pages)
    .flatMap((page) => page.frames)
    .filter((frame) => named.has(frame.ref))
  const read = await Promise.all(
    frames.map(async (frame) => {
      try {
        return [[frame.ref, contentHash(await readFile(frame.path))] as const]
      } catch {
        return []
      }
    }),
  )
  return Object.fromEntries(read.flat())
}

/**
 * Runs `outranked` over each settled agent write, keeping a warning while it
 * still holds against the bytes that raised it, so a later edit elsewhere never
 * clears it before `check` reports it.
 */
function changeFindings(
  root: string,
  changes: readonly FrameChange[],
  tracker: ChangeTracker,
  findings: BoardFindings,
  raised: Map<string, string>,
): Record<string, Finding[]> {
  const sent: Record<string, Finding[]> = {}
  for (const change of changes) {
    const ref = change.frame
    const [project = '', page = '', name = ''] = ref.split('/')
    const target = { root, project, page, name }
    if (change.created) raised.delete(ref)
    const before =
      !change.created && change.before
        ? tracker.version(ref, change.before)
        : null
    let list: Finding[]
    try {
      const after = readFrame(target)
      if (contentHash(after.html) !== change.hash) continue
      const against = (bytes: string | null | undefined) =>
        bytes === null || bytes === undefined
          ? []
          : checkOutranked(frameFrom(target, bytes), after)
      list = against(before)
      if (list.length > 0 && before !== null) {
        raised.set(ref, before)
      } else {
        list = against(raised.get(ref))
        if (list.length === 0) raised.delete(ref)
      }
    } catch {
      raised.delete(ref)
      continue
    }
    Object.assign(sent, findings.setChanged(ref, list))
  }
  return sent
}

async function modifiedAt(path: string): Promise<string | null> {
  try {
    return new Date((await stat(path)).mtimeMs).toISOString()
  } catch {
    return null
  }
}

/**
 * A notes write changes its page's notes, and a frame write can lose an
 * element note its anchor, so both reread the page. A frame write on a page
 * holding no notes sends nothing.
 */
async function pushNotes(
  root: string,
  paths: string[],
  hub: LiveHub,
  delivery: Delivery,
): Promise<void> {
  const pages = new Map<
    string,
    { project: string; page: string; notes: boolean }
  >()
  for (const path of paths) {
    const parts = relative(root, path).split(sep)
    const [project, page, file] = parts
    if (parts.length !== 3 || !project || !page || !file) continue
    const notes = file === NOTES_FILE
    if (!notes && !file.endsWith(FRAME_EXTENSION)) continue
    const key = `${project}/${page}`
    pages.set(key, {
      project,
      page,
      notes: notes || (pages.get(key)?.notes ?? false),
    })
  }
  let touchedNotes = false
  for (const [key, { project, page, notes }] of pages) {
    const list = await pageView(root, {
      project,
      page,
      path: notesPath(root, project, page),
    })
    if (notes || list.length > 0) {
      hub.broadcast({ type: 'notes', page: key, notes: list })
    }
    touchedNotes ||= notes
  }
  if (touchedNotes) await delivery.offer()
}
