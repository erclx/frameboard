import { LucideProvider } from 'lucide-react'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { TooltipProvider } from '@/client/components/ui/tooltip'
import { HomeHeader } from '@/client/home/header'
import { HomeLoading } from '@/client/home/loading'
import { BoardRail } from '@/client/home/rail/rail'
import type { HomeSort } from '@/client/home/sort'
import type { RecentBoard } from '@/client/servers/servers'

import { MARKS, ROW_STATES, type ShellPiece, SORTS, token } from './fill'
import { ICON_STROKE, SHELL_BOX } from './frame'

/** One board per row state, named by tokens, so each row the rail draws is a prototype the fill names. */
const PROTOTYPES: RecentBoard[] = ROW_STATES.map((state) => ({
  root: `/${state}`,
  name: token('name'),
  folder: token('folder'),
  running: state === 'self' || state === 'running',
  self: state === 'self',
  missing: state === 'missing',
}))

/**
 * The loading home's pieces as `<template>` elements for `fill.ts`, drawn from
 * its components with each read handed in, and split in `doc`, jsdom at build.
 */
export function renderShell(doc: Document): string {
  return Object.entries(shellPieces(doc))
    .map(([name, html]) => `<template data-shell="${name}">${html}</template>`)
    .join('')
}

export function shellPieces(doc: Document): Record<ShellPiece, string> {
  const pieces: Partial<Record<ShellPiece, string>> = {}

  const frame = parse(
    doc,
    <div className={SHELL_BOX}>
      <HomeLoading
        rail={false}
        layout="grid"
        count={1}
        order={order('edited')}
      />
    </div>,
  )
  pieces['slot-grid'] = takePlaceholder(frame)
  markSort(frame)
  enableThemeToggle(frame)
  pieces.frame = frame.innerHTML

  const list = parse(doc, <HomeLoading rail={false} layout="list" count={1} />)
  pieces['slot-list'] = takePlaceholder(list)
  pieces['block-list'] = found(list, `[${MARKS.block}]`).outerHTML

  for (const by of SORTS) {
    const drawn = parse(
      doc,
      <HomeLoading rail={false} count={0} order={order(by)} />,
    )
    pieces[`sort-${by}`] = found(drawn, 'main button').textContent ?? ''
  }

  const header = found(parse(doc, <HomeHeader hasProjects rail />), 'header')
  found(header, '[data-board-name]').textContent = token('board')
  enableThemeToggle(header)
  const title = found(header, ':scope > :first-child')
  // The fill swaps the title alone, so the rest of the two headers must match.
  const swapped = found(frame, 'header').cloneNode(true) as Element
  swapped.firstElementChild?.replaceWith(title.cloneNode(true))
  if (withoutIds(swapped.outerHTML) !== withoutIds(header.outerHTML)) {
    throw new Error(
      'The rail header differs from the wordmark one past its title',
    )
  }
  pieces['title-rail'] = title.outerHTML

  for (const collapsed of [false, true]) {
    const rail = parse(
      doc,
      <BoardRail boards={PROTOTYPES} collapsed={collapsed} />,
    )
    const [full, strip] = rail.querySelectorAll('nav')
    const rows = found(full, 'ul')
    const initials = found(strip, 'ul')
    ROW_STATES.forEach((state, at) => {
      const row = rows.children[at]
      const initial = initials.children[at]
      const letters = initial?.querySelector('button')?.firstChild
      if (!row || letters?.nodeType !== doc.TEXT_NODE) {
        throw new Error(`The rail drew no ${state} row the shell can copy`)
      }
      letters.textContent = token('initials')
      pieces[`row-${state}`] = row.outerHTML
      pieces[`initial-${state}`] = initial?.outerHTML ?? ''
    })
    rows.replaceChildren()
    rows.setAttribute(MARKS.rows, 'rail')
    initials.replaceChildren()
    initials.setAttribute(MARKS.rows, 'strip')
    pieces[collapsed ? 'rail-strip' : 'rail-rail'] = rail.innerHTML
  }

  const lone = parse(doc, <BoardRail boards={[]} collapsed={false} />)
  pieces.hint = found(lone, 'nav > ul + p').outerHTML

  return pieces as Record<ShellPiece, string>
}

/** Markup with each id React's `useId` made blanked, since two renders number them apart. */
function withoutIds(html: string): string {
  return html.replaceAll(/_R_\w+_/g, '_R_')
}

function order(by: HomeSort) {
  return { by, direction: 'desc' } as const
}

/** The markup a component draws, under the providers the app draws it in. */
function parse(doc: Document, node: ReactNode): HTMLElement {
  const box = doc.createElement('div')
  box.innerHTML = renderToStaticMarkup(
    <LucideProvider strokeWidth={ICON_STROKE}>
      <TooltipProvider delay={500}>{node}</TooltipProvider>
    </LucideProvider>,
  )
  return box
}

/** Takes the one placeholder out, marking where it sat and the grid or list around it. */
function takePlaceholder(drawn: HTMLElement): string {
  const placeholder = found(drawn, '[data-placeholder]')
  const slots = placeholder.parentElement
  const block = drawn.querySelector('main')?.children[1]
  if (!slots || !block?.contains(slots)) {
    throw new Error(
      'The loading home drew its placeholders outside its grid or list',
    )
  }
  slots.setAttribute(MARKS.slots, '')
  block.setAttribute(MARKS.block, '')
  placeholder.remove()
  return placeholder.outerHTML
}

/**
 * Draws the theme toggle live, as `main.tsx` registers it before React's first
 * frame, which a server render reads the action registry too early to see.
 */
function enableThemeToggle(drawn: Element): void {
  found(drawn, 'header > button[aria-label="Theme"]').removeAttribute(
    'aria-disabled',
  )
}

/** Swaps the sort's label for its token, so one frame names every order. */
function markSort(drawn: HTMLElement): void {
  const sort = found(drawn, 'main button')
  const labels = [...sort.childNodes].filter(
    (node) => node.nodeType !== node.ELEMENT_NODE,
  )
  const [label] = labels
  if (labels.length !== 1 || !label) {
    throw new Error('The loading sort drew its label as more than one text')
  }
  label.textContent = token('sort')
}

function found(node: ParentNode | undefined, selector: string): Element {
  const each = node?.querySelectorAll(selector) ?? []
  if (each.length !== 1 || !each[0]) {
    throw new Error(
      `The loading home drew ${each.length} of ${selector}, not one`,
    )
  }
  return each[0]
}
