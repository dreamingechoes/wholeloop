// wl check: run the target repository's checks and print a compact, trustworthy result (#8).
import { checkForBuild, listForBuild, setupCurrentBuild } from '../build/attempts.js'

import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT } from '../shared/errors.js'
import { repositoryRoots } from '../shared/git.js'
import { printJson } from '../shared/output.js'
import { eachMinute } from '../shared/progress.js'
import { requireRoot } from '../shared/root.js'
import { checkOrigin, type Detection } from './detect.js'
import {
  detectOrRefuse,
  formatReport,
  reportJson,
  runRepositoryChecks,
  UNABLE_NEXT,
  unableChecks,
  warnMissingChecks,
} from './report.js'

const USAGE = 'wl check [--list] [--bail] [--timeout <seconds>] [--json] [--for <slug>]'

/** The published source has no value for the other conventions, so each check says its own next to it. */
const listJson = ({ found, source, ...detection }: Detection) => ({
  ...detection,
  source: source === 'convention' ? ('none' as const) : source,
  ...(found
    ? {
        conventions: found.map(({ name, file, convention }) => ({ check: name, file, convention })),
      }
    : {}),
})

export const checkCommand: Command = {
  summary: "Run the repository's own checks and summarise failures",
  forms: [
    {
      usage: USAGE,
      schemas: ['check@2', 'check-list@1'],
      does: 'Run the checks of the repository, and show only what failed.',
      example: 'wl check',
    },
  ],
  options: {
    list: 'Say which checks there are and where they come from. It runs none.',
    bail: 'Stop at the first check that fails.',
    timeout: 'The most that each check can take. Without it, the one of the repository, or 600.',
    for: 'Check that build against its spec too, and record the result. It counts as an attempt.',
  },
  negative: 'A check failed.',
  async run(args, given) {
    // Whoever reads this without a terminal, such as a model, has to know that a slow check goes on.
    const io = { ...given, live: given.live ?? eachMinute(given.err) }
    const { values } = parse(
      args,
      {
        list: { type: 'boolean' },
        bail: { type: 'boolean' },
        timeout: { type: 'string' },
        json: { type: 'boolean' },
        for: { type: 'string' },
      },
      USAGE,
    )
    // Listing runs nothing, so with --for it lists the build's checks and spends no attempt (#247).
    if (values.for && values.list) return listForBuild(values.for, values.json, io)
    if (values.for) return checkForBuild(values.for, values, io)
    const roots = repositoryRoots(io.cwd)
    const root = roots?.main ?? requireRoot(io.cwd)
    const work = roots?.checkout ?? root
    warnMissingChecks(io, root, work)
    if (values.list) {
      const detection = detectOrRefuse(work)
      if (values.json) printJson(io, 'wholeloop/check-list@1', listJson(detection))
      else
        io.out(
          [
            ...detection.checks.map((check) => `${check.name}: ${check.command}`),
            ...(detection.found ? [`From ${checkOrigin(detection)}.`] : []),
          ].join('\n'),
        )
      return EXIT.ok
    }
    // Plain wl check runs where it is called: a build's worktree is checked as it stands.
    if (work !== root) await setupCurrentBuild(io, root, work)
    const report = await runRepositoryChecks(work, values, io)
    if (values.json) printJson(io, 'wholeloop/check@2', reportJson(report))
    else
      io.out(
        [
          formatReport(report),
          ...(unableChecks(report).length ? [`Next: ${UNABLE_NEXT}`] : []),
        ].join('\n'),
      )
    return report.passed ? EXIT.ok : EXIT.negative
  },
}
