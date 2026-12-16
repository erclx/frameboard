import {
  Archive,
  ArchiveRestore,
  Copy,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  House,
  Package,
  PencilLine,
  Pin,
  Trash2,
} from 'lucide-react'
import { useEffect } from 'react'
import { useLocation } from 'wouter'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { keyLabel } from '@/client/actions/keys'
import {
  type Action,
  findAction,
  isEnabled,
  refreshActions,
  registerActions,
} from '@/client/actions/registry'
import { reportRefusal } from '@/client/board/left-panel/page-actions'
import { spanTo } from '@/client/board/left-panel/row-pick'
import { toast } from '@/client/components/ui/toast'
import { folderNames, nextFolderName } from '@/client/home/folders/entries'
import {
  dropPin,
  folderPin,
  movePin,
  pinnedProjects,
  togglePin,
} from '@/client/home/pins'
import { fetchKits } from '@/client/kits/kits'
import { liveStore } from '@/client/live/store'
import { type Structure, structure } from '@/client/live/structure'
import { BoardWriteError } from '@/client/live/write'
import { boardUrl } from '@/shared/board-urls'
import { folderKey, listedFolders } from '@/shared/folders'
import type { KitRecord } from '@/shared/kits'
import { nextFreeName } from '@/shared/names'
import type { FolderRecord, ProjectRecord } from '@/shared/records/list'

/** The project a card's name shows as a rename field, with the refusal it last met. */
interface Renaming {
  project: string
  /** The name last sent, which a refused field opens with again. */
  draft: string
  /** Why the server refused `draft`, shown under the field. */
  refusal: string | null
  /** Bumped on each refusal, so the field opens afresh on the draft. */
  attempt: number
}

/** The folder whose name shows as a rename field, keyed as `folderKey` reads it. */
interface FolderRenaming {
  folder: string
  draft: string
  refusal: string | null
  attempt: number
}

interface ProjectState {
  /** The card or row that last took focus or opened the menu, which the card actions act on. */
  focused: string | null
  /** The folder card or row that last took focus, by key, which the folder actions act on. */
  folder: string | null
  renaming: Renaming | null
  renamingFolder: FolderRenaming | null
  /** The folder whose panel is open, by key, held here so a rename's new key keeps it open. */
  openFolder: string | null
  /** An open folder's rename in flight, held until home draws the new key, so the panel stays open whichever lands first. */
  pendingRename: { from: string; to: string } | null
  /** The project whose card takes focus once home draws it, after a write moved it out of a closed panel. */
  focusTarget: string | null
  /** Whether the New folder dialog is open, which names a folder and picks the projects to file. */
  creatingFolder: boolean
  /** The projects home's selection holds, which the `project.*` actions take when the focused one is among them. */
  selected: readonly string[]
  /** The folders home's selection holds by key, each standing for the projects filed in it. */
  selectedFolders: readonly string[]
  /** The card a Shift range spans from, as `cardOf` names it, set by the last range or plain press. */
  anchor: string | null
}

export const projectStore = createStore<ProjectState>()(() => ({
  focused: null,
  folder: null,
  renaming: null,
  renamingFolder: null,
  openFolder: null,
  pendingRename: null,
  focusTarget: null,
  creatingFolder: false,
  selected: [],
  selectedFolders: [],
  anchor: null,
}))

/**
 * How a card is named in a range: a project by its name, a folder as
 * `folder/<key>`, which never collides since a project's name holds no slash.
 */
export function folderCard(key: string): string {
  return `folder/${key}`
}

const FOLDER_CARD = 'folder/'

/** Splits named cards into the projects and the folder keys they hold, in order. */
function splitCards(cards: readonly string[]): {
  selected: string[]
  selectedFolders: string[]
} {
  const selected: string[] = []
  const selectedFolders: string[] = []
  for (const card of cards) {
    if (card.startsWith(FOLDER_CARD))
      selectedFolders.push(card.slice(FOLDER_CARD.length))
    else selected.push(card)
  }
  return { selected, selectedFolders }
}

export function useProjectSelected(project: string): boolean {
  return useStore(projectStore, (state) => state.selected.includes(project))
}

export function useFolderSelected(key: string): boolean {
  return useStore(projectStore, (state) => state.selectedFolders.includes(key))
}

/** Selects `cards`, the whole shown list on Ctrl+A, keeping the anchor. */
export function selectCards(cards: readonly string[]): void {
  projectStore.setState(splitCards(cards))
  refreshActions()
}

/** Selects `projects` alone, keeping the anchor. */
export function selectProjects(projects: readonly string[]): void {
  selectCards(projects)
}

/**
 * Selects the shown cards from the anchor to `card`, or `card` alone when no
 * anchor is shown, which then becomes the anchor. A reading tab selects
 * nothing, since every act the selection carries writes.
 */
