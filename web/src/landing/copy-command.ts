const RESET_MS = 2000
const COPY_LABEL = 'Copy the command'

/**
 * Turns each `[data-copy]` block into a control that copies the command it
 * holds, from its button or a press anywhere on it. `data-state` tells the
 * stylesheet which icon the button shows. The button ships hidden, so with
 * scripts off the command stays plain, selectable text and no dead control shows.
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
    block.addEventListener('click', async (event) => {
      if (!pressed(button, event) && holdsSelection(block)) return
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

/** Whether a drag or a long press just selected text here, which a copy would lose. */
function holdsSelection(block: HTMLElement): boolean {
  const selection = window.getSelection()
  return (
    selection !== null &&
    !selection.isCollapsed &&
    block.contains(selection.anchorNode)
  )
}

function manualKey(): string {
  return /mac/i.test(navigator.platform) ? 'Press Cmd+C' : 'Press Ctrl+C'
}
