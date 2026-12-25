import { boundsOf, type Box } from './arrange'
import { drawnExtent, type LinkedWidth, type ShownDevice } from './frame-widths'
import type { SectionTone } from './records/board'
import type { Theme } from './theme'

/** The word each tone's ribbon opens with. */
export const TONE_WORD: Record<SectionTone, string> = {
  picked: 'Picked',
  current: 'Current',
  muted: 'Muted',
}

/**
 * The stylesheet's tokens a section draws in, by theme, repeated here since
 * the server draws a section's image with no stylesheet to read.
 */
export const SECTION_COLORS: Record<
  Theme,
  {
    background: string
    foreground: string
    mutedForeground: string
    primaryFill: string
    primaryForeground: string
  }
> = {
  light: {
    background: '#ececec',
    foreground: '#1a1a1a',
    mutedForeground: '#6e6e6e',
    primaryFill: '#1f6fe5',
    primaryForeground: '#ffffff',
  },
  dark: {
    background: '#1f1f1f',
    foreground: '#e6e6e6',
    mutedForeground: '#a0a0a0',
    primaryFill: '#2068dc',
    primaryForeground: '#ffffff',
  },
}

/** How much of the foreground color, in percent, tints a section's plate and each gray ribbon. */
export const SECTION_TINT = { plate: 5, current: 12, muted: 6 } as const

/** How far, in board pixels, a wrapped section reaches past its frames, more on top for its name and theirs. */
export const WRAP_PAD = 40
// The section's name and its frames' labels each hold their screen size, so
// the room between them shrinks with the zoom. 200 keeps them apart down to
// about 25%, where 80 overlapped them at the board's default fit.
const WRAP_PAD_TOP = 200

/** A frame as a wrap reads it, its extra widths and device reaching past its box. */
export interface WrappedFrame extends ShownDevice {
  box: Box
  widths?: readonly LinkedWidth[]
}

/** The box wrapping `frames`, padded past what each draws, device bodies included, or null for none. */
export function wrapBox(frames: readonly WrappedFrame[]): Box | null {
  const bounds = boundsOf(
    frames.map((frame) => drawnExtent(frame.box, frame.widths ?? [], frame)),
  )
  if (!bounds) return null
  return {
    x: Math.round(bounds.x - WRAP_PAD),
    y: Math.round(bounds.y - WRAP_PAD_TOP),
    width: Math.round(bounds.width + WRAP_PAD * 2),
    height: Math.round(bounds.height + WRAP_PAD + WRAP_PAD_TOP),
  }
}

/**
 * Each frame's section, read off geometry and never stored, so no frame writer
 * keeps a member list in step.
 */
export function membersOf(
  sections: readonly { name: string; box: Box; order: number }[],
  frames: readonly { name: string; box: Box }[],
): Map<string, string> {
  const topFirst = [...sections].sort(
    (a, b) => b.order - a.order || (a.name < b.name ? 1 : -1),
  )
  const members = new Map<string, string>()
  for (const frame of frames) {
    const cx = frame.box.x + frame.box.width / 2
    const cy = frame.box.y + frame.box.height / 2
    const holder = topFirst.find(
      ({ box }) =>
        cx >= box.x &&
        cx < box.x + box.width &&
        cy >= box.y &&
        cy < box.y + box.height,
    )
    if (holder) members.set(frame.name, holder.name)
  }
  return members
}
