// The days of an invented project go by at once (#688). Every wl of a trial starts with this module, so
// the step of a flag that lasts a day does not last one here. The clock of the machine stays as it is.
import { readFileSync } from 'node:fs'

const ahead = Number(readFileSync(new URL('./ahead', import.meta.url), 'utf8'))
const Real = Date

globalThis.Date = class extends Real {
  constructor(...given) {
    if (given.length) super(...given)
    else super(Real.now() + ahead)
  }
  static now() {
    return Real.now() + ahead
  }
}
