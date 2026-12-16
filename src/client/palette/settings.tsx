import { type ReactNode, useId, useRef } from 'react'
import { useStore } from 'zustand'

import {
  setCharacterKeys,
  useCharacterKeysOn,
} from '@/client/actions/character-keys'
import { IS_MAC } from '@/client/actions/keys'
import { Button } from '@/client/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/client/components/ui/dialog'
import { isPublishedCopy } from '@/client/live/published'
import { askDesktop, useDesktop } from '@/client/servers/desktop'
import { chooseTheme, type ThemeChoice, themeStore } from '@/client/theme/store'
import type {
  CaptureBrowserState,
  DesktopRequest,
  DesktopState,
  UpdateState,
} from '@/shared/desktop-pick'
import { version } from '@/shared/version'

import { openOverlay, useOverlay } from './overlay'
import { Switch } from './switch'

export interface SettingsProps {
  /** Asks the desktop app for something, `askDesktop` in the app. */
  ask?: (request: DesktopRequest) => void
  /** Opens an outside page, which the desktop app hands to the browser. */
  go?: (url: string) => void
  now?: () => Date
}

/**
 * The settings sheet, holding the choices this viewer has: the updates of the
 * desktop app it runs in, the theme, and the keyboard.
 */
export function SettingsSheet({
  ask = askDesktop,
  go = (url) => window.location.assign(url),
  now = () => new Date(),
}: SettingsProps) {
  const open = useOverlay() === 'settings'
  const popup = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => openOverlay(next ? 'settings' : null)}
    >
      <DialogContent
        ref={popup}
        initialFocus={popup}
        showCloseButton={false}
        className="gap-0 p-0 sm:max-w-[600px]"
      >
        <div className="flex h-12 items-center justify-between border-b border-border px-4.5">
          <DialogTitle className="text-[14px] leading-none font-semibold">
            Settings
          </DialogTitle>
          <span className="text-muted-foreground">Esc</span>
        </div>
        {/* The dialog's own cap less the 48px header, so the body scrolls rather than the whole sheet. */}
        <div className="max-h-[calc(100dvh-80px)] overflow-y-auto px-4.5 pt-1.5 pb-4">
          <GeneralSection ask={ask} go={go} now={now} />
          <Heading>Appearance</Heading>
          <ThemeRow />
          <Heading>Keyboard</Heading>
          <KeyboardRows />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Left out of a published copy, whose reader has nothing here to update. */
function GeneralSection({ ask, go, now }: Required<SettingsProps>) {
  const desktop = useDesktop()
  if (desktop)
    return (
      <>
        <Heading>General</Heading>
        <VersionRow desktop={desktop} ask={ask} go={go} now={now} />
        <AutomaticRow update={desktop.update} ask={ask} />
        <CaptureBrowserRow state={desktop.captureBrowser} ask={ask} />
      </>
    )
  if (isPublishedCopy()) return null
  return (
    <>
      <Heading>General</Heading>
      <Row title={`Version ${version}`}>
        Update from the terminal with npx frameboard@latest serve.
      </Row>
    </>
  )
}

function VersionRow({
  desktop: { version: running, update },
  ask,
  go,
  now,
}: { desktop: DesktopState } & Required<SettingsProps>) {
  const { known, checking, failed, mode } = update
  const check = { label: 'Check for updates', run: () => ask('update/check') }
  const action =
    known?.status === 'ready'
      ? { label: 'Restart to update', run: () => ask('update/restart') }
      : known?.status === 'available'
        ? { label: 'Open download page', run: () => go(known.url) }
        : failed
          ? { ...check, label: 'Try again' }
          : check
  return (
    <Row
      title={`Version ${running}`}
      live
      control={
        mode === 'off' ? null : (
          <RowButton
            label={action.label}
            busy={checking || known?.status === 'downloading'}
            onPress={action.run}
          />
        )
      }
    >
      {versionLine(update, now())}
    </Row>
  )
}

/** Where this copy stands, in one line. */
function versionLine(update: UpdateState, now: Date): string {
  const { known, checking, failed, checkedAt, mode } = update
  if (mode === 'off') return 'Updates are turned off.'
  if (checking) return 'Checking for updates…'
  if (known?.status === 'ready')
    return `Version ${known.version} is ready to install.`
  if (known?.status === 'downloading')
    return `Downloading version ${known.version}…`
  if (known?.status === 'available') return `Version ${known.version} is out.`
  if (failed)
    return 'Could not reach GitHub. Check your connection and try again.'
  if (!known || checkedAt === null) return 'Not checked yet.'
  return `Up to date. Checked ${when(new Date(checkedAt), now)}.`
}

function when(at: Date, now: Date): string {
  const time = at.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  })
  if (at.toDateString() === now.toDateString()) return `today at ${time}`
  const day = at.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
  return `on ${day} at ${time}`
}

