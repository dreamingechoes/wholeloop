// What the code host shows of a pull request, against what was asked of it (#690).
import { expect, it } from 'vitest'
import { judgePull } from '../../src/seen/record.js'

const head = 'a'.repeat(40)
const open = { state: 'OPEN', isDraft: true, headRefOid: head }
const draft = { action: 'draft', draft: true, head } as const
const ready = { action: 'ready', draft: false, head } as const

it.each([
  ['a draft', open, draft, undefined],
  ['one that is ready', { ...open, isDraft: false }, ready, undefined],
  // Somebody was faster, and had what was asked in front of them.
  ['one that was merged', { ...open, state: 'MERGED' }, ready, undefined],
  ['a host that names no drafts', { state: 'OPEN', headRefOid: head }, draft, undefined],
  ['one that is not a draft', { ...open, isDraft: false }, draft, 'it is ready for review'],
  ['one that stayed a draft', open, ready, 'it is a draft'],
  ['one that was closed', { ...open, state: 'CLOSED' }, draft, 'it is closed'],
  [
    'another commit',
    { ...open, headRefOid: 'b'.repeat(40) },
    draft,
    'it shows the commit bbbbbbb, and not aaaaaaa',
  ],
] as const)('judges %s', (_, pull, asked, found) => {
  expect(judgePull(pull, asked)).toMatchObject(
    found ? { result: 'different', found } : { result: 'seen' },
  )
})
