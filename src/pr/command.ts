// wl pr <slug>: push the build branch and open a draft pull request, only when the person asks
// (#11). gh and git run through execFile with explicit arguments; the body goes through a file.
import type { Command } from '../shared/command.js'
import { START } from './branch.js'
import { pullRequest, STATUS, USAGE } from './open.js'

export const prCommand: Command = {
  summary: 'Open or update a pull request, mark it ready, or read its feedback',
  forms: [
    {
      usage: USAGE,
      schemas: ['pr@1'],
      does: 'Push the committed change and open its pull request, as a draft.',
      example: 'wl pr clear-dates',
    },
    {
      name: '--status',
      usage: STATUS,
      schemas: ['pr-status@1'],
      does: 'Read its checks, its reviews and its comments from the code host.',
      example: 'wl pr clear-dates --status',
    },
    {
      usage: START,
      schemas: ['pr-start@1'],
      does: 'Propose a branch that somebody wrote without wl, after running its checks.',
    },
  ],
  options: {
    status: 'Only read them. It changes nothing.',
    ready: 'Take it out of draft. Without it, the pull request waits for you.',
    by: 'policy, when a policy that you gave marks it ready. Without it, it is you.',
    update: 'Write the description again, with what is recorded now.',
    section: 'Replace one section of the description. It needs --note.',
    note: 'The new text of that section.',
    'no-wait': 'Do not wait for a preview to rehearse the success checks on it.',
    issue: 'The issue that the branch solves.',
    as: 'The name of this work in wl. Without it, one from the branch.',
  },
  negative: 'The checks of the branch did not pass, or it needs its description.',
  run: pullRequest,
}
