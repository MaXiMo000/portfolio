// The index: every world in one list, pocket worlds beside their hosts, opened from the corner. A
// native modal dialog, so focus stays inside it, Escape closes it and the page behind is inert.
export function createMenu(dialog: HTMLDialogElement, opener: HTMLElement, current: () => number, go: (world: number) => void) {
  const entries = [...dialog.querySelectorAll<HTMLButtonElement>('[data-world]')]
  opener.addEventListener('click', () => {
    const at = current()
    const here = entries.find((b) => Number(b.dataset.world) === at)
    for (const b of entries) b.removeAttribute('aria-current')
    here?.setAttribute('aria-current', 'location')
    dialog.showModal()
    here?.focus()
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
