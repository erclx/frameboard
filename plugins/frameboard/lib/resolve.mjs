import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

// Imported by the plugin's hooks and monitor, so they share one lookup and
// never disagree on where the install lives. Node built-ins alone, since the
// plugin ships no dependencies.

/**
 * The installed frameboard's dist folder and where it came from: the project's
 * own dependency first, then the build of a project that is the frameboard
 * checkout itself, then a global install on PATH. Undefined when there is none.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ dist: string, from: 'dependency' | 'checkout' | 'global' } | undefined}
 */
export function findInstall(env = process.env) {
  const project = env.CLAUDE_PROJECT_DIR
  if (project) {
    const dependency = join(project, 'node_modules', 'frameboard', 'dist')
    if (hasCli(dependency)) return { dist: dependency, from: 'dependency' }
    const checkout = join(project, 'dist')
    if (hasCli(checkout) && isFrameboardCheckout(project)) {
      return { dist: checkout, from: 'checkout' }
    }
  }
  const global = globalDist(env.PATH ?? '')
  return global === undefined ? undefined : { dist: global, from: 'global' }
}

/**
 * A global install puts `frameboard` on PATH as a link to dist/cli.js, or on
 * Windows as npm's shims beside the package's own node_modules folder.
 */
function globalDist(path) {
  for (const dir of path.split(delimiter).filter(Boolean)) {
    for (const name of ['frameboard', 'frameboard.cmd']) {
      const bin = join(dir, name)
      if (!existsSync(bin)) continue
      const linked = dirname(realpathSync(bin))
      if (hasCli(linked)) return linked
      const shimmed = join(dir, 'node_modules', 'frameboard', 'dist')
      if (hasCli(shimmed)) return shimmed
    }
  }
  return undefined
}

function hasCli(dist) {
  return existsSync(join(dist, 'cli.js'))
}

function isFrameboardCheckout(project) {
  try {
    const manifest = JSON.parse(
      readFileSync(join(project, 'package.json'), 'utf8'),
    )
    return manifest?.name === 'frameboard'
  } catch {
    return false
  }
}
