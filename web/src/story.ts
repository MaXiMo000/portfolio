// The case-study dialog: a project's problem, how it works, its numbers and stack, over its world.
// Moving to the next or previous case study dives to that world behind the dialog.
import { caseHTML } from './markup.ts'
import type { World } from './worlds.ts'

export function createStories(dialog: HTMLDialogElement, panels: HTMLElement, worlds: World[], go: (world: number) => void) {
  const order = worlds.flatMap((w, i) => (w.panel.story ? [i] : []))
  const step = (i: number, d: number) => order[(order.indexOf(i) + d + order.length) % order.length]
  let shown = -1

  function show(i: number, focus: string) {
    shown = i
    dialog.innerHTML = caseHTML(worlds, i, step(i, -1), step(i, 1))
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLElement>(focus)?.focus()
    dialog.scrollTop = 0
  }

  panels.addEventListener('click', (e) => {
    const more = (e.target as Element).closest<HTMLElement>('.more')
    if (more) show(Number(more.dataset.story), '.close')
  })
  dialog.addEventListener('close', () => panels.querySelector<HTMLElement>(`.more[data-story="${shown}"]`)?.focus()) // the button that opened it may be in a world left since
  dialog.addEventListener('click', (e) => {
    const target = e.target as Element
    const to = target.closest<HTMLElement>('[data-world]')
    if (to) {
      const j = Number(to.dataset.world)
      go(j)
      show(j, to === to.parentElement!.lastElementChild ? '.case-foot :last-child' : '.case-foot :first-child')
    } else if (target === dialog || target.closest('.close')) dialog.close()
  })
}