function AutomaticRow({
  update: { mode, automatic },
  ask,
}: {
  update: UpdateState
  ask: (request: DesktopRequest) => void
}) {
  const linked = mode === 'link'
  return (
    <SwitchRow
      title={linked ? 'Tell me about updates' : 'Automatic updates'}
      on={mode !== 'off' && automatic}
      disabled={mode === 'off'}
      onTurn={() => ask(automatic ? 'updates/off' : 'updates/on')}
    >
      {mode === 'off'
        ? 'Turned off by FRAMEBOARD_UPDATES, which the app started with.'
        : linked
          ? 'Checks once a day. You install the download yourself.'
          : 'Downloads a new version and installs it when you quit.'}
    </SwitchRow>
  )
}

const CAPTURE_BROWSER: Record<CaptureBrowserState, string> = {
  installed: 'Installed.',
  missing: 'Not installed.',
  installing: 'Installing…',
}

function CaptureBrowserRow({
  state,
  ask,
}: {
  state: CaptureBrowserState
  ask: (request: DesktopRequest) => void
}) {
  return (
    <Row
      title="Capture browser"
      live
      control={
        <RowButton
          label={state === 'installed' ? 'Reinstall' : 'Install'}
          about="capture browser"
          busy={state === 'installing'}
          onPress={() => ask('capture-browser/install')}
        />
      }
    >
      Draws the project pictures on home. {CAPTURE_BROWSER[state]}
    </Row>
  )
}

const THEMES: readonly { choice: ThemeChoice; label: string }[] = [
  { choice: 'system', label: 'System' },
  { choice: 'light', label: 'Light' },
  { choice: 'dark', label: 'Dark' },
]

function ThemeRow() {
  const id = useId()
  const chosen = useStore(themeStore, ({ choice }) => choice)
  return (
    <Row
      title="Theme"
      titleId={id}
      control={
        // Native radios, whose arrow keys and one tab stop come with them.
        <div
          role="radiogroup"
          aria-labelledby={id}
          className="flex shrink-0 rounded-lg bg-muted p-0.5"
        >
          {THEMES.map(({ choice, label }) => (
            <label
              key={choice}
              className="relative grid h-6 cursor-default place-items-center rounded-md px-3 text-muted-foreground select-none hover:text-foreground has-checked:bg-card has-checked:font-medium has-checked:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                type="radio"
                name={id}
                className="absolute inset-0 appearance-none outline-none"
                checked={chosen === choice}
                onChange={() => chooseTheme(choice)}
              />
              {label}
            </label>
          ))}
        </div>
      }
    >
      The board and every frame follow it.
    </Row>
  )
}

function KeyboardRows() {
  const on = useCharacterKeysOn()
  return (
    <>
      <SwitchRow
        title="Single-key shortcuts"
        on={on}
        onTurn={() => setCharacterKeys(!on)}
      >
        Press V, T, R, and the rest without {IS_MAC ? '⌘' : 'Ctrl'}.
      </SwitchRow>
      <Row
        title="Keyboard shortcuts"
        control={
          <RowButton
            label="Open list"
            onPress={() => openOverlay('shortcuts')}
          />
        }
      >
        Every key the board takes.
      </Row>
    </>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-3.5 mb-0.5 text-label font-medium text-muted-foreground">
      {children}
    </h3>
  )
}

interface RowProps {
  title: string
  titleId?: string
  aboutId?: string
  /** The line under the title, saying what the row does or where it stands. */
  children: ReactNode
  control?: ReactNode
  /** Reads the line out as it changes, for one the app answers in. */
  live?: boolean
}

function Row({ title, titleId, aboutId, children, control, live }: RowProps) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-6 border-b border-border py-2.5 last:border-b-0">
      <div className="grid min-w-0 gap-0.5">
        <p id={titleId} className="font-medium">
          {title}
        </p>
        <p
          id={aboutId}
          role={live ? 'status' : undefined}
          className="text-muted-foreground"
        >
          {children}
        </p>
      </div>
      {control}
    </div>
  )
}

function SwitchRow({
  title,
  children,
  ...held
}: {
  title: string
  children: ReactNode
  on: boolean
  disabled?: boolean
  onTurn: () => void
}) {
  const id = useId()
  return (
    <Row
      title={title}
      titleId={`${id}-title`}
      aboutId={`${id}-about`}
      control={
        <Switch
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-about`}
          {...held}
        />
      }
    >
      {children}
    </Row>
  )
}

/** A row's button, which keeps focus and its place while the app works, so an answer never drops either. */
function RowButton({
  label,
  about,
  busy = false,
  onPress,
}: {
  label: string
  /** What the label acts on, where the label alone does not say. */
  about?: string
  busy?: boolean
  onPress: () => void
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={about ? `${label} ${about}` : undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onPress}
      className="bg-transparent text-xs aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
    >
      {label}
    </Button>
  )
}
