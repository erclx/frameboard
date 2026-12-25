import { join } from 'node:path'

import { FrameboardError } from '@/shared/errors'
import { nextFreeName } from '@/shared/names'
import type { SectionEntry, SectionTone } from '@/shared/records/board'
import type {
  FrameRecord,
  PageRecord,
  SectionRecord,
} from '@/shared/records/list'

import { layoutAt, withLayouts } from './frames'
import type { JournalOptions } from './journal'
import {
  assertValidName,
  matchName,
  type RefOptions,
  type ResolvedRef,
  resolvePageRef,
} from './refs'
import { type Box, readPageOrder, scanPage } from './scan'

/** The name a section takes when the developer gives none, `-2` and on once taken. */
const DEFAULT_NAME = 'section'

/**
 * Writes a named box on top of the page's sections. It writes no frame entry,
 * since a frame belongs to whichever section holds its center.
 */
export async function addSection(
  root: string,
  pageRef: string,
  {
    name,
    box,
    tone,
    journal,
    ...options
  }: RefOptions &
    JournalOptions & { name?: string; box: Box; tone?: SectionTone },
): Promise<SectionRecord> {
  const page = await resolvePageRef(root, pageRef, options)
  const added = await withLayouts(
    [page.path],
    async (layouts) => {
      const layout = layoutAt(layouts, page.path)
      const taken = layout.sectionNames()
      const free = name === undefined ? nextFreeName(DEFAULT_NAME, taken) : name
      if (name !== undefined) assertFree(taken, name)
      const entry = { ...box, order: layout.topSectionOrder() }
      // setSection writes the fixed keys alone, so the tone goes in first.
      if (tone !== undefined) {
        layout.file.sections = {
          ...layout.file.sections,
          [free]: { ...entry, tone },
        }
      }
      layout.setSection(free, entry)
      return free
    },
    journal,
  )
  return sectionRecord(root, page, added)
}

export async function renameSection(
  root: string,
  pageRef: string,
  name: string,
  newName: string,
  { journal, ...options }: RefOptions & JournalOptions,
): Promise<SectionRecord> {
  const page = await resolvePageRef(root, pageRef, options)
  await withLayouts(
    [page.path],
    async (layouts) => {
      const layout = layoutAt(layouts, page.path)
      const entry = layout.section(name)
      if (!entry) throw notFound(page, name)
      if (newName === name) return
      assertFree(
        layout.sectionNames().filter((held) => held !== name),
        newName,
      )
      layout.removeSection(name)
      // The entry travels whole, so keys a newer writer added survive the rename.
      layout.file.sections = { ...layout.file.sections, [newName]: entry }
      layout.setSection(newName, entry)
    },
    journal,
  )
  return sectionRecord(root, page, newName)
}

/** Sets the tone on the section's name strip, or removes the key for none, keeping every other key. */
export async function setSectionTone(
  root: string,
  pageRef: string,
  name: string,
  tone: SectionTone | null,
  { journal, ...options }: RefOptions & JournalOptions,
): Promise<SectionRecord> {
  const page = await resolvePageRef(root, pageRef, options)
  await withLayouts(
    [page.path],
    async (layouts) => {
      const layout = layoutAt(layouts, page.path)
      const entry = layout.section(name)
      if (!entry) throw notFound(page, name)
      const toned: SectionEntry = { ...entry }
      if (tone === null) delete toned.tone
      else toned.tone = tone
      layout.file.sections = { ...layout.file.sections, [name]: toned }
      layout.setSection(name, toned)
    },
    journal,
  )
  return sectionRecord(root, page, name)
}

/**
 * A section with its page and the frames it holds that are not hidden, bottom
 * to top. A layout that does not parse refuses, since it hides every section.
 */
export async function readSection(
  root: string,
  pageRef: string,
  name: string,
  options: RefOptions,
): Promise<{
  page: PageRecord
  section: SectionRecord
  frames: FrameRecord[]
}> {
  const resolved = await resolvePageRef(root, pageRef, options)
  const page = await scanned(root, resolved)
  if (page.layoutError) {
    const { path, message } = page.layoutError
    throw new FrameboardError('layout-invalid', message, { path })
  }
  const section = page.sections.find((candidate) => candidate.name === name)
  if (!section) throw notFound(resolved, name)
  const frames = page.frames.filter(
    (frame) => !frame.hidden && section.frames.includes(frame.name),
  )
  return { page, section, frames }
}

/** Removes the box alone, leaving every frame it held where it stands. */
export async function deleteSection(
  root: string,
  pageRef: string,
  name: string,
  { journal, ...options }: RefOptions & JournalOptions,
): Promise<{ deleted: string }> {
  const page = await resolvePageRef(root, pageRef, options)
  await withLayouts(
    [page.path],
    async (layouts) => {
      const layout = layoutAt(layouts, page.path)
      if (!layout.section(name)) throw notFound(page, name)
      layout.removeSection(name)
    },
    journal,
  )
  return { deleted: name }
}

function assertFree(taken: string[], name: string): void {
  assertValidName('section', name)
  const holder = matchName(taken, name)
  if (holder) {
    throw new FrameboardError(
      'name-taken',
      `The page already has a section ${holder}.`,
      { name, taken: holder },
    )
  }
}

function notFound(page: ResolvedRef, name: string): FrameboardError {
  const ref = `${page.project}/${page.name}`
  return new FrameboardError(
    'section-not-found',
    `No section ${name} on ${ref}.`,
    { page: ref, name },
  )
}

async function sectionRecord(
  root: string,
  page: ResolvedRef,
  name: string,
): Promise<SectionRecord> {
  const { sections } = await scanned(root, page)
  const section = sections.find((candidate) => candidate.name === name)
  if (!section) throw new Error(`Section ${name} vanished from ${page.name}.`)
  return section
}

async function scanned(root: string, page: ResolvedRef): Promise<PageRecord> {
  const { pages } = await readPageOrder(join(root, page.project))
  return scanPage(root, page.project, page.name, pages.indexOf(page.name))
}
