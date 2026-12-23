// The person's folder has a long path that nobody should have to type (#463): this prints where a
// piece of work is, or opens it in the editor the person already uses.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { workFolder } from '../plan/workspace.js'

const USAGE = 'wl open <slug> [--editor] [--json]'

export const openCommand: Command = {
  summary: 'Show or open the folder and the build checkout of a piece of work',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { editor: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    const { root, run, work } = loadRun(io, positionals[0], USAGE, {
      allowDropped: true,
      allowProblem: true,
      allowQuestion: true,
    })
    // A scope has no folder of its own: its initiative's document describes it.
    const folder = workFolder(root, run.scopeOf?.slug ?? run.slug)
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
