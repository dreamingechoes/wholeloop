// The person's folder has a long path that nobody should have to type (#463): this prints where a
// piece of work is, opens it in the editor the person already uses, or hands over its document.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { relative } from 'node:path'
import { loadRun } from '../build/context.js'
import { namedGoal } from '../goal/end.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import { workFolder } from '../workspace/paths.js'
import { documentOf, goalDocument, writeDocument } from './document.js'

const USAGE = 'wl open <slug> [--editor] [--json]'
const PRINT_USAGE = 'wl open <slug> --print'
const TO_USAGE = 'wl open <slug> --to <file> [--json]'

function opened(io: Io, slug: string | undefined) {
  const goal = namedGoal(io, slug)
  if (goal) {
    const { root, store, goal: run } = goal
    return {
      root,
      run,
      work: root,
      folder: run.slug,
      document: () => goalDocument(store, root, run),
    }
  }
  const { root, store, run, work } = loadRun(io, slug, USAGE, {
    allowDropped: true,
    allowProblem: true,
    allowQuestion: true,
    allowOutside: true,
    allowDamaged: true,
  })
  // A scope has no folder of its own: its initiative's document describes it.
  const folder = run.scopeOf?.slug ?? run.slug
  return { root, run, work, folder, document: () => documentOf(store, root, run) }
}

export const openCommand: Command = {
  summary: 'Show where a piece of work is, open it, or take its document out',
  forms: [
    {
      usage: USAGE,
      schemas: ['open@1'],
      does: 'Say in which folder a piece of work is, and where its code is.',
      example: 'wl open clear-dates',
    },
    {
      name: '--print',
      usage: PRINT_USAGE,
      does: 'Print its document: the spec, the brief, the framed problem or the goal.',
      example: 'wl open clear-dates --print',
    },
    {
      name: '--to',
      usage: TO_USAGE,
      schemas: ['open@1'],
      does: 'Copy its document to a file of your repository.',
    },
  ],
  options: {
    editor: 'Open both with the command of VISUAL or EDITOR.',
    print: 'Write the document and nothing else, for another program.',
    to: 'The new file. wl never writes over one that exists.',
  },
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        editor: { type: 'boolean' },
        print: { type: 'boolean' },
        to: { type: 'string' },
        json: { type: 'boolean' },
      },
      [USAGE, PRINT_USAGE, TO_USAGE].join(' | '),
      true,
    )
    if (values.print && (values.editor || values.json || values.to !== undefined))
      throw usageError('--print writes the document and nothing else.', PRINT_USAGE)
    if (values.to !== undefined && (values.editor || !values.to.trim()))
      throw usageError('Name one new file after --to.', TO_USAGE)
    const { root, run, work, folder: name, document } = opened(io, positionals[0])
    if (values.print) {
      io.out(document().trimEnd())
      return EXIT.ok
    }
    if (values.to !== undefined) {
      const text = document()
      const checkout = requireCheckout(io.cwd)
      const file = writeDocument(checkout, io.cwd, values.to, text)
      if (values.json)
        printJson(io, 'wholeloop/open@1', {
          ...{ run: run.id, slug: run.slug, folder: null, checkout: null, written: file },
        })
      else io.out(`Wrote ${relative(io.cwd, file)}. It is yours to review and commit.`)
      return EXIT.ok
    }
    const folder = workFolder(root, name)
    const checkout = work === root ? null : work
    const found = existsSync(folder) ? folder : null
    if (!found && !checkout)
      throw new CliError(
        `${run.slug} has no folder any more: ${folder} was removed.`,
        EXIT.refused,
        'run wl log to read what was recorded about it.',
      )
    const editor = io.env.VISUAL || io.env.EDITOR
    if (values.editor && !editor)
      throw new CliError(
        'Neither VISUAL nor EDITOR is set.',
        EXIT.refused,
        `set one of them, or open the paths that wl open ${run.slug} prints.`,
      )
    if (values.json)
      printJson(io, 'wholeloop/open@1', { run: run.id, slug: run.slug, folder: found, checkout })
    else
      io.out(
        [...(found ? [`Work: ${found}`] : []), ...(checkout ? [`Checkout: ${checkout}`] : [])].join(
          '\n',
        ),
      )
    if (!values.editor) return EXIT.ok
    // The variables hold a command, such as "code -w". The paths stay arguments of it.
    const paths = [found, checkout].filter((path): path is string => path !== null)
    const { status, error } = spawnSync('sh', ['-c', `${editor} "$@"`, 'sh', ...paths], {
      cwd: io.cwd,
      env: io.env,
      stdio: values.json ? ['inherit', 'ignore', 'inherit'] : 'inherit',
    })
    if (error || status !== 0)
      throw new CliError(
        `${editor} could not open the work.`,
        EXIT.negative,
        `open the paths that wl open ${run.slug} prints.`,
      )
    return EXIT.ok
  },
}
