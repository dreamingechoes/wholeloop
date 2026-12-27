// wl lessons: recurring patterns across the recorded runs of this repository, or of every one
// with --all (#91). It reads the store and changes nothing.

import { skillInvoker } from '../agent/skill.js'
import { loadRun } from '../build/context.js'
import { difficultyRows, levelProposals, proposalLines } from '../cost/difficulty.js'
import { currentChoices } from '../run/clients.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { mainRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { storeRoot } from '../state/location.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun } from '../state/store.js'
import { adoptedLines, followLessons } from './adopted.js'
import { withLessonFiles } from './lesson-file.js'
import { formatLessons, LOOKED_FOR, lessonCounts } from './lessons.js'

const USAGE = 'wl lessons [--all] [--json]'
const RETIRE_USAGE = 'wl lessons --retire <build> --note "<why>" [--json]'

/**
 * Records the person's word that a build's notes no longer apply (#259): they described a
 * workaround for something since fixed, and a later plan was following them as guidance.
 */
function retire(slug: string, reason: string | undefined, json: boolean, io: Io): number {
  const why = reason?.trim()
  if (!why) throw usageError('Say why the notes no longer apply with --note "<why>".', RETIRE_USAGE)
  const { root, store, run } = loadRun(io, slug, RETIRE_USAGE, {
    allowDropped: true,
    allowOutside: true,
  })
  if (!run.notes.length)
    throw new CliError(
      `${slug} has no build notes to retire.`,
      EXIT.refused,
      'wl lessons lists the builds whose notes it repeats.',
    )
  if (run.notesRetired === undefined)
    appendEvent(store, run.id, root, { type: 'notes.retired', reason: why })
  const recorded = run.notesRetired ?? why
  if (json)
    printJson(io, 'wholeloop/lessons-retire@1', {
      run: run.id,
      slug,
      notes: run.notes,
      reason: recorded,
    })
  else
    io.out(
      `Retired ${run.notes.length} ${run.notes.length === 1 ? 'note' : 'notes'} of ${slug}: ${recorded}. Lessons no longer repeat them.`,
    )
  return EXIT.ok
}

export const lessonsCommand: Command = {
  summary: 'Find recurring patterns across recorded runs, with their evidence',
  forms: [
    {
      usage: USAGE,
      schemas: ['lessons@1'],
      does: 'Say what has happened in several pieces of work, and what to do about it.',
      example: 'wl lessons',
    },
    {
      name: '--retire',
      usage: RETIRE_USAGE,
      schemas: ['lessons-retire@1'],
      does: 'Stop repeating the notes of a build, because what they describe is corrected.',
    },
  ],
  options: {
    all: 'Look at every repository, and not only at this one.',
    retire: 'The build with those notes.',
    note: 'Why they no longer apply.',
  },
  async run(args, io) {
    const { values } = parse(
      args,
      {
        all: { type: 'boolean' },
        retire: { type: 'string' },
        note: { type: 'string' },
        json: { type: 'boolean' },
      },
      USAGE,
    )
    if (values.retire !== undefined) {
      if (values.all)
        throw usageError('Retire the notes of one build, without --all.', RETIRE_USAGE)
      return retire(values.retire, values.note, values.json === true, io)
    }
    if (values.note !== undefined)
      throw usageError('--note goes with --retire <build>.', RETIRE_USAGE)
    const root = mainRoot(io.cwd)
    // Outside a repository there is no current one, so every repository is read, as wl status does.
    const all = values.all === true || root === null
    const runs = listRuns(storeRoot(io.env), all || !root ? {} : { repo: root })
    // With --all, an adoption is followed in its own repository, but it hides its pattern from
    // the whole report: the person adopted it, and a recurrence elsewhere is shown once it recurs.
    const { current, adopted } = followLessons(runs)
    const lessons = all || !root ? current : withLessonFiles(root, io.env, current)
    const counts = lessonCounts(runs)
    const store = storeRoot(io.env)
    const levels = levelProposals(
      difficultyRows(runs.map((run) => ({ run, events: readRun(store, run.id) }))),
      currentChoices(all ? null : root, store, io.env),
    )
    if (values.json)
      printJson(io, 'wholeloop/lessons@1', {
        scope: all ? 'all' : 'repository',
        ...counts,
        lookedFor: Object.keys(LOOKED_FOR),
        lessons,
        adopted,
        retired: runs
          .filter((run) => run.notesRetired !== undefined)
          .map((run) => ({ slug: run.slug, notes: run.notes, reason: run.notesRetired })),
        ...(levels.length ? { difficulty: levels } : {}),
      })
    else
      io.out(
        [
          formatLessons(
            lessons,
            counts,
            all ? 'across every repository' : 'in this repository',
            adoptedLines(adopted, skillInvoker(io.env, root)),
          ),
          ...(levels.length ? ['Models by difficulty:', ...proposalLines(levels)] : []),
        ].join('\n'),
      )
    return EXIT.ok
  },
}
