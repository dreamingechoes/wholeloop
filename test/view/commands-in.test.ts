// The sentences are the ones that wl records with a stop, so each command can be copied by itself.
import { expect, it } from 'vitest'
import { commandsIn } from '../../src/view/commands-in.js'

it.each<[string, string[]]>([
  ['wl run trim-names --reply "<answer>"', ['wl run trim-names --reply "<answer>"']],
  [
    'Say what to do under this spec with wl run trim-names --reply "<answer>". Or change the spec, run wl plan check trim-names and wl plan approve trim-names, and resume.',
    [
      'wl run trim-names --reply "<answer>"',
      'wl plan check trim-names',
      'wl plan approve trim-names',
    ],
  ],
  [
    'Look at it with wl review show ab12. Then choose one: wl run trim-names --review-rounds 2; wl review accept trim-names --note "<why>".',
    [
      'wl review show ab12',
      'wl run trim-names --review-rounds 2',
      'wl review accept trim-names --note "<why>"',
    ],
  ],
  [
    `wl confirm trim-names 'It says "Untitled" in $HOME' --note "<what you saw>" (with --not-met when it is not)`,
    [`wl confirm trim-names 'It says "Untitled" in $HOME' --note "<what you saw>"`],
  ],
  ['Review wl policy show and the run cost.', ['wl policy show']],
  ['Look at it, or go on with wl factory start.', ['wl factory start']],
  ['wl build start trim-names --update', ['wl build start trim-names --update']],
  ['check that no wl run or wl factory is working here, then remove /tmp/a.', []],
  [
    'wl build start trim-names --review-rounds 5  gives it more rounds; wl drop trim-names "<why>"  drops the work',
    ['wl build start trim-names --review-rounds 5', 'wl drop trim-names "<why>"'],
  ],
  ['Review the recorded work.', []],
  ['Install it with wlroots.', []],
])('finds the commands of %s', (text, commands) => {
  expect(commandsIn(text)).toEqual(commands)
})
