import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { TourStep } from '../contracts/tour.js'
import { isOwnTerminal } from '../person/place.js'
import { parse } from '../shared/args.js'
import { openInBrowser } from '../shared/browser.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT } from '../shared/errors.js'
import { clearBeforeLeaving } from '../shared/interrupt.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireGit } from './invented.js'
import { type Ask, openTour, TourBroken, takeTour } from './run.js'

const USAGE = 'wl tour [--alone] [--keep] [--json]'
const INTRO = [
  'An invented project, in a folder of its own. A script plays the model, and another the code host.',
  'Everything else is the real wl.',
].join('\n')
const TITLES: Record<TourStep['name'], string> = {
  spec: 'Spec',
  refused: 'Build',
  built: 'Build',
  reviewed: 'Review',
  draft: 'Draft',
  result: 'Result',
}
const INDENT = ' '.repeat(12)

/**
 * The commands of the tour run in this process, and some of them start Git with its environment. Without
 * this, a commit would read the settings of the person: their name, their hooks and their signature.
 */
function replaceEnv(env: NodeJS.ProcessEnv) {
  for (const name of Object.keys(process.env)) if (env[name] === undefined) delete process.env[name]
  for (const [name, value] of Object.entries(env))
    if (value !== undefined) process.env[name] = value
}

export const tourCommand: Command = {
  summary: 'See one invented change go from its idea to its result, in a minute',
  forms: [
    {
      usage: USAGE,
      schemas: ['tour@1'],
      does: 'Take an invented change from its idea to its result, in a folder of its own.',
      example: 'wl tour --alone',
    },
  ],
  options: {
    alone: 'Go on without waiting for you at each step. Without a terminal it is always so.',
    keep: 'Leave the invented project in its folder. Without it, the folder is removed.',
  },
  negative: 'The tour stopped before its end.',
  async run(args, io, dispatch) {
    if (!dispatch) throw new Error('The tour runs other commands, so wl has to start it.')
    const { values } = parse(
      args,
      { alone: { type: 'boolean' }, keep: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
    )
    requireGit(io.env, 'tour')
    const started = performance.now()
    // A client that runs this has nobody at its keyboard, whatever its terminal looks like.
    const { line } = io
    const ask: Ask | null =
      line && !values.alone && !values.json && isOwnTerminal(io.env)
        ? async (question) => (await line(`${INDENT}${question} [Enter] `)) === ''
        : null
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-tour-')))
    const remove = () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
    const forget = values.keep ? () => {} : clearBeforeLeaving(remove)
    const steps: TourStep[] = []
    const own = { ...process.env }
    // The real wl hands over the environment of its process, and the browser needs that of the person.
    const person = { ...io, env: { ...io.env } }
    try {
      if (!values.json) io.out(INTRO)
      const tour = openTour(folder, io, dispatch)
      replaceEnv(tour.env)
      const going = takeTour(tour, ask)
      let next = await going.next()
      while (!next.done) {
        const step = next.value
        steps.push(step)
        if (!values.json)
          io.out(
            // The first step stands apart from what the tour is.
            (steps.length > 1 ? '' : '\n') +
              step.lines
                .map((line, index) =>
                  index
                    ? `${INDENT}${line}`
                    : `${steps.length}  ${TITLES[step.name].padEnd(INDENT.length - 3)}${line}`,
                )
                .join('\n'),
          )
        next = await going.next()
      }
      const finished = next.value
      const seconds = Math.round((performance.now() - started) / 100) / 10
      const kept = values.keep ? { folder } : {}
      if (values.json)
        printJson(io, 'wholeloop/tour@1', { finished, alone: !ask, steps, seconds, ...kept })
      else
        await end(person, {
          finished,
          seconds,
          folder,
          keep: values.keep === true,
          ask,
          wl: tour.wl,
        })
      return finished ? EXIT.ok : EXIT.negative
    } catch (error) {
      if (!(error instanceof TourBroken)) throw error
      throw new CliError(
        `The tour stopped after ${steps.length} of 6 steps. ${error.message}`,
        EXIT.unexpected,
        'tell it in an issue of wholeloop. Your own work was not touched.',
      )
    } finally {
      replaceEnv(own)
      if (!values.keep) remove()
      forget()
    }
  },
}

interface End {
  finished: boolean
  seconds: number
  folder: string
  keep: boolean
  ask: Ask | null
  wl(args: string[]): Promise<string>
}

/** The page is in the folder of the tour, so it stays there until the person has seen it. */
async function end(io: Io, { finished, seconds, folder, keep, ask, wl }: End) {
  if (!finished) io.out('\nThen nothing is built. That is the end of this tour.')
  else {
    io.out(`\n${seconds} seconds.`)
    if (ask) {
      await wl(['view', '--no-open'])
      const file = join(folder, 'store', 'view', 'index.html')
      const problem = existsSync(file) ? await openInBrowser(file, io.env) : 'it was not written'
      io.out(
        problem
          ? `The page of this work was not opened, because ${problem}. It is at ${pathToFileURL(file).href}`
          : 'wl view opened the page of this work in your browser.',
      )
    }
  }
  if (keep) io.out(`The project and its records are in ${folder}.`)
  else if (ask && finished) await ask('Remove the folder of the tour and end?')
  io.out('In your own repository: wl setup')
}