export function selectRange(shown: readonly string[], card: string): void {
  if (!liveStore.getState().canWrite) return
  const { anchor } = projectStore.getState()
  const span = spanTo(shown, anchor ?? undefined, card)
  projectStore.setState({
    // In the order shown, since `spanTo` ends a span on its anchor.
    ...splitCards(span ? shown.filter((name) => span.includes(name)) : [card]),
    anchor: span ? anchor : card,
  })
  focusCard(card)
  refreshActions()
}

/**
 * Adds `project` to the selection or drops it, making it the next range's
 * start. A reading tab selects nothing, as with a range.
 */
export function toggleProject(project: string): void {
  if (!liveStore.getState().canWrite) return
  const { selected } = projectStore.getState()
  projectStore.setState({
    selected: selected.includes(project)
      ? selected.filter((name) => name !== project)
      : [...selected, project],
    anchor: project,
  })
  focusProject(project)
  refreshActions()
}

/** Adds the folder `key` to the selection or drops it, as `toggleProject` does a project. */
export function toggleFolder(key: string): void {
  if (!liveStore.getState().canWrite) return
  const { selectedFolders } = projectStore.getState()
  projectStore.setState({
    selectedFolders: selectedFolders.includes(key)
      ? selectedFolders.filter((each) => each !== key)
      : [...selectedFolders, key],
    anchor: folderCard(key),
  })
  focusFolder(key)
  refreshActions()
}

/** Focuses the card `card` names, a folder's or a project's. */
function focusCard(card: string): void {
  if (card.startsWith(FOLDER_CARD)) focusFolder(card.slice(FOLDER_CARD.length))
  else focusProject(card)
}

/** How many cards the selection holds, folders and projects alike. */
function selectedCount(state: ProjectState): number {
  return state.selected.length + state.selectedFolders.length
}

/**
 * Whether a menu on a card acts on the whole selection, which holds the card
 * and at least one other.
 */
export function useActsOnSet(card: { project: string } | { folder: string }) {
  return useStore(
    projectStore,
    (state) =>
      state.selected.length + state.selectedFolders.length > 1 &&
      ('project' in card
        ? state.selected.includes(card.project)
        : state.selectedFolders.includes(card.folder)),
  )
}

/** Whether home's selection holds any card, which shows every card's checkbox. */
export function useSelecting(): boolean {
  return useStore(projectStore, (state) => selectedCount(state) > 0)
}

/** Empties the selection, a plain press making `anchor` the next range's start. */
export function clearSelection(anchor: string | null = null): void {
  const state = projectStore.getState()
  if (selectedCount(state) === 0 && state.anchor === anchor) return
  projectStore.setState({ selected: [], selectedFolders: [], anchor })
  refreshActions()
}

/**
 * Whether the card an act runs on sits in the selection: `project` when one
 * is named, or else the focused folder, which makes the whole selection the target.
 */
function inSelection(project: string | null): boolean {
  const { selected, selectedFolders, folder } = projectStore.getState()
  if (project !== null) return selected.includes(project)
  return folder !== null && selectedFolders.includes(folder)
}

/**
 * The projects a selection reaches, its own and then each selected folder's
 * members, each once, so a project inside a selected folder counts once.
 */
export function reachOf(
  selected: readonly string[],
  folders: readonly string[],
  projects: readonly ProjectRecord[],
): string[] {
  const reached = new Set(selected)
  for (const key of folders) {
    for (const project of projects) {
      // An archived member keeps its group, though the folder card never shows it.
      if (
        !project.archived &&
        project.group !== null &&
        folderKey(project.group) === key
      )
        reached.add(project.name)
    }
  }
  return [...reached]
}

/**
 * The projects an act on `project` takes: every project the selection reaches
 * when it holds `project`, or the focused folder when `project` is null, else `project` alone.
 */
export function actedOn(project: string | null): string[] {
  if (inSelection(project)) {
    const { selected, selectedFolders } = projectStore.getState()
    return reachOf(selected, selectedFolders, boardProjects())
  }
  return project === null ? [] : [project]
}

/**
 * The pins an act on `project` toggles, each card as shown: a selected folder
 * pins as a folder rather than through its projects.
 */
function pinsActedOn(project: string | null): string[] {
  if (inSelection(project)) {
    const { selected, selectedFolders } = projectStore.getState()
    return [...selected, ...selectedFolders.map(folderPin)]
  }
  return project === null ? [] : [project]
}

/**
 * The folders a `folder.*` act takes: every selected folder when the focused
 * card sits in a selection holding one, else the focused folder alone.
 */
