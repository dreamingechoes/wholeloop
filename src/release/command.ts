// wl release <slug>: record that the build's pull request was merged, and write release notes from
// what wl recorded (#89). It reads the merge; it never merges, tags or deploys anything (#88).
import type { Command } from '../shared/command.js'
import { release, USAGE } from './release.js'

export const releaseCommand: Command = {
  summary: 'Record a merge, and write the release notes of the change',
  usage: [USAGE],
  run: release,
}
