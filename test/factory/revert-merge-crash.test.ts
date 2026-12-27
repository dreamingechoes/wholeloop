// Merging the draft that takes a change back can be cut short too, and it still happens once (#705).
import { it } from 'vitest'
import { type Moment, takenBackOnce } from './revert-crash-fixture.js'

it.concurrent.each<[string, Moment]>([
  ['its draft was marked ready', ['after', 'pr ready']],
  ['its merge was written down', ['before', '/pulls/[0-9]+/merge']],
  ['its merge was done', ['after', '/pulls/[0-9]+/merge']],
])('takes a merge back once when wl ends after %s', (_when, moment) => takenBackOnce(moment))
