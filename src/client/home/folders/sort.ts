import { useState } from 'react'

import { type HomeOrder, NATURAL } from '../sort'

/** Every folder's own order in one record, keyed as `folderKey` reads a folder. */
const KEY = 'frameboard.home.folderSort'

const FIRST: HomeOrder = { by: 'edited', direction: NATURAL.edited }

/** The order a folder's panel shows its members in, Last edited until one is picked. */
export function useFolderSort(
  folder: string,
): [HomeOrder, (next: HomeOrder) => void] {
  const [order, setOrder] = useState(() => readFolderOrder(folder))
  const choose = (next: HomeOrder) => {
    setOrder(next)
    writeFolderOrder(folder, next)
  }
  return [order, choose]
}

export function readFolderOrder(folder: string): HomeOrder {
  const stored = readAll()[folder]
  return isOrder(stored) ? stored : FIRST
}

function writeFolderOrder(folder: string, order: HomeOrder): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [folder]: order }))
  } catch {
    // A browser refusing storage keeps the choice for this visit alone.
  }
}

function readAll(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function isOrder(value: unknown): value is HomeOrder {
  if (typeof value !== 'object' || value === null) return false
  const { by, direction } = value as Record<string, unknown>
  return (
    (by === 'edited' || by === 'created' || by === 'name') &&
    (direction === 'asc' || direction === 'desc')
  )
}
