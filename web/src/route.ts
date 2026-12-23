// The path the view is on through the worlds, by scroll index: world(k) is the world k worlds along
// it (negative: zoomed out past where it began) and exit(k) the opening of world(k) it dives
// through. Past what has been visited it follows each world's portal onwards and each world's way
// in backwards, so it never ends either way; choosing a door branches it there.
import type { World } from './worlds.ts'

export interface Route {
  world(k: number): number
  exit(k: number): number
  /**
   * How world j is reached from world(k), while world(at) is on screen: its index on the path, and the
   * opening of world(k) to branch off through (`through`, if that very one was chosen; -1 if it is on
   * the path already). Null when nothing leads there without changing the path under the view.
   */
  way(k: number, j: number, through: number, at: number): { k: number; exit: number } | null
  /** From world(k), dive through exit e: whatever lay beyond on the old path is forgotten. */
  branch(k: number, e: number): void
  /** Starts the path afresh with world i (a warp), while world(at) is on screen; returns its index. */
  restart(at: number, i: number): number
}

export function createRoute(worlds: World[], start: number): Route {
  let lo = 0 // the index of path[0]
  let path = [start]
  let exits: number[] = [] // exits[j]: the exit from path[j] to path[j + 1]

  function reach(k: number) {
    while (k < lo) {
      const [i, e] = worlds[path[0]].parent
      path.unshift(i)
      exits.unshift(e)
      lo--
    }
    while (k >= lo + path.length) {
      const j = path.length - 1, e = exits[j] ?? 0
      exits[j] = e
      path.push(worlds[path[j]].exits[e].to)
    }
  }

  function world(k: number) {
    reach(k)
    return path[k - lo]
  }

  return {
    world,
    exit(k) {
      reach(k)
      reach(k + 1)
      return exits[k - lo]
    },
    way(k, j, through, at) {
      if (through >= 0) return { k: k + 1, exit: through }
      for (const i of [k, k - 1, k + 1, at]) if (world(i) === j) return { k: i, exit: -1 }
      const exit = k < at ? -1 : worlds[world(k)].exits.findIndex((x) => x.to === j)
      return exit < 0 ? null : { k: k + 1, exit }
    },
    branch(k, e) {
      const to = worlds[world(k)].exits[e].to, j = k - lo
      if (exits[j] === e && path.length > j + 1) return
      path.splice(j + 1, Infinity, to)
      exits.splice(j, Infinity, e)
    },
    restart(at, i) {
      lo = at + 3 // past the indices around the view, whose worlds differ, by an odd step, so the chord changes banks (see sound.ts)
      path = [i]
      exits = []
      return lo
    },
  }
}