function foldersActedOn(): string[] {
  const { focused, folder, selectedFolders } = projectStore.getState()
  if (selectedFolders.length > 0 && inSelection(focused))
    return [...selectedFolders]
  return folder === null ? [] : [folder]
}

/** Toggles every pin named, pinning each unpinned one and unpinning only when all are pinned. */
function togglePins(names: readonly string[]): void {
  const pins = pinnedProjects()
  const all = names.every((name) => pins.has(name))
  for (const name of names) {
    if (pins.has(name) === all) togglePin(name)
  }
}

/** Whether every pin named is pinned, which an act on them reads as Unpin. */
function allPinned(names: readonly string[]): boolean {
  const pins = pinnedProjects()
  return names.length > 0 && names.every((name) => pins.has(name))
}

export function useRenamingProject(project: string): Renaming | null {
  return useStore(projectStore, (state) =>
    state.renaming?.project === project ? state.renaming : null,
  )
}

export function focusProject(project: string): void {
  const { focused, folder } = projectStore.getState()
  if (focused === project && folder === null) return
  projectStore.setState({ focused: project, folder: null })
  refreshActions()
}

/** Focuses a folder card or row by its key, which leaves no project focused. */
export function focusFolder(key: string): void {
  const { focused, folder } = projectStore.getState()
  if (folder === key && focused === null) return
  projectStore.setState({ focused: null, folder: key })
  refreshActions()
}

export function useRenamingFolder(key: string): FolderRenaming | null {
  return useStore(projectStore, (state) =>
    state.renamingFolder?.folder === key ? state.renamingFolder : null,
  )
}

export function startFolderRename(key: string, name: string): void {
  projectStore.setState({
    renamingFolder: { folder: key, draft: name, refusal: null, attempt: 0 },
  })
}

export function stopFolderRename(): void {
  projectStore.setState({ renamingFolder: null })
}

/** The board's projects as the live store holds them. */
function boardProjects(): readonly ProjectRecord[] {
  return liveStore.getState().board?.projects ?? []
}

/** The records of the named projects the board still holds, in the order named. */
function recordsOf(names: readonly string[]): ProjectRecord[] {
  const projects = boardProjects()
  return names.flatMap((name) => {
    const record = projects.find((project) => project.name === name)
    return record ? [record] : []
  })
}

const isArchived = (project: ProjectRecord) => project.archived

/** `3 projects`, the hint an act on a selection names, or null for one project. */
function countHint(count: number): string | null {
  return count > 1 ? `${count} projects` : null
}

/** The board's folder under `key`, an empty one included, or undefined for none. */
function folderOf(key: string | null): FolderRecord | undefined {
  const { board } = liveStore.getState()
  if (key === null || !board) return undefined
  return listedFolders(board).find((folder) => folderKey(folder.name) === key)
}

/** The folder's name as the board shows it, or its key once the board dropped it. */
function folderNameOf(key: string): string {
  return folderOf(key)?.name ?? key
}

/** The unarchived projects filed under the folder `key`, the ones its card shows. */
function shownMembers(key: string): ProjectRecord[] {
  return boardProjects().filter(
    (project) =>
      !project.archived &&
      project.group !== null &&
      folderKey(project.group) === key,
  )
}

/**
 * Drops each selected folder the board no longer holds, as after a rename in
 * another tab, so the selection never names a folder home no longer draws.
 */
function dropGoneFolders(): void {
  const { selectedFolders } = projectStore.getState()
  const live = selectedFolders.filter((key) => folderOf(key) !== undefined)
  if (live.length !== selectedFolders.length)
    projectStore.setState({ selectedFolders: live })
}

/**
 * Files projects under `group` through the server, `null` taking them out of
 * their folder, raising the error toast on a refusal. Resolves whether the
 * write landed.
 */
export async function fileProjects(
  projects: readonly string[],
  group: string | null,
  calls: Structure = structure,
): Promise<boolean> {
  try {
    await calls.groupProjects(projects, group)
    return true
  } catch (error) {
    const what = projects.length === 1 ? projects[0] : 'the projects'
    reportRefusal(
      group === null
        ? `Couldn't take ${what} out of its folder`
        : `Couldn't move ${what} to ${group}`,
    )(error)
    return false
  }
}

/** Moves projects into home's Archived section or back, raising the error toast on a refusal. */
export async function archiveProjects(
  projects: readonly string[],
  archived: boolean,
  calls: Structure = structure,
): Promise<void> {
  try {
    await calls.archiveProjects(projects, archived)
  } catch (error) {
    const what = projects.length === 1 ? projects[0] : 'the projects'
    reportRefusal(
      archived ? `Couldn't archive ${what}` : `Couldn't restore ${what}`,
    )(error)
  }
}

/**
 * Files projects in a new folder under the next free `Folder` name and opens
 * that name for renaming, as a new project opens its own.
 */
