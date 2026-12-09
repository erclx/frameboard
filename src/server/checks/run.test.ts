import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type TempBoard, writeBoard } from '../../../test/support/temp-board'
import { checkFrame, readProjectContext } from './frame'
import { checkPage, checkProject, RULES } from './run'

// The checks only read, so the committed fixture serves every test as is.
const ROOT = fileURLToPath(
  new URL('../../../test/fixtures/boards/checks/', import.meta.url),
).replace(/\/$/, '')

/** Each fail frame on the fixture board, and the one rule its page is named for. */
const FAILING: [string, string][] = [
  ['rules/naming/Bad Name', 'naming'],
  ['rules/head-body/fail', 'head-body'],
  ['rules/table-tbody/fail', 'table-tbody'],
  ['rules/outside-link/fail', 'outside-link'],
  ['rules/network/fail', 'network'],
  ['rules/missing-file/fail', 'missing-file'],
  ['rules/default-font/fail', 'default-font'],
  ['rules/generic-font/fail', 'generic-font'],
  ['rules/theme/fail', 'theme'],
  ['rules/allowed-fonts/fail', 'allowed-fonts'],
  ['rules/uppercase/fail', 'uppercase'],
  ['rules/middle-dot/fail', 'middle-dot'],
]

describe('checkProject', () => {
  it('checks every frame on every page', async () => {
    const { checked } = await checkProject(ROOT, 'rules')

    expect(checked).toBe(34)
  })

  it('reports each fail frame for its own rule and nothing else', async () => {
    const { findings } = await checkProject(ROOT, 'rules')
    const byFrame = new Map<string, string[]>()
    for (const finding of findings) {
      if (finding.frame === null) continue
      byFrame.set(finding.frame, [
        ...(byFrame.get(finding.frame) ?? []),
        finding.rule,
      ])
    }

    expect(Object.fromEntries(byFrame)).toEqual(
      Object.fromEntries(FAILING.map(([ref, rule]) => [ref, [rule]])),
    )
  })

  it('reports the dot-named folder against the project', async () => {
    const { findings } = await checkProject(ROOT, 'rules')

    expect(findings.filter((finding) => finding.frame === null)).toMatchObject([
      { rule: 'dot-folder', path: 'rules/.drafts' },
    ])
  })
})

describe("a project's transition files", () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  const FILES = {
    'site/assets/transitions/wipe.css':
      '@keyframes enter { from { opacity: 0 } }',
    'site/assets/transitions/broken.css':
      '@keyframes enter { from { opacity: 0 } }\nbody { display: none }',
  }

  it('reports the refused file as an error and leaves the clean one quiet', async () => {
    board = writeBoard(FILES)

    const { findings } = await checkProject(board.root, 'site')

    expect(findings).toMatchObject([
      {
        rule: 'transition-file',
        severity: 'error',
        frame: null,
        path: 'site/assets/transitions/broken.css',
        location: { line: 2, column: 1 },
      },
    ])
  })

  it('reports nothing with the rule turned off', async () => {
    board = writeBoard({
      ...FILES,
      'site/project.json': JSON.stringify({
        version: 1,
        pages: [],
        checks: { off: ['transition-file'] },
      }),
    })

    expect((await checkProject(board.root, 'site')).findings).toEqual([])
  })

  it('declares the rule, so docs prints it and a project can turn it off', () => {
    expect(RULES.map((rule) => rule.id)).toContain('transition-file')
  })
})

describe('checkPage', () => {
  it('checks the frames of one page alone', async () => {
    const result = await checkPage(ROOT, 'rules', 'theme')

    expect(result).toMatchObject({
      checked: 2,
      findings: [{ rule: 'theme', frame: 'rules/theme/fail' }],
    })
  })
})

describe('checkFrame', () => {
  it('reads the project config, so allowed fonts apply to one frame', () => {
    const result = checkFrame({
      root: ROOT,
      project: 'rules',
      page: 'allowed-fonts',
      name: 'fail',
    })

    expect(result).toMatchObject({
      checked: 1,
      findings: [{ rule: 'allowed-fonts' }],
    })
  })

  it('passes a frame whose family comes from the board token sheet', () => {
    expect(
      checkFrame({ root: ROOT, project: 'rules', page: 'theme', name: 'pass' }),
    ).toEqual({ checked: 1, findings: [] })
  })
})

