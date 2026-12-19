import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listFrames, listPageFolders } from '@/server/board/scan'
import type { CheckResult, Finding } from '@/shared/records/check'

import { BINDING_RULES } from './bindings'
import { BOARD_ROUTE_RULES } from './board-routes'
import { CONTRAST_RULES } from './browser/contrast'
import { DECLARATION_RULES } from './browser/declarations'
import { FONT_SIZE_RULES } from './browser/font-size'
import { LAYOUT_RULES } from './browser/layout'
import { NOT_CHECKED_RULES } from './browser/not-checked'
import { SCROLL_EFFECT_RULES } from './browser/scroll-effect'
import { CUSTOM_PROPERTY_RULES } from './custom-properties'
import { FONT_RULES } from './fonts'
import { checkFrameIn, type ProjectContext, readProjectContext } from './frame'
import { LINK_RULES } from './links'
import { MIDDLE_DOT_RULES } from './middle-dot'
import { OUTRANKED_RULES } from './outranked'
import { type RuleDoc, withoutOff } from './rule'
import { checkDotFolders, STRUCTURE_RULES } from './structure'
import { THEME_RULES } from './theme'
import {
  checkTransitionSheet,
  TRANSITION_FILE_RULES,
  transitionFiles,
} from './transition-file'
import { UPPERCASE_RULES } from './uppercase'

/** Every rule `check` runs, in the order `docs` lists them. */
export const RULES: RuleDoc[] = [
  ...STRUCTURE_RULES,
  ...LINK_RULES,
  ...BOARD_ROUTE_RULES,
  ...BINDING_RULES,
  ...FONT_RULES,
  ...THEME_RULES,
  ...CUSTOM_PROPERTY_RULES,
  ...UPPERCASE_RULES,
  ...MIDDLE_DOT_RULES,
  ...OUTRANKED_RULES,
  ...TRANSITION_FILE_RULES,
  ...LAYOUT_RULES,
  ...FONT_SIZE_RULES,
  ...CONTRAST_RULES,
  ...DECLARATION_RULES,
  ...SCROLL_EFFECT_RULES,
  ...NOT_CHECKED_RULES,
]

/** Checks every frame on one page. */
export async function checkPage(
  root: string,
  project: string,
  page: string,
): Promise<CheckResult> {
  return checkPages(root, project, [page], readProjectContext(root, project))
}

/** Checks every frame in a project, its folder names, and its transition files. */
export async function checkProject(
  root: string,
  project: string,
): Promise<CheckResult> {
  const projectDir = join(root, project)
  const [pages, entries, transitions] = await Promise.all([
    listPageFolders(projectDir),
    readdir(projectDir, { withFileTypes: true }),
    checkTransitions(project, projectDir),
  ])
  const context = readProjectContext(root, project)
  const result = await checkPages(root, project, pages, context)
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  return {
    checked: result.checked,
    findings: [
      ...withoutOff(
        [...checkDotFolders(root, projectDir, folders), ...transitions],
        context.config.off,
      ),
      ...result.findings,
    ],
  }
}

async function checkTransitions(
  project: string,
  projectDir: string,
): Promise<Finding[]> {
  const files = await transitionFiles(projectDir)
  const findings = await Promise.all(
    files.map(async ({ name, path }) =>
      checkTransitionSheet({ project, name }, await readFile(path, 'utf8')),
    ),
  )
  return findings.flat()
}

async function checkPages(
  root: string,
  project: string,
  pages: string[],
  context: ProjectContext,
): Promise<CheckResult> {
  const findings: Finding[] = []
  let checked = 0
  for (const page of pages) {
    for (const name of await listFrames(join(root, project, page))) {
      findings.push(...checkFrameIn({ root, project, page, name }, context))
      checked += 1
    }
  }
  return { checked, findings }
}
