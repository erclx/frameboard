import './styles.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { bindKeys } from './actions/registry'
import { App } from './app'
import { subscribe } from './board/bridge/channel'
import {
  cancelPendingShow,
  receiveShow,
  startBusyWatch,
} from './board/changes/show'
import { armGuideLanding } from './board/guide/state'
import { isPresenterPath } from './board/present/sync'
import { holdBrowserZoom } from './board/wheel'
import { markPointerFocus } from './focus/pointer-mark'
import { registerHistoryActions } from './history/actions'
import { noteArrival, watchAccess } from './home/rail/expect'
import { connectLive } from './live/socket'
import { liveStore } from './live/store'
import { registerPaletteActions } from './palette/actions'
import { landCarry } from './servers/carry'
import { connectDesktop } from './servers/desktop'
import { registerBoardListActions } from './servers/servers'
import { registerThemeActions } from './theme/actions'
import { connectTheme, themeStore, windowThemeHost } from './theme/store'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

armGuideLanding(window.location.pathname, window.location.search)
noteArrival(window.location.search)
// The rail paints the list a switch carried from its first frame, and a reload carries nothing.
const uncarried = landCarry(window.location.href)
if (uncarried !== null) history.replaceState(history.state, '', uncarried)
// The switch's flag has done its work once read, so a reload lands as any tab does.
const landed = new URL(window.location.href)
if (landed.searchParams.has('landing')) {
  landed.searchParams.delete('landing')
  history.replaceState(history.state, '', landed)
}
startBusyWatch()
// Ahead of the first render, since the loading view already takes a pinch.
holdBrowserZoom(window, () => window.location.pathname)
// A frame on its own port hides its window, so its bridge pushes its keys.
markPointerFocus(window, (iframe, onKey) => {
  const heard = subscribe(iframe, 'focus-keys', {}, onKey)
  return heard.close
})
// The presenter window shows no board, so an agent's show would navigate it away from the slides.
connectLive(
  liveStore,
  isPresenterPath(window.location.pathname)
    ? {}
    : { onShow: receiveShow, onDisconnect: cancelPendingShow },
)
connectTheme(themeStore, windowThemeHost(window))
watchAccess(liveStore)
// First, so Open and Stop running board lead the palette's actions.
registerBoardListActions()
// Both the home and the board draw the toggle and undo, so the actions live as long as the app.
registerThemeActions()
registerHistoryActions()
registerPaletteActions()
// Before the page finishes loading, which is when the desktop app first speaks to it.
connectDesktop(window)
bindKeys(window)
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
