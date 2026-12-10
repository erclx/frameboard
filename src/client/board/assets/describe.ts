import { heldFramePath } from '@/client/live/frame-url'
import type { AssetFile } from '@/shared/records/assets'

const KIND_LABELS: Record<AssetFile['kind'], string> = {
  image: 'image',
  gif: 'GIF',
  svg: 'SVG',
  video: 'video',
  audio: 'audio',
  model: 'model',
  font: 'font',
  stylesheet: 'stylesheet',
  script: 'script',
  other: 'file',
}

/** Decimal sizes as the tile draws them: `240 KB`, `1.2 MB`. */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`
  const kilobytes = Math.round(bytes / 1000)
  if (kilobytes < 1000) return `${kilobytes} KB`
  const megabytes = bytes / 1_000_000
  if (megabytes < 1000) return `${trimmed(megabytes)} MB`
  return `${trimmed(megabytes / 1000)} GB`
}

/**
 * A media length or position as a player shows it, `m:ss` under an hour and
 * `h:mm:ss` past it, rounded down to the second. Anything not a finite
 * length, such as a live stream's, reads `0:00`.
 */
export function formatLength(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${minutes}:${rest}`
}

function trimmed(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '')
}

/** The tile's second line, as its type then its size. */
export function describeAsset({ kind, size }: AssetFile): string[] {
  return [KIND_LABELS[kind], formatSize(size)]
}

/** The kind as a tile names it, such as `SVG` or `font`. */
export function kindLabel(kind: AssetFile['kind']): string {
  return KIND_LABELS[kind]
}

/** How many frames link a file, `Unused` for none, and null where the listing carries no count. */
export function describeUsage({ frames }: AssetFile): string | null {
  if (frames === undefined) return null
  if (frames === 0) return 'Unused'
  return `${frames} ${frames === 1 ? 'frame' : 'frames'}`
}

/**
 * The path a frame links a file by. A frame sits at
 * `<project>/<page>/<frame>.html`, so one `..` reaches the project's `assets/`.
 * Each segment is encoded, which the links rule decodes.
 */
export function linkPath(path: string): string {
  return `../assets/${path.split('/').map(encodeURIComponent).join('/')}`
}

/** Where the frame port serves a project's asset from, for a thumbnail. */
export function assetUrl(project: string, path: string): string {
  const segments = path.split('/').map(encodeURIComponent).join('/')
  return heldFramePath(
    `/frames/${encodeURIComponent(project)}/assets/${segments}`,
  )
}

/**
 * A tile's accessible name, holding its visible name and caption in the order
 * they draw, per WCAG 2.5.3, with the size after them.
 */
export function tileLabel(file: AssetFile): string {
  const usage = describeUsage(file)
  const caption =
    usage === null
      ? describeAsset(file)
      : [kindLabel(file.kind), usage, formatSize(file.size)]
  return `Copy path of ${file.path}, ${caption.join(', ')}`
}

/** A file name split at its last dot, the dot kept with the extension, and a dot-less name taken whole as the stem. */
export function stemOf(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.')
  return dot <= 0
    ? { stem: name, extension: '' }
    : { stem: name.slice(0, dot), extension: name.slice(dot) }
}

/** A frame ref as the board names it, page then frame. */
export function frameLabel(ref: string): string {
  const [, page = '', ...name] = ref.split('/')
  return `${page} / ${name.join('/')}`
}