describe('a project whose frames name kits', () => {
  let board: TempBoard | undefined

  afterEach(() => {
    board?.cleanup()
    board = undefined
  })

  const FRAME =
    '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>x</title>' +
    '<style>body { font-family: var(--font-text) } p { color: var(--ink-rough) }</style>' +
    '</head><body><p>x</p></body></html>\n'

  const entry = (kit?: string) => ({
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    order: 0,
    kit,
  })

  it('checks each frame against its own kit, so a kit token is known only where the frame names it', async () => {
    board = writeBoard({
      'tokens.css': ':root { --font-text: Geist, sans-serif }',
      'site/project.json': '{ "version": 1, "pages": ["home"] }',
      'site/assets/kits/sketch/tokens.css': ':root { --ink-rough: navy }',
      'site/home/drawn.html': FRAME,
      'site/home/plain.html': FRAME,
      'site/home/layout.json': JSON.stringify({
        version: 1,
        frames: { drawn: entry('sketch'), plain: entry() },
      }),
    })

    const { findings } = await checkProject(board.root, 'site')

    expect(findings.map(({ rule, frame }) => ({ rule, frame }))).toEqual([
      { rule: 'unknown-token', frame: 'site/home/plain' },
    ])
  })
})

describe('readProjectContext', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'frameboard-context-'))
    mkdirSync(join(root, 'app'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  function writeChecks(checks: unknown): void {
    writeFileSync(
      join(root, 'app', 'project.json'),
      JSON.stringify({ version: 1, pages: [], checks }),
    )
  }

  it('reads a positive minimum font size', () => {
    writeChecks({ minFontSize: 12 })

    expect(readProjectContext(root, 'app').config).toEqual({ minFontSize: 12 })
  })

  it.each([
    ['zero', 0],
    ['a string', '12'],
  ])('leaves the minimum font size off for %s', (_, minFontSize) => {
    writeChecks({ minFontSize })

    expect(readProjectContext(root, 'app').config).toEqual({})
  })

  it('reads a minimum contrast ratio of 1 or more', () => {
    writeChecks({ minContrast: 4.5 })

    expect(readProjectContext(root, 'app').config).toEqual({ minContrast: 4.5 })
  })

  it.each([
    ['a ratio under 1', 0.5],
    ['a string', '4.5'],
    ['false', false],
  ])('leaves the minimum contrast off for %s', (_, minContrast) => {
    writeChecks({ minContrast })

    expect(readProjectContext(root, 'app').config).toEqual({})
  })
})

describe('a rule turned off', () => {
  const UNSTYLED = '<p>Hello</p>'
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  function writeProject(name: string, checks: unknown): Record<string, string> {
    return {
      [`${name}/project.json`]: JSON.stringify({
        version: 1,
        pages: ['home'],
        checks,
      }),
      [`${name}/home/hero.html`]: UNSTYLED,
      [`${name}/.drafts/keep.txt`]: '',
    }
  }

  it('reports none of that rule from one frame', () => {
    board = writeBoard(writeProject('site', { off: ['default-font'] }))

    expect(
      checkFrame({
        root: board.root,
        project: 'site',
        page: 'home',
        name: 'hero',
      }).findings,
    ).toEqual([])
  })

  it('reports none of that rule from a page or a project, folder rules among them', async () => {
    board = writeBoard(
      writeProject('site', { off: ['default-font', 'dot-folder'] }),
    )

    expect((await checkPage(board.root, 'site', 'home')).findings).toEqual([])
    expect((await checkProject(board.root, 'site')).findings).toEqual([])
  })

  it('still reports the rule in a project that left it on', async () => {
    board = writeBoard({
      ...writeProject('site', { off: ['default-font', 'dot-folder'] }),
      ...writeProject('docs', {}),
    })

    const { findings } = await checkProject(board.root, 'docs')

    expect(findings.map((finding) => finding.rule)).toEqual([
      'dot-folder',
      'default-font',
    ])
  })

  it.each([
    ['a string', 'default-font'],
    ['a number', 3],
    ['a list holding a number', ['default-font', 3]],
    ['an id no rule declares', ['unlisted']],
  ])('turns nothing off for %s', (_, off) => {
    board = writeBoard(writeProject('site', { off }))

    const { findings } = checkFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })

    expect(findings.map((finding) => finding.rule)).toEqual(['default-font'])
  })
})

describe('a frame drawing a component', () => {
  let board: TempBoard

  afterEach(() => {
    board.cleanup()
  })

  it("reports a board route named in the main's script at the main's path", () => {
    board = writeBoard({
      'site/home/hero.html': '<fb-chip></fb-chip>',
      'site/assets/components/fb-chip.html':
        '<span></span><script>fetch("/api/list")</script>',
    })

    const { findings } = checkFrame({
      root: board.root,
      project: 'site',
      page: 'home',
      name: 'hero',
    })

    expect(findings.filter(({ rule }) => rule === 'board-route')).toMatchObject(
      [
        {
          frame: 'site/home/hero',
          path: 'site/assets/components/fb-chip.html',
        },
      ],
    )
  })
})

describe('RULES', () => {
  it('lists every rule id the fixture board trips, once', () => {
    const ids = RULES.map((rule) => rule.id)

    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(
      expect.arrayContaining([
        ...FAILING.map(([, rule]) => rule),
        'dot-folder',
      ]),
    )
  })
})
