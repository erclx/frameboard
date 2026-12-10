import type { StartBoard } from '../main'
import type { OpenResult, StartBridge } from './preload'

declare global {
  interface Window {
    frameboard: StartBridge
  }
}

const bridge = window.frameboard

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error(`The start card has no #${id}`)
  return found as T
}

const lead = element('lead')
const recent = element('recent')
const recentList = element<HTMLUListElement>('recent-list')
const actions = element('actions')
const status = element('status')
const firstLaunch = element('first-launch')
const nameForm = element<HTMLFormElement>('name-form')
const nameFolder = element('name-folder')
const nameInput = element<HTMLInputElement>('board-name')
const nameError = element('name-error')
const nameSubmit = element<HTMLButtonElement>('name-submit')
const newBoard = element<HTMLButtonElement>('new-board')
const openFolder = element<HTMLButtonElement>('open-folder')

/** True while a board opens, so a second click starts no second server. */
let busy = false

/** Marks the pressed control as waiting, returning what puts it back. */
type Mark = () => () => void

/** A button waits with a spinner and a short label in place of its own. */
function waitIn(button: HTMLButtonElement, label: string): Mark {
  return () => {
    const own = [...button.childNodes]
    const spinner = document.createElement('span')
    spinner.className = 'spinner'
    spinner.setAttribute('aria-hidden', 'true')
    button.replaceChildren(spinner, label)
    button.classList.add('busy')
    return () => {
      button.replaceChildren(...own)
      button.classList.remove('busy')
    }
  }
}

/** A recent row waits with its path giving way to Opening, so the row keeps its size. */
function waitInRow(path: HTMLElement): Mark {
  return () => {
    const folder = path.textContent
    path.textContent = 'Opening…'
    return () => {
      path.textContent = folder
    }
  }
}

/** Disables every button on the card while an open waits, returning what enables them again. */
function disableAll(): () => void {
  const enabled = [
    ...document.querySelectorAll<HTMLButtonElement>('.card button'),
  ].filter((button) => !button.disabled)
  for (const button of enabled) button.disabled = true
  return () => {
    for (const button of enabled) button.disabled = false
  }
}

/** Writes the live region, which shows on the card only for a failure the user must read. */
function say(message: string, failed = false): void {
  status.textContent = message
  status.classList.toggle('failed', failed)
}

function row(board: StartBoard): HTMLLIElement {
  const item = document.createElement('li')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'row'
  const dot = document.createElement('span')
  dot.className = board.running ? 'dot live' : 'dot'
  const text = document.createElement('span')
  text.className = 'text'
  const name = document.createElement('b')
  name.textContent = board.name
  const path = document.createElement('span')
  path.className = 'path'
  path.textContent = board.folder
  text.append(name, path)
  // The dot alone would carry the state in color, so the name says it too.
  button.setAttribute(
    'aria-label',
    `${board.name}, ${board.folder}${board.running ? ', running' : ''}`,
  )
  button.append(dot, text)
  button.addEventListener('click', () =>
    run(`Opening ${board.name}`, waitInRow(path), button, () =>
      bridge.openRecent(board.root),
    ),
  )
  item.append(button)
  return item
}

/**
 * Runs one open, marking the pressed control as waiting and telling a screen
 * reader what it waits on, and leaves the card as it was when nothing opened.
 */
async function run(
  waiting: string,
  mark: Mark,
  pressed: HTMLButtonElement,
  open: () => Promise<OpenResult>,
): Promise<void> {
  if (busy) return
  busy = true
  document.body.setAttribute('aria-busy', 'true')
  say(waiting)
  const unmark = mark()
  const enable = disableAll()
  try {
    show(await open())
  } finally {
    unmark()
    enable()
    busy = false
    document.body.removeAttribute('aria-busy')
    // Disabling the pressed control dropped its focus, so it takes it back.
    if (document.activeElement === document.body) pressed.focus()
  }
}

function show(result: OpenResult): void {
  if (result.ok) return
  if (result.reason === 'cancelled') return say('')
  if (result.reason === 'failed') return say(result.message, true)
  say('')
  askName(result.folder)
}

function askName(folder: string): void {
  nameFolder.textContent = folder
  nameForm.dataset.folder = folder
  clearNameError()
  nameForm.hidden = false
  actions.hidden = true
  nameInput.focus()
  nameInput.select()
}

function closeName(): void {
  nameForm.hidden = true
  actions.hidden = false
  newBoard.focus()
}

function clearNameError(): void {
  nameError.hidden = true
  nameError.textContent = ''
  nameInput.removeAttribute('aria-invalid')
}

nameForm.addEventListener('submit', (event) => {
  event.preventDefault()
  const name = nameInput.value.trim()
  if (name === '') {
    nameError.textContent = 'Enter a folder name'
    nameError.hidden = false
    nameInput.setAttribute('aria-invalid', 'true')
    nameInput.focus()
    return
  }
  const folder = nameForm.dataset.folder ?? ''
  void run(
    `Creating ${name}`,
    waitIn(nameSubmit, 'Creating…'),
    nameSubmit,
    () => bridge.openNamed(folder, name),
  )
})

nameInput.addEventListener('input', () => {
  if (nameInput.getAttribute('aria-invalid') === 'true') clearNameError()
})

nameForm.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeName()
})

element('name-cancel').addEventListener('click', closeName)

newBoard.addEventListener('click', () =>
  run(
    'Choosing a folder for the new board',
    waitIn(newBoard, 'Choosing…'),
    newBoard,
    () => bridge.newBoard(),
  ),
)

openFolder.addEventListener('click', () =>
  run('Choosing a folder', waitIn(openFolder, 'Choosing…'), openFolder, () =>
    bridge.openFolder(),
  ),
)

async function render(): Promise<void> {
  const [boards, first] = await Promise.all([
    bridge.recentBoards(),
    bridge.firstLaunch(),
  ])
  recentList.replaceChildren(...boards.map(row))
  recent.hidden = boards.length === 0
  lead.hidden = boards.length > 0
  firstLaunch.hidden = !first
  // A folder handed over from the menu's Open folder asks for its board folder name here.
  const populated = new URLSearchParams(location.search).get('populated')
  if (populated) askName(populated)
}

void render()
