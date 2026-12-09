import { sep } from 'node:path'

/**
 * A path with forward slashes, the form every ref, URL, and record keeps. On
 * POSIX a backslash is part of a name, so only a Windows separator is swapped.
 */
export function toPosix(path: string, separator: string = sep): string {
  return separator === '/' ? path : path.split(separator).join('/')
}
