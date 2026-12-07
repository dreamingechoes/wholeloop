// wl lessons: recurring patterns across the recorded runs of this repository, or of every one
// with --all (#91). It reads the store and changes nothing.
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { repoRoot } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { listRuns } from '../state/runs.js'
import { findLessons, formatLessons, LOOKED_FOR, lessonCounts } from './lessons.js'

const USAGE = 'wl lessons [--all] [--json]'

export const lessonsCommand: Command = {
  summary: 'Find recurring patterns across recorded runs, with their evidence',
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(args, { all: { type: 'boolean' }, json: { type: 'boolean' } }, USAGE)
    const root = repoRoot(io.cwd)
    // Outside a repository there is no current one, so every repository is read, as wl status does.
    const all = values.all === true || root === null
    const runs = listRuns(storeRoot(io.env), all || !root ? {} : { repo: root })
    const lessons = findLessons(runs)
    const counts = lessonCounts(runs)
    if (values.json)
      printJson(io, 'wholeloop/lessons@1', {
        scope: all ? 'all' : 'repository',
        ...counts,
        lookedFor: Object.keys(LOOKED_FOR),
        lessons,
      })
    else
      io.out(formatLessons(lessons, counts, all ? 'across every repository' : 'in this repository'))
    return EXIT.ok
  },
}
