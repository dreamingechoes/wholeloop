// wl install and wl uninstall: the skills of wl in the folder of a client, and taking them out again.
import { join } from 'node:path'
import { skillInvoker } from '../agent/skill.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { type AccessResult, withdrawFolder } from './access.js'
import { adapterFor, scopeOf } from './chosen.js'
import { installClient, installedLines, refusedText } from './client.js'
import { adapterContext } from './context.js'
import { readRecord, uninstallFiles } from './files.js'

const accessJson = ({ status, file, folder, ...rest }: AccessResult) => ({
  status,
  file,
  folder,
  ...('entry' in rest ? { entry: rest.entry } : {}),
  ...('lines' in rest ? { lines: rest.lines } : {}),
})

const INSTALL_USAGE = 'wl install <client> [--scope user|project] [--json]'
const UNINSTALL_USAGE = 'wl uninstall <client> [--scope user|project] [--json]'

export const installCommand: Command = {
  summary: 'Install the skills into a coding agent',
  usage: [INSTALL_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { scope: { type: 'string' }, json: { type: 'boolean' } },
      INSTALL_USAGE,
      true,
    )
    const adapter = adapterFor(positionals[0], INSTALL_USAGE)
    const ctx = adapterContext(io)
    const scope = scopeOf(values.scope, ctx)
    const installed = installClient(adapter, scope, ctx)
    const { dir, result, settings, rule: matchedRule, access } = installed
    const {
      skill,
      args: skillArgs,
      command,
    } = skillInvoker(io.env, ctx.root, adapter)('wl-plan', '<idea>')
    if (values.json) {
      printJson(io, 'wholeloop/install@1', {
        client: adapter.id,
        scope,
        dir,
        ...result,
        settings,
        rule: adapter.rule,
        ...(matchedRule && matchedRule !== settings ? { ruleFile: matchedRule } : {}),
        ...(result.status === 'refused' ? {} : { skill, args: skillArgs }),
        ...(access ? { access: accessJson(access) } : {}),
        ...(result.status !== 'refused' && adapter.installNotes
          ? { notes: adapter.installNotes }
          : {}),
      })
      return result.status === 'refused' ? EXIT.refused : EXIT.ok
    }
    if (result.status === 'refused') {
      io.err(`${refusedText(installed)}\nMove them aside, then run wl install ${adapter.id} again.`)
      return EXIT.refused
    }
    io.out(installedLines(adapter, installed, ctx, command).join('\n'))
    return EXIT.ok
  },
}

export const uninstallCommand: Command = {
  summary: 'Remove the skills that wl install wrote',
  usage: [UNINSTALL_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { scope: { type: 'string' }, json: { type: 'boolean' } },
      UNINSTALL_USAGE,
      true,
    )
    const adapter = adapterFor(positionals[0], UNINSTALL_USAGE)
    const ctx = adapterContext(io)
    const scope = scopeOf(values.scope, ctx)
    const dir = adapter.skillsDir(scope, ctx)
    const added = readRecord(dir)?.access
    const result = uninstallFiles(dir)
    const access = added && { file: added.file, status: withdrawFolder(added) }
    if (values.json) {
      printJson(io, 'wholeloop/uninstall@1', {
        client: adapter.id,
        scope,
        dir,
        installed: Boolean(result),
        ...result,
        ...(access ? { access } : {}),
      })
      return EXIT.ok
    }
    if (!result) {
      io.out(`Nothing to remove: wholeloop is not installed for ${adapter.label} (${scope} scope).`)
      return EXIT.ok
    }
    const lines = [
      `Removed ${result.removed.length} wholeloop files for ${adapter.label} (${scope} scope).`,
    ]
    for (const path of result.kept)
      lines.push(`Kept ${join(dir, path)}: it was edited after installation.`)
    if (access)
      lines.push(
        access.status === 'removed'
          ? `Removed the access to ${added.folder} from ${access.file}.`
          : `Kept ${access.file}: the entry for ${added.folder} was edited after installation. Remove it by hand if you do not want it.`,
      )
    io.out(lines.join('\n'))
    return EXIT.ok
  },
}
