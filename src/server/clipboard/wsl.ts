import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type {
  ClipboardBackend,
  ClipboardFile,
  ClipboardFiles,
  RunCommand,
} from './files'

/** The folder under Windows' temp folder each copy writes into. */
const CLIP_FOLDER = 'frameboard-clip'

/** Characters a Windows file name cannot hold. */
const WINDOWS_RESERVED = /[<>:"/\\|?*]/g

/** One copy's folder, as Windows names it and as this process writes it. */
interface CopyFolder {
  windowsDir: string
  localDir: string
}

/** Names a fresh copy folder under Windows' temp folder. */
type Locate = (run: RunCommand, temp: string) => Promise<CopyFolder>

/** The Windows clipboard from WSL, which reaches Windows' temp folder through `wslpath`. */
export function wslClipboard(run: RunCommand): ClipboardFiles {
  return queuedClipboard(run, 'wsl', async (run, temp) => {
    const windowsDir = `${temp.replace(/\\$/, '')}\\${CLIP_FOLDER}\\${randomUUID()}`
    return { windowsDir, localDir: (await run('wslpath', [windowsDir])).trim() }
  })
}

/** The Windows clipboard on Windows itself, where the temp folder needs no translation. */
export function windowsClipboard(run: RunCommand): ClipboardFiles {
  return queuedClipboard(run, 'windows', async (_run, temp) => {
    const dir = join(temp, CLIP_FOLDER, randomUUID())
    return { windowsDir: dir, localDir: dir }
  })
}

/**
 * Images in Windows' temp folder, which each copy clears, so copies run one at
 * a time to keep a pending copy's files.
 */
function queuedClipboard(
  run: RunCommand,
  backend: ClipboardBackend,
  locate: Locate,
): ClipboardFiles {
  // Settles when the last copy does, either way, so it never rejects.
  let previous: Promise<void> = Promise.resolve()
  return {
    backend,
    write: (files) => {
      const copy = previous.then(() => writeCopy(run, locate, files))
      previous = copy.catch(() => undefined)
      return copy
    },
  }
}

/** Writes one copy's images into a fresh folder and sets them on the clipboard. */
async function writeCopy(
  run: RunCommand,
  locate: Locate,
  files: ClipboardFile[],
): Promise<void> {
  const temp = (
    await run('powershell.exe', [
      '-NoProfile',
      '-Command',
      '[IO.Path]::GetTempPath()',
    ])
  ).trim()
  const { windowsDir, localDir } = await locate(run, temp)
  await rm(join(localDir, '..'), { recursive: true, force: true })
  await mkdir(localDir, { recursive: true })

  const names = fileNames(files)
  await Promise.all(
    files.map((file, index) =>
      writeFile(join(localDir, names[index] ?? ''), file.bytes),
    ),
  )
  await run('powershell.exe', [
    '-NoProfile',
    '-STA',
    '-Command',
    `Set-Clipboard -Path ${pathList(windowsDir, names)}`,
  ])
}

/** Each file's name made safe for Windows and unique in the folder, as `hero.png`, `hero-2.png`. */
export function fileNames(files: readonly ClipboardFile[]): string[] {
  const taken = new Set<string>()
  return files.map(({ name }) => {
    const base = name.replace(WINDOWS_RESERVED, '-').trim() || 'frame'
    let candidate = `${base}.png`
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
      candidate = `${base}-${n}.png`
    }
    taken.add(candidate.toLowerCase())
    return candidate
  })
}

/** The PowerShell argument naming every file, each single-quoted with its quotes doubled. */
export function pathList(windowsDir: string, names: readonly string[]): string {
  return names
    .map((name) => `'${`${windowsDir}\\${name}`.replaceAll("'", "''")}'`)
    .join(',')
}