export async function fileInNewFolder(
  projects: readonly string[],
  calls: Structure = structure,
): Promise<void> {
  const name = nextFolderName(folderNames(liveStore.getState().board))
  if (!(await fileProjects(projects, name, calls))) return
  focusFolder(folderKey(name))
  startFolderRename(folderKey(name), name)
}

/** Adds a folder holding the projects named, or none, raising the error toast on a refusal. Resolves whether it landed. */
export async function createFolder(
  name: string,
  projects: readonly string[],
  calls: Structure = structure,
): Promise<boolean> {
  try {
    await calls.addFolder(name, projects)
    return true
  } catch (error) {
    reportRefusal(`Couldn't create ${name}`)(error)
    return false
  }
}

/**
 * Renames a folder and every project in it. A name another folder holds in any
 * case keeps the field open with the reason, since writing it would merge the two.
 */
export async function renameFolder(
  key: string,
  name: string,
  calls: Structure = structure,
): Promise<void> {
  const taken = folderNames(liveStore.getState().board).find(
    (other) => folderKey(other) === folderKey(name) && folderKey(other) !== key,
  )
  if (taken) {
    projectStore.setState(({ renamingFolder }) => ({
      renamingFolder: renamingFolder && {
        ...renamingFolder,
        draft: name,
        refusal: `A folder named ${taken} already exists.`,
        attempt: renamingFolder.attempt + 1,
      },
    }))
    return
  }
  stopFolderRename()
  const renamed = folderKey(name)
  const was = folderNameOf(key)
  const open = projectStore.getState().openFolder === key
  if (open) {
    projectStore.setState({
      openFolder: renamed,
      pendingRename: { from: key, to: renamed },
    })
  }
  try {
    await calls.renameFolder(was, name)
  } catch (error) {
    if (open) projectStore.setState({ openFolder: key, pendingRename: null })
    reportRefusal(`Couldn't rename ${was}`)(error)
    return
  }
  if (renamed !== key) movePin(folderPin(key), folderPin(renamed))
  focusFolder(renamed)
}

/**
 * Closes a panel whose folder home no longer draws, as when another tab
 * deleted it, so a later folder under that key never opens unasked.
 * A rename in flight keeps its panel until home draws the new key.
 */
export function settleOpenFolder(shown: ReadonlySet<string>): void {
  const { openFolder, pendingRename } = projectStore.getState()
  if (pendingRename && shown.has(pendingRename.to)) {
    projectStore.setState({ pendingRename: null })
    return
  }
  if (openFolder === null || shown.has(openFolder)) return
  if (pendingRename?.to === openFolder) return
  projectStore.setState({ openFolder: null })
}

/**
 * Takes the folder away and leaves its projects loose, closing its panel and
 * handing focus to the first member's card once home draws it, so focus never
 * falls to the page when the folder's card goes away.
 */
export async function ungroupFolder(
  key: string,
  calls: Structure = structure,
): Promise<void> {
  await ungroupFolders([key], calls)
}

/** Takes each folder away in one write, as `ungroupFolder` does one. */
export async function ungroupFolders(
  keys: readonly string[],
  calls: Structure = structure,
): Promise<void> {
  const first = keys.flatMap(shownMembers)[0]?.name ?? null
  const names = keys.map(folderNameOf)
  try {
    await calls.removeFolders(names, [])
  } catch (error) {
    reportRefusal(`Couldn't ungroup ${listed(names)}`)(error)
    return
  }
  for (const key of keys) dropPin(folderPin(key))
  if (keys.length > 1) clearSelection()
  projectStore.setState({ openFolder: null, focusTarget: first })
  if (first) focusProject(first)
}

/** The name a person reads for a project, its title or else its folder. */
export function projectLabel(
  project: Pick<ProjectRecord, 'name' | 'title'>,
): string {
  return project.title ?? project.name
}

/** Opens the project's name as a rename field, holding the title it shows. */
export function startProjectRename(project: string): void {
  const record = boardProjects().find((each) => each.name === project)
  const draft = record ? projectLabel(record) : project
  projectStore.setState({
    renaming: { project, draft, refusal: null, attempt: 0 },
  })
}

export function stopProjectRename(): void {
  projectStore.setState({ renaming: null })
}

/** A project opens on its first page, or on its own route when it has none. */
export function projectHref({ name, pages }: ProjectRecord): string {
  const first = pages[0]
  return first ? boardUrl(name, first.name) : `/p/${encodeURIComponent(name)}`
}

/**
 * Sets a project's title, carrying the pin to wherever the server moved the
 * folder, and resolving that folder, or null on a refusal.
 */
