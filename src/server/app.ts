import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type MiddlewareHandler } from 'hono'

import { version } from '@/shared/version'

import type { Tickets } from './access/tickets'
import type { AssetUsage } from './board/asset-usage'
import type { RenderFilmstrip } from './capture/images'
import type { RenderFrame } from './capture/render'
import type { RenderSection } from './capture/section-image'
import type { ThumbnailStore } from './capture/thumbnails'
import type { ClipboardFiles } from './clipboard/files'
import type { LiftRules } from './components/lift'
import type { History } from './history/stack'
import type { MeasureFrame } from './live/hug'
import type { SelectionHolder } from './live/selection'
import type { Delivery } from './notes/delivery'
import type { Dispatch } from './notes/dispatch'
import type { PreviewSlot } from './preview/listener'
import { accessRoutes } from './routes/access'
import { apiRoutes, type BoardActions } from './routes/api'
import { assetsRoutes } from './routes/assets'
import { boardsRoutes } from './routes/boards'
import { type BrowserChecks, checkRoutes } from './routes/checks'
import { claimsRoutes } from './routes/claims'
import { clipboardRoutes } from './routes/clipboard'
import { componentRoutes } from './routes/components'
import { editRoutes, type SettledVersion } from './routes/edit'
import { elementsRoutes } from './routes/elements'
import { findRoutes } from './routes/find'
import type { FrameVersion } from './routes/frames'
import { historyRoutes } from './routes/history'
import { kitRoutes } from './routes/kits'
import { servedFrames } from './routes/look'
import { notesRoutes } from './routes/notes'
import { pngRoutes, sectionPngRoutes } from './routes/png'
import { previewRoutes } from './routes/preview'
import { serversRoutes } from './routes/servers'
import { sourcingRoutes } from './routes/sourcing'
import { structureRoutes } from './routes/structure'
import { thumbnailRoutes } from './routes/thumbnails'
import { tokenRoutes } from './routes/tokens'
import type { CliEntry } from './servers/spawn'

const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost'])

/**
 * True for `127.0.0.1` or `localhost` on the port the server bound, the only
 * hosts the board answers. The frame route reads the developer's files, so a
 * page on another origin reaching this port through DNS rebinding is refused.
 */
export function isBoardHost(host: string, port: number): boolean {
  let url: URL
  try {
    url = new URL(`http://${host}`)
  } catch {
    return false
  }
  return LOOPBACK_NAMES.has(url.hostname) && Number(url.port) === port
}

/** Refuses any request whose `Host` is not this server's loopback address. */
export function boardHostGuard(port: () => number): MiddlewareHandler {
  return async (c, next) => {
    if (!isBoardHost(new URL(c.req.url).host, port())) {
      return c.text('Forbidden host', 403)
    }
    await next()
  }
}

export interface AppOptions {
  /** The built client folder, holding `index.html` and its assets. */
  clientDir: string
  /** The absolute realpath of the board folder this server shows. */
  root: string
  /** The port the server bound, read per request since it is known only once listening. */
  port: () => number
  /** The frame listener's port, which a frame path on this port is sent to. */
  framePort: () => number
  /** What the API's write routes do. */
  actions: BoardActions
  /** The single-use tickets the redeem route trades for the board's cookie. */
  tickets: Tickets
  /** Mounts `GET /api/access/open`, which hands any local browser a writing tab. */
  openRoute?: boolean
  /** Mounts `POST /api/access/edit`, which the Edit button posts and any local program can, and keeps pages from framing the client. */
  editButton?: boolean
  /** Renders a frame for `GET /api/frames/png`. */
  renderFrame: RenderFrame
  /** Renders a frame's filmstrip for `GET /api/frames/png?filmstrip=<n>`. */
  renderFilmstrip: RenderFilmstrip
  /** Renders a section as one image for `GET /api/sections/png`. */
  renderSection: RenderSection
  /** Puts copied frames on the OS clipboard, null or absent where this system has no backend. */
  clipboard?: ClipboardFiles | null
  /** The folder holding the faces every frame imports. */
  facesDir: string
  /** The `--tokens` sheet standing in for the board's `tokens.css`, when given. */
  tokens?: string
  /** The listener registry a note write offers its queue to. */
  delivery?: Delivery
  /** Starts a session for a note, absent where `serve` holds no command. */
  dispatch?: Dispatch
  /** The undo history the board's structure and box writes record into. */
  history: History
  /** What the writing tab last selected, which `GET /api/selection` answers. */
  selection: SelectionHolder
  /** The warm checker `POST /api/checks` reads, absent where nothing runs one. */
  checks?: BrowserChecks
  /** The home view's captures `GET /api/thumbnails` reads, absent where nothing renders them. */
  thumbnails?: ThumbnailStore
  /** Reads a frame's content on the warm browser for a fit through `POST /api/frame/height`. */
  measure?: MeasureFrame
  /** Reads the rules reaching an element on the warm browser for `POST /api/components/create`, absent where nothing runs one. */
  lift?: LiftRules
  /** The frame versions agent writes replaced, which `?at=<hash>` serves. */
  frameVersion?: FrameVersion
  /** The same lookup, read after any watch batch in progress, which the edit route relocates a stale edit from. */
  settledVersion?: SettledVersion
  /** Counts the frames linking each asset, which the assets listing carries when given. */
  assetUsage?: AssetUsage
  /** The phone listener `/api/preview` starts and stops, absent where nothing serves one. */
  preview?: PreviewSlot
  /** Removes this server's records and closes it, which mounts `POST /api/shutdown`. */
  shutdown?: () => void
  /** The environment the machine-wide servers folder resolves from, `process.env` when absent. */
  env?: NodeJS.ProcessEnv
  /** The running CLI, which a board the home rail starts runs `serve` as. Absent, nothing starts. */
  cliEntry?: CliEntry
}

