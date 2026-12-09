// wl lessons: recurring patterns across the recorded runs of this repository, or of every one
// with --all (#91). It reads the store and changes nothing.
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { mainRoot } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { listRuns } from '../state/runs.js'
import { adoptedLines, followLessons } from './adopted.js'
import { formatLessons, LOOKED_FOR, lessonCounts } from './lessons.js'

const USAGE = 'wl lessons [--all] [--json]'

export const lessonsCommand: Command = {
  summary: 'Find recurring patterns across recorded runs, with their evidence',
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(args, { all: { type: 'boolean' }, json: { type: 'boolean' } }, USAGE)
    const root = mainRoot(io.cwd)
    // Outside a repository there is no current one, so every repository is read, as wl status does.
    const all = values.all === true || root === null
    const runs = listRuns(storeRoot(io.env), all || !root ? {} : { repo: root })
    // With --all, an adoption is followed in its own repository, but it hides its pattern from
    // the whole report: the person adopted it, and a recurrence elsewhere is shown once it recurs.
    const { current: lessons, adopted } = followLessons(runs)
    const counts = lessonCounts(runs)
    if (values.json)
      printJson(io, 'wholeloop/lessons@1', {
        scope: all ? 'all' : 'repository',
        ...counts,
        lookedFor: Object.keys(LOOKED_FOR),
        lessons,
        adopted,
      })
    else
      io.out(
        formatLessons(
          lessons,
          counts,
          all ? 'across every repository' : 'in this repository',
          adoptedLines(adopted, skillInvoker(io.env, root)),
        ),
      )
    return EXIT.ok
  },
}
