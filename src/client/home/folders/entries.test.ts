import { describe, expect, it } from 'vitest'

import type { ProjectRecord } from '@/shared/records/list'

import { folderPin } from '../pins'
import { compareIn, type HomeOrder, orderProjects } from '../sort'
import { folderNames, homeEntries, nextFolderName } from './entries'

function project(
  name: string,
  group: string | null = null,
  modifiedAt = '2026-10-15T09:00:00.000Z',
): ProjectRecord {
  return {
    name,
    path: `/board/${name}`,
    modifiedAt,
    title: null,
    createdAt: null,
    group,
    archived: false,
    projectFileError: null,
    transitions: [],
    checksOff: [],
    kits: [],
    pages: [],
  }
}

/** Each entry as a project's name or a folder's name over its members. */
function shape(projects: ProjectRecord[]) {
  return homeEntries(projects).map((entry) =>
    entry.kind === 'project'
      ? entry.project.name
      : {
          folder: entry.folder.name,
          members: entry.folder.projects.map((member) => member.name),
        },
  )
}

describe('homeEntries', () => {
  it('shows a project in no folder as its own card', () => {
    expect(shape([project('studio'), project('webapp')])).toEqual([
      'studio',
      'webapp',
    ])
  })

  it('gathers a folder where its first member stands, keeping the order shown', () => {
    expect(
      shape([
        project('web', 'Client A'),
        project('drawings'),
        project('app', 'Client A'),
        project('email', 'Client A'),
      ]),
    ).toEqual([
      { folder: 'Client A', members: ['web', 'app', 'email'] },
      'drawings',
    ])
  })

  it('reads two groups differing only in case as one folder', () => {
    expect(
      shape([project('web', 'Client A'), project('app', 'client a')]),
    ).toEqual([{ folder: 'Client A', members: ['web', 'app'] }])
  })

  it('dates a folder by its newest member', () => {
    const [entry] = homeEntries([
      project('web', 'Client', '2026-10-01T00:00:00.000Z'),
      project('app', 'Client', '2026-10-09T00:00:00.000Z'),
    ])

    expect(entry?.kind === 'folder' && entry.folder.modifiedAt).toBe(
      '2026-10-09T00:00:00.000Z',
    )
  })

  it('shows no folder once its last member leaves', () => {
    expect(shape([project('web'), project('app')])).toEqual(['web', 'app'])
  })
})

describe('homeEntries with an empty folder', () => {
  const dated = (name: string, day: string, group: string | null = null) => ({
    ...project(name, group, `${day}T09:00:00.000Z`),
    createdAt: `${day}T09:00:00.000Z`,
  })
  const DEV = { name: 'Dev', createdAt: '2026-10-10T09:00:00.000Z' }
  const names = (
    order: HomeOrder,
    pins: string[] = [],
    projects = [dated('app', '2026-10-15'), dated('web', '2026-10-05')],
  ) =>
    homeEntries(orderProjects(projects, order.by, new Set(), order.direction), {
      pins: new Set(pins),
      folders: [DEV],
      compare: compareIn(order),
    }).map((entry) =>
      entry.kind === 'project' ? entry.project.name : entry.folder.name,
    )

  it.each<[HomeOrder, string[]]>([
    [{ by: 'edited', direction: 'desc' }, ['app', 'Dev', 'web']],
    [{ by: 'edited', direction: 'asc' }, ['web', 'Dev', 'app']],
    [{ by: 'created', direction: 'desc' }, ['app', 'Dev', 'web']],
    [{ by: 'name', direction: 'asc' }, ['app', 'Dev', 'web']],
    [{ by: 'name', direction: 'desc' }, ['web', 'Dev', 'app']],
  ])(
    'places it by the time it was made or its name under %j',
    (order, shown) => {
      expect(names(order)).toEqual(shown)
    },
  )

  it('sits last when every card is sorted before it', () => {
    expect(
      names(
        { by: 'edited', direction: 'desc' },
        [],
        [dated('app', '2026-10-15')],
      ),
    ).toEqual(['app', 'Dev'])
  })

  it('rises with the pinned when it is pinned', () => {
    expect(
      names({ by: 'edited', direction: 'desc' }, [folderPin('dev'), 'web']),
    ).toEqual(['Dev', 'web', 'app'])
  })

  it('holds no second folder for one its projects name, under the recorded spelling', () => {
    const [entry, ...rest] = homeEntries([project('web', 'DEV')], {
      folders: [DEV],
    })

    expect(entry?.kind === 'folder' && entry.folder.name).toBe('Dev')
    expect(rest).toEqual([])
  })
})

describe('folderNames', () => {
  it('names an empty folder too', () => {
    expect(
      folderNames({
        projects: [project('a', 'Zeta')],
        folders: [
          { name: 'Dev', createdAt: null },
          { name: 'Zeta', createdAt: null },
        ],
      }),
    ).toEqual(['Dev', 'Zeta'])
  })

  it('names each folder once, by name', () => {
    expect(
      folderNames({
        projects: [
          project('a', 'Zeta'),
          project('b', 'alpha'),
          project('c', 'ZETA'),
          project('d'),
        ],
      }),
    ).toEqual(['alpha', 'Zeta'])
  })
})

describe('nextFolderName', () => {
  it('starts at Folder', () => {
    expect(nextFolderName([])).toBe('Folder')
  })

  it('takes the next number past folders already named in any case', () => {
    expect(nextFolderName(['folder', 'Folder 2'])).toBe('Folder 3')
  })
})
