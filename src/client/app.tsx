import { LucideProvider } from 'lucide-react'
import { useEffect } from 'react'
import { Link, Route, Switch, useSearch } from 'wouter'

import { watchExpiredLink } from './access/expired-link'
import { ViewOnlyNotice } from './access/notice'
import { SHOW_OFFER } from './board/changes/show'
import { ShowOfferBody } from './board/changes/show-toast'
import { CHANGE_TOAST, ChangeToastBody } from './board/changes/toast'
import { BoardLoading } from './board/loading'
import { PresenterScreen } from './board/present/presenter/screen'
import { usePresent } from './board/present/store'
import { presentationIdOf } from './board/present/sync'
import { BoardScreen } from './board/screen'
import { buttonVariants } from './components/ui/button'
import { Toaster } from './components/ui/toast'
import { TooltipProvider } from './components/ui/tooltip'
import { Home } from './home/home'
import { HomeLoading } from './home/loading'
import { useLive } from './live/store'
import { CommandPalette } from './palette/commands'
import { SettingsSheet } from './palette/settings'
import { ShortcutsSheet } from './palette/shortcuts'
import { ICON_STROKE, SHELL_BOX } from './shell/frame'
import { useTabTitle } from './title/use-tab-title'

/** The toasts that draw their own body in the one stack. */
const TOAST_BODIES = {
  [CHANGE_TOAST]: ChangeToastBody,
  [SHOW_OFFER]: ShowOfferBody,
}

/** The board's routes over the live store, which `main.tsx` connects to the server. */
export function App() {
  const presenting = usePresent((state) => state.page !== null)
  return (
    <LucideProvider strokeWidth={ICON_STROKE}>
      <TooltipProvider delay={500}>
        <Toaster bodies={TOAST_BODIES} held={presenting}>
          <Shell />
          <CommandPalette />
          <ShortcutsSheet />
          <SettingsSheet />
        </Toaster>
      </TooltipProvider>
    </LucideProvider>
  )
}

function Shell() {
  const loaded = useLive((state) => state.board !== null)
  const connected = useLive((state) => state.connected)
  useEffect(() => watchExpiredLink(), [])

  return (
    <div className={SHELL_BOX}>
      <TabTitle />
      {loaded ? (
        <Switch>
          <Route path="/">
            <HomeRoute />
          </Route>
          <Route path="/p/:project/:page/presenter">
            <PresenterRoute />
          </Route>
          <Route path="/p/:project/:page">
            {({ project, page }) => (
              <BoardScreen project={project} page={page} />
            )}
          </Route>
          <Route path="/p/:project">
            {({ project }) => <BoardScreen project={project} />}
          </Route>
          <Route>
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6">
              <p className="text-body text-muted-foreground">
                Nothing on the board at this address.
              </p>
              <Link href="/" className={buttonVariants({ variant: 'outline' })}>
                Go home
              </Link>
            </div>
          </Route>
        </Switch>
      ) : (
        <Switch>
          <Route path="/">
            <HomeLoading />
          </Route>
          <Route path="/p/:project/:page/presenter">
            <PresenterRoute />
          </Route>
          <Route path="/p/:project/:page">
            {({ project }) => <BoardLoading project={project} />}
          </Route>
          <Route path="/p/:project">
            {({ project }) => <BoardLoading project={project} />}
          </Route>
          <Route>
            <p
              role="status"
              className="flex h-full items-center justify-center text-body text-muted-foreground"
            >
              Connecting to the board
            </p>
          </Route>
        </Switch>
      )}
      {loaded && !connected ? (
        <p
          role="status"
          className="absolute top-3 left-1/2 -translate-x-1/2 rounded-xl border border-border bg-card px-3 py-1 text-body text-muted-foreground"
        >
          Reconnecting to frameboard serve
        </p>
      ) : null}
      {loaded ? <ViewOnlyNotice /> : null}
    </div>
  )
}

/** Draws nothing, so a count in the title renders no screen. */
function TabTitle() {
  useTabTitle()
  return null
}

function HomeRoute() {
  const projects = useLive((state) => state.board?.projects)
  const folders = useLive((state) => state.board?.folders)
  return projects ? <Home projects={projects} folders={folders} /> : null
}

/** The presenter window, following the presentation its query names. */
function PresenterRoute() {
  const search = useSearch()
  return <PresenterScreen id={presentationIdOf(search)} />
}
