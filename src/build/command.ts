// wl build: each of its forms has a file of its own, which reads its arguments and answers.
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { commit } from './commit.js'
import { finish } from './finish-command.js'
import { REMOVE_USAGE, remove } from './remove.js'
import { start } from './start.js'
import {
  ANSWER_USAGE,
  COMMIT_USAGE,
  FINISH_USAGE,
  NOTE_USAGE,
  SPEC_USAGE,
  START_USAGE,
  UNREPRODUCED_USAGE,
  USAGE,
} from './usage.js'
import { answer, note, unreproduced } from './words-command.js'

export const buildCommand: Command = {
  summary: 'Start, finish or commit the build of an approved spec',
  forms: [
    {
      usage: START_USAGE,
      schemas: ['build-start@1', 'build-update@1'],
      does: 'Check the base, and prepare the branch and the worktree of an approved change.',
      example: 'wl build start clear-dates',
    },
    {
      usage: FINISH_USAGE,
      schemas: ['build-finish@2'],
      does: 'Say whether the change can be committed, or what is missing.',
      example: 'wl build finish clear-dates',
    },
    {
      usage: COMMIT_USAGE,
      schemas: ['build-commit@1'],
      does: 'Commit exactly the files that passed the checks.',
      example: 'wl build commit clear-dates --message "feat(dates): name the month"',
    },
    {
      usage: NOTE_USAGE,
      schemas: ['build-note@1'],
      does: 'Record why a check failed when the fault was of the check itself.',
    },
    {
      usage: ANSWER_USAGE,
      schemas: ['build-answer@1'],
      does: 'Say why the code stays as it is after a finding of the review.',
    },
    {
      name: 'answer --spec',
      usage: SPEC_USAGE,
      schemas: ['build-answer@1'],
      does: 'Send a finding back to the plan, because the spec does not decide it.',
    },
    {
      usage: UNREPRODUCED_USAGE,
      schemas: ['build-unreproduced@1'],
      does: 'End the correction of an error that could not be seen here.',
    },
    {
      usage: REMOVE_USAGE,
      schemas: ['build-remove@1'],
      does: 'Delete files of the change, inside its worktree.',
    },
  ],
  options: {
    limit: 'How many attempts at the checks it has. Without it, the setting limit.',
    'review-rounds': 'How many reviews it can have in all, when a minimum holds it back.',
    'recheck-base': 'Run the checks of the base again, even when they passed on the same files.',
    update: 'Bring the changes of the default branch to a build that has started.',
    settings: 'What to do with settings that nobody committed: commit, use or leave them out.',
    guide: 'The guide that the model reads for this step. Without it, the one of its settings.',
    message: 'The subject of the commit.',
    why: 'Why the change was needed, for the body of the commit.',
    by: 'policy, when a policy that you gave accepts results. Without it, it is you.',
    spec: 'What the spec has to decide.',
    tried: 'What was looked at to see the error.',
    missing: 'What would be needed to see it.',
    keep: 'Only stop tracking them. The files stay on the disk.',
  },
  negative: 'The checks, a criterion or the review did not pass.',
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'finish') return finish(rest, io)
    if (sub === 'commit') return commit(rest, io)
    if (sub === 'note') return note(rest, io)
    if (sub === 'answer') return answer(rest, io)
    if (sub === 'unreproduced') return unreproduced(rest, io)
    if (sub === 'remove') return remove(rest, io)
    throw usageError('Choose start, finish, commit, note, answer, unreproduced or remove.', USAGE)
  },
}