export async function renameProject(
  project: string,
  title: string,
  calls: Structure = structure,
): Promise<string | null> {
  projectStore.setState(({ renaming }) => ({
    renaming: renaming && { ...renaming, draft: title },
  }))
  let landed: ProjectRecord
  try {
    landed = await calls.retitleProject(project, title)
  } catch (error) {
    if (error instanceof BoardWriteError && error.code === 'invalid-name') {
      projectStore.setState(({ renaming }) => ({
        renaming: renaming && {
          ...renaming,
          refusal: error.message,
          attempt: renaming.attempt + 1,
        },
      }))
      return null
    }
    stopProjectRename()
    reportRefusal(`Couldn't rename ${project}`)(error)
    return null
  }
  if (landed.name !== project) movePin(project, landed.name)
  stopProjectRename()
  focusProject(landed.name)
  return landed.name
}

/** The focused card or row, which the home view's project actions act on. */
export function focusedProject(): string | null {
  return projectStore.getState().focused
}

/**
 * Registers home's filing actions, Open and Pin lit even read-only, since
 * neither writes the board.
 */
export function useFolderActions(calls: Structure = structure): void {
  useEffect(() => {
    const writable = () => liveStore.getState().canWrite
    const project = () => {
      const name = projectStore.getState().focused
      return boardProjects().find((record) => record.name === name)
    }
    const folder = () => {
      const key = projectStore.getState().folder
      const found = folderOf(key)
      return key !== null && found ? { key, name: found.name } : undefined
    }
    const projectHint = () => {
      const target = project()
      return target ? projectLabel(target) : ''
    }
    const folderHint = () => folder()?.name ?? ''
    const folders = () =>
      foldersActedOn().filter((key) => folderOf(key) !== undefined)
    // Ungroup leaves the projects loose, so an empty folder has nothing to ungroup.
    const filled = () => folders().filter((key) => shownMembers(key).length > 0)
    const hintOf = (keys: readonly string[]) =>
      keys.length > 1 ? `${keys.length} folders` : folderHint()
    const acted = () => actedOn(project()?.name ?? null)
    const actedRecords = () => recordsOf(acted())
    const setHint = () => countHint(acted().length) ?? projectHint()
    const unregister = registerActions([
      {
        id: 'project.group',
        label: 'New folder',
        group: 'project',
        command: {
          label: 'Move project to a new folder',
          icon: FolderPlus,
          hint: setHint,
        },
        enabled: () => writable() && acted().length > 0,
        run: () => {
          const names = acted()
          if (names.length === 0) return
          clearSelection()
          void fileInNewFolder(names, calls)
        },
      },
      {
        id: 'folder.create',
        label: 'New folder',
        group: 'project',
        command: { label: 'New folder', icon: FolderPlus },
        enabled: writable,
        run: () => projectStore.setState({ creatingFolder: true }),
      },
      {
        id: 'project.ungroup',
        label: 'Remove from folder',
        group: 'project',
        command: {
          label: 'Remove project from its folder',
          icon: FolderMinus,
          hint: projectHint,
        },
        enabled: () => writable() && (project()?.group ?? null) !== null,
        run: () => {
          const target = project()
          if (target) void fileProjects([target.name], null, calls)
        },
      },
      {
        id: 'project.archive',
        label: 'Archive',
        group: 'project',
        command: { label: 'Archive project', icon: Archive, hint: setHint },
        enabled: () => writable() && !actedRecords().every(isArchived),
        run: () => {
          const names = acted()
          if (names.length === 0) return
          if (names.length > 1) clearSelection()
          void archiveProjects(names, true, calls)
        },
      },
      {
        id: 'project.restore',
        label: 'Restore',
        group: 'project',
        command: {
          label: 'Restore archived project',
          icon: ArchiveRestore,
          hint: setHint,
        },
        enabled: () => {
          // An empty set would read as all archived, so Restore needs a project.
          const records = actedRecords()
          return writable() && records.length > 0 && records.every(isArchived)
        },
        run: () => {
          const names = acted()
          if (names.length === 0) return
          if (names.length > 1) clearSelection()
          void archiveProjects(names, false, calls)
        },
      },
      {
        id: 'folder.open',
        label: 'Open',
        group: 'project',
        // Enter on a focused folder card, which opens it without the palette.
        palette: false,
        enabled: () => folder() !== undefined,
        run: () => {
          const target = folder()
          if (target) projectStore.setState({ openFolder: target.key })
        },
      },
      {
        id: 'folder.rename',
        label: 'Rename',
        group: 'project',
        command: {
          label: 'Rename folder',
          icon: PencilLine,
          hint: folderHint,
        },
        enabled: () => writable() && folder() !== undefined,
        run: () => {
          const target = folder()
          if (target) startFolderRename(target.key, target.name)
        },
      },
      {
        id: 'folder.ungroup',
        label: 'Ungroup',
        group: 'project',
        command: {
          label: 'Ungroup folder',
          icon: FolderOpen,
          hint: () => hintOf(filled()),
        },
        enabled: () => writable() && filled().length > 0,
        run: () => {
          const keys = filled()
          if (keys.length > 0) void ungroupFolders(keys, calls)
        },
      },
      {
        id: 'folder.new',
        label: 'New project',
        group: 'project',
        // Run from the folder's list row menu, since the palette has `project.new`.
        palette: false,
        enabled: () => writable() && folder() !== undefined,
        run: () => {
          const target = folder()
          if (target) addProjectIn(calls, target.name)
        },
      },
      {
        id: 'folder.delete',
        label: 'Delete folder and its projects',
        group: 'project',
        command: {
          label: 'Delete folder and its projects',
          icon: Trash2,
          hint: () => {
            const target = folder()
            if (!target) return ''
            const count = shownMembers(target.key).length
            return `${target.name}, ${count === 0 ? 'no projects' : (countHint(count) ?? '1 project')}`
          },
        },
        enabled: () => writable() && folder() !== undefined,
        run: () => {
          const target = folder()
          if (target) deleteFolder(target.key, calls)
        },
      },
      {
        id: 'folder.pin',
        label: 'Pin',
        group: 'project',
        command: {
          label: 'Pin folder',
          icon: Pin,
          hint: () => hintOf(folders()),
        },
        enabled: () => folders().length > 0,
        checked: () => allPinned(folders().map(folderPin)),
        run: () => togglePins(folders().map(folderPin)),
      },
    ])
    const unsubscribe = liveStore.subscribe((state, previous) => {
      if (state.board !== previous.board) dropGoneFolders()
      if (
        state.canWrite !== previous.canWrite ||
        state.board !== previous.board
      )
        refreshActions()
    })
    // A selection lives in one list, so opening or closing a folder's panel clears it.
    const unsubscribePanel = projectStore.subscribe((state, previous) => {
      if (state.openFolder !== previous.openFolder) clearSelection()
    })
    return () => {
      unsubscribe()
      unsubscribePanel()
      unregister()
      projectStore.setState({
        folder: null,
        renamingFolder: null,
        openFolder: null,
        pendingRename: null,
        focusTarget: null,
        creatingFolder: false,
      })
    }
  }, [calls])
}

