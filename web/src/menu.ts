// The index: every world in one list, opened from the corner. A native modal dialog, so focus stays
// inside it, Escape closes it and the page behind is inert.
export function createMenu(dialog: HTMLDialogElement, opener: HTMLElement, current: () => number, go: (world: number) => void) {
  const entries = [...dialog.querySelectorAll<HTMLButtonElement>('[data-world]')]
  opener.addEventListener('click', () => {
    const at = current()
    entries.forEach((b, i) => b.toggleAttribute('aria-current', i === at))
    dialog.showModal()
    entries[at]?.focus()
  })
  dialog.addEventListener('click', (e) => {
    const target = e.target as Element
    const entry = target.closest<HTMLElement>('[data-world]')
    if (entry) {
      dialog.close()
      go(Number(entry.dataset.world))
    } else if (target === dialog || target.closest('.close')) dialog.close() // the space around the list, or Close
  })
}
