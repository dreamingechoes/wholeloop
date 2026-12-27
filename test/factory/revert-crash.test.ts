// Opening the draft that takes a merge back is several steps outside, and wl can end after any (#705).
import { it } from 'vitest'
import { type Moment, takenBackOnce } from './revert-crash-fixture.js'

it.concurrent.each<[string, Moment]>([
  ['its branch was pushed', 'push'],
  ['its draft was going to be opened', ['before', 'pr create']],
  ['its draft was opened', ['after', 'pr create']],
  ['its draft was going to be marked ready', ['before', 'pr ready']],
])('takes a merge back once when wl ends after %s', (_when, moment) => takenBackOnce(moment))