export function createApp({
  clientDir,
  root,
  port,
  framePort,
  actions,
  tickets,
  openRoute,
  editButton,
  renderFrame,
  renderFilmstrip,
  renderSection,
  clipboard = null,
  facesDir,
  tokens,
  delivery,
  dispatch,
  history,
  selection,
  checks,
  thumbnails,
  measure,
  lift,
  frameVersion,
  settledVersion,
  assetUsage,
  preview,
  shutdown,
  env,
  cliEntry,
}: AppOptions): Hono {
  const app = new Hono()
  // The server knows its own sheet, so it never reads the address file for it.
  const given = tokens ?? null

  app.use('*', async (c, next) => {
    await next()
    c.header('x-frameboard-version', version)
  })
  app.use('*', boardHostGuard(port))
  const frames = servedFrames(root, {
    facesDir,
    tokens: given,
    version: frameVersion,
  })

  // `clipboard` is read at load, so Copy as PNG picks its path inside the key press.
  app.get('/api/health', (c) =>
    c.json({
      version,
      root,
      tokens: given,
      clipboard: clipboard?.backend ?? null,
    }),
  )
  app.route(
    '/',
    accessRoutes(actions.access, tickets, { openRoute, editButton }),
  )
  app.route('/', apiRoutes(root, actions, frames.look, history))
  app.route(
    '/',
    structureRoutes(
      root,
      actions.access,
      history,
      measure,
      given,
      frames.look.sheets,
    ),
  )
  app.route('/', historyRoutes(actions.access, history))
  app.route('/', notesRoutes(root, actions.access, delivery, dispatch))
  app.route(
    '/',
    assetsRoutes(root, actions.access, history, { usage: assetUsage }),
  )
  app.route('/', sourcingRoutes(root, actions.access, { history }))
  app.route('/', elementsRoutes(root, actions.access, selection, given))
  app.route('/', findRoutes(root))
  app.route('/', componentRoutes(root, actions.access, history, { lift }))
  app.route('/', claimsRoutes(root, actions.access))
  app.route('/', tokenRoutes(root, actions.access, history, frames.look))
  app.route('/', kitRoutes(root, actions.access, history, { tokens: given }))
  app.route(
    '/',
    editRoutes(
      root,
      actions.access,
      history,
      settledVersion,
      frames.look.sheets,
    ),
  )
  app.route('/', pngRoutes(root, renderFrame, renderFilmstrip))
  app.route('/', sectionPngRoutes(root, renderSection))
  app.route(
    '/',
    clipboardRoutes(
      root,
      actions.access,
      renderFrame,
      renderSection,
      clipboard,
    ),
  )
  if (checks) app.route('/', checkRoutes(actions.access, checks))
  if (thumbnails) app.route('/', thumbnailRoutes(root, thumbnails))
  if (preview) app.route('/', previewRoutes(root, actions.access, preview))
  app.route('/', serversRoutes(root, actions.access, { shutdown, env }))
  app.route('/', boardsRoutes(root, actions.access, { env, cliEntry }))
  // A frame page here would write as the board, so frames redirect away.
  app.route('/', frames.lookRoutes)
  app.on(['GET', 'HEAD'], '/frames/*', (c) => {
    const url = new URL(c.req.url)
    url.port = String(framePort())
    return c.redirect(url.href, 307)
  })
  app.all('/frames/*', (c) => c.notFound())
  if (editButton) {
    // Framed, a lure over it could take the press that hands out the key.
    app.use('*', async (c, next) => {
      await next()
      const type = c.res.headers.get('Content-Type') ?? ''
      if (type.startsWith('text/html')) {
        c.header('Content-Security-Policy', "frame-ancestors 'none'")
      }
    })
  }
  app.use('*', serveStatic({ root: clientDir }))
  // A board route reloaded in the browser gets the client, which routes it.
  app.get(
    '/p/*',
    serveStatic({ root: clientDir, rewriteRequestPath: () => '/index.html' }),
  )

  return app
}
