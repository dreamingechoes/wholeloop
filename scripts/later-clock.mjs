// Moves the clock of a Node.js process 400 days ahead, for scripts/test-later.mjs. It is loaded before
// anything else, so that the program under test and what it starts see the same day.
const AHEAD_MS = 400 * 24 * 60 * 60 * 1000
const Real = Date

globalThis.Date = class Later extends Real {
  constructor(...given) {
    if (given.length) super(...given)
    else super(Real.now() + AHEAD_MS)
  }
  static now() {
    return Real.now() + AHEAD_MS
  }
}
