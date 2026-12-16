import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** The automatic updates choice, on unless the file plainly turns it off. */
export async function readAutomaticUpdates(path: string): Promise<boolean> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    return !(
      typeof parsed === 'object' &&
      parsed !== null &&
      'automaticUpdates' in parsed &&
      parsed.automaticUpdates === false
    )
  } catch {
    return true
  }
}

export async function writeAutomaticUpdates(
  path: string,
  automaticUpdates: boolean,
): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, `${JSON.stringify({ automaticUpdates })}\n`)
  } catch {
    // An unwritable profile keeps the choice until the app quits.
  }
}
