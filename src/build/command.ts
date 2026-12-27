// wl build: each of its forms has a file of its own, which reads its arguments and answers.
import type { Command } from '../shared/command.js'
import { usageError } from '../shared/errors.js'
import { commit } from './commit.js'
import { finish } from './finish-command.js'
import { remove } from './remove.js'
import { start } from './start.js'
import { USAGE } from './usage.js'
import { answer, note, unreproduced } from './words-command.js'

export const buildCommand: Command = {
  summary: 'Start, finish or commit the build of an approved spec',
  usage: USAGE.split(' | '),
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