interface ProjectActionsOptions {
  /** Stands in for the server's structure routes, as a test's server does. */
  calls?: Structure
  /** Runs once a delete lands, as the board leaves the project it showed. */
  onDeleted?: () => void
}

/** Registers `nav.home` while the board is mounted, the palette's Go to all projects. */
export function useHomeAction(goHome: () => void): void {
  useEffect(
    () =>
      registerActions([
        {
          id: 'nav.home',
          label: 'All projects',
          group: 'project',
          command: { label: 'Go to all projects', icon: House },
          // Windows Explorer's up a level, since Cmd+ArrowUp resizes a frame.
          keys: ['Alt+ArrowUp'],
          run: goHome,
        },
      ]),
    [goHome],
  )
}

/**
 * Adds a project, filed in the folder `group` names when one is given, and
 * opens its name for renaming.
 */
export function addProjectIn(
  calls: Structure = structure,
  group?: string,
): void {
  calls.addProject(undefined, group).then((added) => {
    focusProject(added.name)
    startProjectRename(added.name)
  }, reportRefusal("Couldn't add a project"))
}

/**
 * Registers `project.new`, which adds a project and opens its name for
 * renaming on the home view. The board passes `leave`, which goes home before
 * the add, since leaving clears the project state and would close the rename.
 */
export function useNewProjectAction(
  calls: Structure = structure,
  leave?: () => void,
): void {
  useEffect(() => {
    const writable = () => liveStore.getState().canWrite
    const unregister = registerActions([
      {
        id: 'project.new',
        label: 'New project',
        group: 'project',
        command: { label: 'New project', icon: FolderPlus },
        enabled: writable,
        run: () => {
          leave?.()
          addProjectIn(calls)
        },
      },
    ])
    const unsubscribe = liveStore.subscribe((state, previous) => {
      if (state.canWrite !== previous.canWrite) refreshActions()
    })
    return () => {
      unsubscribe()
      unregister()
    }
  }, [calls, leave])
}

/**
 * Saves the project's look as a kit named after its folder, the next free
 * name where a kit already holds it, and says the name it was saved under,
 * or why the save was refused.
 */
