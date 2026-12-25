// wl view: all the work of every project at once (#600), from any folder.
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { EXIT } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { readView } from './read.js'
import type { ViewReport } from './report.js'

const USAGE = 'wl view [--json]'

const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`

export function needsLine({ needs, projects, readAt }: ViewReport): string {
  const at = new Date(readAt)
  const time = [at.getHours(), at.getMinutes()].map((part) => `${part}`.padStart(2, '0')).join(':')
  const where = projects.filter(({ needs }) => needs).length
  return `${needs ? `${amount(needs, 'thing needs', 'things need')} you in ${amount(where, 'project')}` : 'Nothing needs you'}. Read at ${time}.`
}

export const viewCommand: Command = {
  summary: 'Read all the work of every project at once',
  usage: [USAGE],
  async run(args, io) {
    const { values } = parse(args, { json: { type: 'boolean' } }, USAGE)
    const report = readView(io.env, io.clock?.now() ?? Date.now())
    if (values.json) printJson(io, 'wholeloop/view@1', report)
    else io.out(needsLine(report))
    return EXIT.ok
  },
}
