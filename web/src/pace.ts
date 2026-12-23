// Keeps the view smooth on a screen that cannot keep up: the worlds are drawn with fewer pixels, as few
// as that takes while the view moves, when it shows least, and at rest; and if the fewest are still too
// many, more plainly. After a while at rest without trouble it tries with more again.
const RUN = 8 // frames in a row, whose average tells how fast the screen can be
const FORGET = 1.01 // the fastest run counts as so much slower with every later one: a screen may slow down for good (to save power, say)
const LATE = 1.35 // a frame is late after so many times that, or so many sixtieths of a second if it is faster
const OFTEN = 0.3 // the share of late frames that shows it cannot keep up; a few always come late, as the next worlds are painted
const SHARES = [1, 0.8, 0.64] // of the canvas's pixels, across and down, that are drawn
const EASE = 8 // how fast that changes, 1/s
const CALM = 8 // counts in a row at rest without many late frames before it tries with more, and twice as many once that was too much

/** Counts the frames of the page's loop. */
export function createPace() {
  // for each: how far down SHARES it is, and how many frames have been counted since, how many of them late, and how many tell
  const moving = { step: 0, frames: 0, late: 0, of: 20 }, resting = { step: 0, frames: 0, late: 0, of: 90 }
  let best = Infinity, run = 0, ran = 0 // seconds a frame takes in the fastest run so far, and the frames of this run and their time
  let calm = 0, wait = CALM, tried = false // the counts without trouble, how many it takes, and whether it has tried with more since the last trouble
  let share = 1
  const pace = {
    /** Whether even the fewest pixels are too many. */
    light: false,

    /**
     * Follows a frame that came dt seconds after the last, while the view moves or rests; it counts
     * once the worlds are shown. Returns the share of the canvas's pixels across to draw it with.
     */
    frame(dt: number, moves: boolean, counts: boolean) {
      ran += dt
      if (++run === RUN) {
        best = Math.min(best * FORGET, ran / RUN)
        run = ran = 0
      }
      const at = moves ? moving : resting, to = SHARES[moves ? Math.max(moving.step, resting.step) : resting.step] // moving never takes less than resting
      if (share !== to) { // on its way there; what these frames take tells nothing
        share += (to - share) * Math.min(1, dt * EASE)
        if (Math.abs(to - share) < 0.01) share = to
      } else if (counts) {
        if (dt > LATE * Math.max(best, 1 / 60)) at.late++
        if (++at.frames === at.of) {
          if (at.late > OFTEN * at.of) {
            if (at.step < SHARES.length - 1) at.step++
            else pace.light = true
            if (tried) wait *= 2
            calm = 0
            tried = false
          } else if (!moves && (pace.light || resting.step || moving.step) && ++calm === wait) {
            if (pace.light) pace.light = false
            else (resting.step ? resting : moving).step--
            calm = 0
            tried = true
          }
          at.frames = at.late = 0
        }
      }
      return share
    },
  }
  return pace
}