export async function saveAsKit(
  project: ProjectRecord,
  calls: Structure = structure,
  loadKits: () => Promise<KitRecord[] | null> = fetchKits,
): Promise<void> {
  const kits = (await loadKits().catch(() => null)) ?? []
  const name = nextFreeName(
    project.name,
    kits.map((kit) => kit.name),
  )
  await calls.saveKit(project.name, name).then(
    () =>
      toast.add({
        title: `Saved ${projectLabel(project)} as a kit`,
        description: `Saved on this board as ${name}.`,
        type: 'success',
      }),
    reportRefusal(`Couldn't save ${projectLabel(project)} as a kit`),
  )
}

/**
 * Registers the project actions on `target`, each hinting its project, since an
 * unnamed Delete is a guess. Pass a stable `target` and `onDeleted`, since a new
 * one registers the actions again.
 */
export function useProjectActions(
  target: () => string | null,
  { calls = structure, onDeleted }: ProjectActionsOptions = {},
): void {
  const [, navigate] = useLocation()
  useEffect(() => {
    const writable = () => liveStore.getState().canWrite
    const focused = () => {
      const name = target()
      return liveStore
        .getState()
        .board?.projects.find((project) => project.name === name)
    }
    const onProject = () => writable() && focused() !== undefined
    const hint = () => {
      const target = focused()
      return target ? projectLabel(target) : ''
    }
    const acted = () => recordsOf(actedOn(focused()?.name ?? null))
    /** The selected folders an act on the whole selection takes, none on one card alone. */
    const actedFolders = () =>
      inSelection(focused()?.name ?? null)
        ? projectStore
            .getState()
            .selectedFolders.filter((key) => folderOf(key) !== undefined)
        : []
    const setHint = () => countHint(acted().length) ?? hint()
    const pins = () => pinsActedOn(focused()?.name ?? null)

    const actions: Action[] = [
      {
        id: 'project.open',
        label: 'Open',
        group: 'project',
        // Enter on a focused home card, which the palette's project rows cover.
        palette: false,
        enabled: () => focused() !== undefined,
        run: () => {
          const project = focused()
          if (project) navigate(projectHref(project))
        },
      },
      {
        id: 'project.rename',
        label: 'Rename',
        group: 'project',
        command: { label: 'Rename project', icon: PencilLine, hint },
        enabled: onProject,
        run: () => {
          const project = focused()
          if (project) startProjectRename(project.name)
        },
      },
      {
        id: 'project.duplicate',
        label: 'Duplicate',
        group: 'project',
        command: { label: 'Duplicate project', icon: Copy, hint },
        enabled: onProject,
        run: () => {
          const project = focused()
          if (!project) return
          calls
            .duplicateProject(project.name)
            .then(
              (copy) => focusProject(copy.name),
              reportRefusal(`Couldn't duplicate ${project.name}`),
            )
        },
      },
      {
        id: 'project.saveKit',
        label: 'Save as kit',
        group: 'project',
        command: { label: 'Save project as kit', icon: Package, hint },
        enabled: onProject,
        run: () => {
          const project = focused()
          if (project) void saveAsKit(project, calls)
        },
      },
      {
        id: 'project.pin',
        label: 'Pin',
        group: 'project',
        command: { label: 'Pin project', icon: Pin, hint: setHint },
        enabled: () => pins().length > 0,
        checked: () => allPinned(pins()),
        // A mixed selection pins every unpinned card, unpinning only when all are pinned.
        run: () => togglePins(pins()),
      },
      {
        id: 'project.delete',
        label: 'Delete',
        group: 'project',
        command: {
          label: 'Delete project',
          icon: Trash2,
          hint: () => {
            const folders = actedFolders()
            return folders.length > 0
              ? folderCopy(
                  folders,
                  acted().map((project) => project.name),
                )
              : setHint()
          },
        },
        enabled: () =>
          writable() && (acted().length > 0 || actedFolders().length > 0),
        run: () => {
          const projects = acted()
          const folders = actedFolders()
          const [first] = projects
          if (!first && folders.length === 0) return
          const names = projects.map((project) => project.name)
          // A selected folder goes with its projects, and so does its pin.
          const gone = folders.map(folderPin)
          const what =
            folders.length > 0
              ? folderCopy(folders, names)
              : names.length === 1 && first
                ? first.name
                : `${names.length} projects`
          const pinned = [...names, ...gone].filter((name) =>
            pinnedProjects().has(name),
          )
          const deleted = watchDeleteSteps()
          // Several go as one call, so the delete is one undo step.
          const sent: Promise<unknown> =
            folders.length > 0
              ? calls.removeFolders(folders.map(folderNameOf), names)
              : names.length === 1 && first
                ? calls.deleteProject(first.name)
                : calls.deleteProjects(names)
          sent.then(
            () => {
              for (const name of [...names, ...gone]) dropPin(name)
              if (projects.length > 1 || folders.length > 0) clearSelection()
              deleted.show(projects, pinned, `Deleted ${what}`)
              onDeleted?.()
            },
            (error: unknown) => {
              deleted.stop()
              reportRefusal(`Couldn't delete ${what}`)(error)
            },
          )
        },
      },
    ]
    const unregister = registerActions(actions)
    const unsubscribe = liveStore.subscribe((state, previous) => {
      if (
        state.canWrite !== previous.canWrite ||
        state.board !== previous.board
      )
        refreshActions()
    })
    return () => {
      unsubscribe()
      unregister()
      projectStore.setState({
        focused: null,
        renaming: null,
        selected: [],
        selectedFolders: [],
        anchor: null,
      })
    }
  }, [calls, navigate, target, onDeleted])
}

