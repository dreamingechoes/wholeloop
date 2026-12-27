// wl view: all the work of every project at once, as a page or as one object (#600, #601). It works
// from any folder.
import { parse } from '../shared/args.js'
import { openInBrowser } from '../shared/browser.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { mainRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { during } from '../shared/progress.js'
import { storeRoot } from '../state/location.js'
import { amount, clock } from './page/model.js'
import { PROOF_JSON, PROOF_USAGE, proofCommand } from './proof/command.js'
import { VERIFY_USAGE, verifyCommand } from './proof/verify.js'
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
  forms: [
    {
      usage: USAGE,
      does: 'Write a page with the work of every project and open it in your browser.',
      example: 'wl view --no-open',
    },
    {
      name: '--json',
      usage: JSON_USAGE,
      schemas: ['view@1'],
      does: 'Print the same as one object. It writes no page.',
    },
    {
      name: '--to',
      usage: PROOF_USAGE,
      schemas: ['proof@1'],
      does: 'Write the proof of one change in a file that you can send.',
      example: 'wl view clear-dates --to clear-dates.html',
    },
    {
      name: '<slug> --json',
      usage: PROOF_JSON,
      schemas: ['proof@1'],
      does: 'Print the proof of one change as an object.',
    },
    {
      name: '--verify',
      usage: VERIFY_USAGE,
      schemas: ['proof-check@1'],
      does: 'Say whether the proof that you received speaks of the files of this repository.',
      example: 'wl view --verify clear-dates.html',
    },
  ],
  options: {
    '<slug>': 'Open the page at that piece of work.',
    'no-open': 'Write the page and print its address, without opening it.',
    to: 'The new file for the proof.',
    with: 'output adds the end of what each check printed. It can have private data, so wl asks first.',
    yes: 'Do not ask. For a script, once you know what would be shown or run.',
    verify: 'The file of the proof.',
    again: 'Also run the checks of the repository at that commit, in a copy that is removed.',
  },
  negative: 'The page does not speak of the files of this repository.',
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        json: { type: 'boolean' },
        'no-open': { type: 'boolean' },
        to: { type: 'string' },
        with: { type: 'string' },
        yes: { type: 'boolean' },
        verify: { type: 'string' },
        again: { type: 'boolean' },
      },
      [USAGE, JSON_USAGE, PROOF_USAGE, VERIFY_USAGE].join(' | '),
      true,
    )
    const [slug, ...more] = positionals
    if (values.verify !== undefined) {
      const { verify, again = false, yes = false, json = false } = values
      if (
        !verify ||
        slug ||
        values.to !== undefined ||
        values.with !== undefined ||
        values['no-open']
      )
        throw usageError('--verify needs only the file of a proof.', VERIFY_USAGE)
      return verifyCommand(io, verify, { again, yes, json })
    }
    if (values.again) throw usageError('--again needs --verify and a file.', VERIFY_USAGE)
    if (more.length) throw usageError('Name one piece of work.', USAGE)
    if (values.json && values['no-open'])
      throw usageError('--json opens nothing.', slug ? PROOF_JSON : JSON_USAGE)
    const { to, with: extra, yes = false, json = false } = values
    if (to !== undefined || extra !== undefined || yes || (slug && json)) {
      if (!slug || values['no-open'] || to === '')
        throw usageError('Name one change, and the file for its proof.', PROOF_USAGE)
      if (extra !== undefined && extra !== 'output')
        throw usageError('--with takes output.', PROOF_USAGE)
      if (to === undefined && !json) throw usageError('Name the file with --to.', PROOF_USAGE)
      return proofCommand(io, slug, { to, output: extra === 'output', yes, json })
    }
    const now = io.clock?.now() ?? Date.now()
    const report = await during(io.live, 'reading the work of every project', () =>
      readView(io.env, now),
    )
    if (values.json) {
      printJson(io, 'wholeloop/view@1', report)
      return EXIT.ok
    }
    const start = slug ? named(report, slug, io) : undefined
    const { file, address } = writePage(
      storeRoot(io.env),
      { ...report, ...(start ? { start } : {}) },
      io.env,
    )
    io.out(`${needsLine(report)}\nPage: ${address}`)
    const problem = values['no-open'] ? null : await openInBrowser(file, io.env)
    if (problem) io.out(`It was not opened, because ${problem}. Open that address in a browser.`)
    return EXIT.ok
  },
}
