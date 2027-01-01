// Moves the clock of a Node.js process 400 days ahead, for scripts/test-later.mjs. It is loaded before
// anything else, so that the program under test and what it starts see the same day.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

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

// Git can restore a modification date, so the build compares its events with the kernel's
// change time. Move the observation by the same amount, preserving the real order and precision.
const inspect = fs.lstatSync
fs.lstatSync = (...args) => {
  const stat = inspect(...args)
  if (stat && typeof stat.ctimeMs === 'number') stat.ctimeMs += AHEAD_MS
  return stat
}
syncBuiltinESMExports()
