// wl release <slug>: record that the build's pull request was merged, and write release notes from
// what wl recorded (#89). It reads the merge; it never merges, tags or deploys anything (#88).
import type { Command } from '../shared/command.js'
import { release, USAGE } from './release.js'

export const releaseCommand: Command = {
  summary: 'Record a merge, and write the release notes of the change',
  forms: [
    {
      usage: USAGE,
      schemas: ['release@1', 'outside-release@1'],
      does: 'Read the merge from the code host, and write what changed for whoever uses it.',
      example: 'wl release clear-dates',
    },
  ],
  negative: 'It is not merged yet.',
  run: release,
}
