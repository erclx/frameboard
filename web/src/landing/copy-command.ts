const RESET_MS = 2000
const COPY_LABEL = 'Copy the command'

/**
 * Copies the command in each `[data-copy]` block from its button or a press on
 * it, `data-state` picking the icon. The button ships hidden, so a page with no
 * scripts shows plain text and no dead control.
 */
export function wireCopyCommands(root: ParentNode = document): void {
  for (const block of root.querySelectorAll<HTMLElement>('[data-copy]')) {
    const code = block.querySelector('code')
    const command = code?.textContent?.trim() ?? ''
    const button = block.querySelector('button')
    const key = block.querySelector<HTMLElement>('[data-copy-key]')
    const status = block.querySelector<HTMLElement>('[role="status"]')
    if (!code || !button || !command) continue

    const show = (state: 'ready' | 'copied' | 'manual'): void => {
      const press = state === 'manual' ? manualKey() : ''
      block.dataset.state = state
      button.setAttribute(
        'aria-label',
        state === 'copied' ? 'Copied' : press || COPY_LABEL,
      )
      if (key) key.textContent = press
      if (status) {
        status.textContent = state === 'copied' ? 'Command copied' : ''
      }
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    let selectedBefore = ''
    block.addEventListener('pointerdown', () => {
      selectedBefore = selectionIn(block)
    })
    block.addEventListener('click', async (event) => {
      const selected = selectionIn(block)
      const selecting = selected !== '' && selected !== selectedBefore
      if (selecting && !pressed(button, event)) return
      try {
        await navigator.clipboard.writeText(command)
        show('copied')
      } catch {
        window.getSelection()?.selectAllChildren(code)
        show('manual')
      }
      clearTimeout(timer)
      timer = setTimeout(() => show('ready'), RESET_MS)
    })

    button.hidden = false
    show('ready')
  }
}

function pressed(button: HTMLElement, event: Event): boolean {
  return event.target instanceof Node && button.contains(event.target)
}

/** The text selected here, which a press compares to tell a drag from a click. */
function selectionIn(block: HTMLElement): string {
  const selection = window.getSelection()
  if (!selection || !block.contains(selection.anchorNode)) return ''
  return selection.toString()
}

function manualKey(): string {
  return /mac/i.test(navigator.platform) ? 'Press Cmd+C' : 'Press Ctrl+C'
}
