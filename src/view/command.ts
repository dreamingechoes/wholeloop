// wl view: all the work of every project at once, as a page or as one object (#600, #601). It works
// from any folder.
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { during } from '../cli/progress.js'
import { openInBrowser } from '../shared/browser.js'
import { mainRoot } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { amount, clock } from './page/model.js'
import { readView } from './read.js'
import type { ViewReport } from './report.js'
import { writePage } from './write.js'

const USAGE = 'wl view [<slug>] [--no-open]'
const JSON_USAGE = 'wl view --json'

export function needsLine({ needs, projects, readAt }: ViewReport): string {
  const where = projects.filter(({ needs }) => needs).length
  return `${needs ? `${amount(needs, 'thing needs', 'things need')} you in ${amount(where, 'project')}` : 'Nothing needs you'}. Read at ${clock(readAt)}.`
}

/** The work with that name. Two projects can use the same one, and the one of this folder wins. */
function named({ work, projects }: ViewReport, slug: string, io: Io): string {
  const all = work.filter((item) => item.slug === slug)
  const root = all.length > 1 ? mainRoot(io.cwd) : null
  const here = projects.find(({ path }) => path === root)?.name
  const found = all.find(({ project }) => project === here) ?? all[0]
  if (!found)
    throw new CliError(
      `No work is named ${slug}.`,
      EXIT.refused,
      'check the name with wl status --all, or run wl view to see all the work.',
    )
  return found.run
}

export const viewCommand: Command = {
  summary: 'See all the work of every project in a page',
  usage: [USAGE, JSON_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { json: { type: 'boolean' }, 'no-open': { type: 'boolean' } },
      [USAGE, JSON_USAGE].join(' | '),
      true,
    )
    const [slug, ...more] = positionals
    if (more.length) throw usageError('Name one piece of work.', USAGE)
    if (values.json && (slug || values['no-open']))
      throw usageError('--json prints all the work and opens nothing.', JSON_USAGE)
    const now = io.clock?.now() ?? Date.now()
    const report = await during(io.live, 'reading the work of every project', () =>
      readView(io.env, now),
    )
    if (values.json) {
      printJson(io, 'wholeloop/view@1', report)
      return EXIT.ok
    }
    const start = slug ? named(report, slug, io) : undefined
    const { file, address } = writePage(storeRoot(io.env), {
      ...report,
      ...(start ? { start } : {}),
    })
    io.out(`${needsLine(report)}\nPage: ${address}`)
    const problem = values['no-open'] ? null : await openInBrowser(file, io.env)
    if (problem) io.out(`It was not opened, because ${problem}. Open that address in a browser.`)
    return EXIT.ok
  },
}
