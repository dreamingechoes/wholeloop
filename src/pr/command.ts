// wl pr <slug>: push the build branch and open a draft pull request, only when the person asks
// (#11). gh and git run through execFile with explicit arguments; the body goes through a file.
import type { Command } from '../shared/command.js'
import { START } from './branch.js'
import { pullRequest, STATUS, USAGE } from './open.js'

export const prCommand: Command = {
  summary: 'Open or update a pull request, mark it ready, or read its feedback',
  usage: [USAGE, STATUS, START],
  run: pullRequest,
}