/** `A, B, and C`, as a toast lists names. */
function listed(names: readonly string[]): string {
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(names)
}

/**
 * What a delete of selected folders takes, naming each folder and counting the
 * projects outside them, such as `Kept and 1 project`.
 */
function folderCopy(
  folders: readonly string[],
  names: readonly string[],
): string {
  const inside = new Set(
    folders.flatMap(shownMembers).map((project) => project.name),
  )
  const loose = names.filter((name) => !inside.has(name)).length
  return listed([
    ...folders.map(folderNameOf),
    ...(loose === 0
      ? []
      : [`${loose} ${loose === 1 ? 'project' : 'projects'}`]),
  ])
}

/**
 * Deletes a folder and its projects in one call, so the delete is one undo
 * step, with its pin going and coming back beside theirs, and the toast naming
 * the folder.
 */
function deleteFolder(key: string, calls: Structure): void {
  const members = shownMembers(key)
  const name = folderNameOf(key)
  const names = members.map((project) => project.name)
  const gone = [...names, folderPin(key)]
  const pinned = gone.filter((each) => pinnedProjects().has(each))
  const deleted = watchDeleteSteps()
  calls.removeFolders([name], names).then(
    () => {
      for (const each of gone) dropPin(each)
      deleted.show(members, pinned, `Deleted ${name}`)
    },
    (error: unknown) => {
      deleted.stop()
      reportRefusal(`Couldn't delete ${name}`)(error)
    },
  )
}

/** `1 page, 0 frames`, what the deleted projects held, as their toast names it. */
function heldCopy(projects: readonly ProjectRecord[]): string {
  const pages = projects.reduce((sum, project) => sum + project.pages.length, 0)
  const frames = projects.reduce(
    (sum, project) =>
      sum +
      project.pages.reduce((count, page) => count + page.frames.length, 0),
    0,
  )
  return `${pages} ${pages === 1 ? 'page' : 'pages'}, ${frames} ${frames === 1 ? 'frame' : 'frames'}`
}

/**
 * Counts history messages from before a delete is sent, since the capped
 * journal cannot tell a later step from the delete's, closing its Undo toast
 * once a newer step lands.
 */
function watchDeleteSteps(): {
  show: (
    projects: readonly ProjectRecord[],
    pinned: readonly string[],
    title: string,
  ) => void
  stop: () => void
} {
  let steps = 0
  let id: string | null = null
  let waiting: (() => void) | null = null
  const unsubscribe = liveStore.subscribe((state, previous) => {
    if (state.history === previous.history) return
    steps++
    if (waiting) {
      const run = waiting
      waiting = null
      unsubscribe()
      run()
    } else if (steps > 1) close()
  })
  const close = () => {
    if (id !== null) toast.close(id)
    id = null
  }
  const stop = () => {
    if (!waiting) unsubscribe()
  }
  // Restores the pins by hand once the undo runs, since a pin lives outside the journal.
  const undoFor = (pinned: readonly string[]) => () => {
    const action = findAction('edit.undo')
    if (!action || !isEnabled(action)) return
    action.run()
    for (const name of pinned) {
      if (!pinnedProjects().has(name)) togglePin(name)
    }
  }
  return {
    stop,
    show: (projects, pinned, title) => {
      if (steps > 1) {
        unsubscribe()
        return
      }
      const key = findAction('edit.undo')?.keys?.[0]
      id = toast.add({
        title,
        // An empty folder held nothing to name.
        description: projects.length === 0 ? undefined : heldCopy(projects),
        // It stays until dismissed or the next step, which closes it.
        timeout: 0,
        onClose: stop,
        actionProps: {
          children: 'Undo',
          title: key ? `Undo ${keyLabel(key)}` : 'Undo',
          'aria-keyshortcuts': key ? keyLabel(key) : undefined,
          onClick: () => {
            const undo = undoFor(pinned)
            if (steps === 0) waiting = undo
            else {
              unsubscribe()
              undo()
            }
            close()
          },
        },
      })
    },
  }
}
