import type { PublishWarning } from '@/shared/records/publish'

/** The largest file Cloudflare Pages serves, 25 MiB, past which `publish` warns. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024

/** The most files a free Cloudflare Pages site holds, past which `publish` warns. */
export const MAX_FILES = 20_000

/** A file `publish` wrote, relative to its output folder. */
export interface WrittenFile {
  path: string
  bytes: number
}

/**
 * A warning for each file past the size line, then one for the folder past
 * the count line, never a refusal, since another host takes larger sites.
 */
export function limitWarnings(files: readonly WrittenFile[]): PublishWarning[] {
  const warnings: PublishWarning[] = files
    .filter(({ bytes }) => bytes > MAX_FILE_BYTES)
    .map(({ path, bytes }) => ({
      code: 'file-too-large',
      path,
      message: `${path} is ${mebibytes(bytes)} MiB, past the 25 MiB a Cloudflare Pages file holds.`,
    }))
  if (files.length > MAX_FILES) {
    warnings.push({
      code: 'too-many-files',
      path: '.',
      message: `The folder holds ${files.length.toLocaleString('en-US')} files, past the 20,000 a free Cloudflare Pages site holds.`,
    })
  }
  return warnings
}

function mebibytes(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1)
}
