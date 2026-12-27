// wl template: show the shape a document follows here and who chose it, or the built-in one as a
// start for a team's own (#468).

import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import {
  TEMPLATE_SETTINGS,
  type TemplateSource,
  templateFor,
  templateProblemLine,
} from './choice.js'
import { builtInTemplate, DOCUMENTS } from './sections.js'

const USAGE = 'wl template <spec|prd|pull-request|issue|signal> [--default] [--json]'

const SOURCES: Record<TemplateSource, string> = {
  shared: 'shared by the repository',
  repository: 'found in the repository',
  project: 'yours, for this repository',
  user: 'yours, for every repository',
  'built-in': 'built-in',
}

export const templateCommand: Command = {
  summary: 'Show the template that a spec, PRD, issue or pull request follows',
  forms: [
    {
      usage: USAGE,
      schemas: ['template@2', 'signal-template@1'],
      does: 'Print the template of a document, and which file it comes from.',
      example: 'wl template spec --default',
    },
  ],
  options: { default: 'The built-in one, to copy it and write yours.' },
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { default: { type: 'boolean' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    const document = DOCUMENTS.find((name) => name === positionals[0])
    if (!document || positionals.length > 1)
      throw usageError(`Name one document: ${DOCUMENTS.join(', ')}.`, USAGE)
    const choice = values.default
      ? { source: 'built-in' as const, text: null }
      : templateFor(requireCheckout(io.cwd), io.env, document)
    if ('problem' in choice && choice.problem)
      throw new CliError(
        templateProblemLine(document, choice),
        EXIT.refused,
        `correct the file, or run wl config set ${TEMPLATE_SETTINGS[document]} <path>.`,
      )
    const text = choice.text ?? builtInTemplate(document)
    const file = 'file' in choice ? choice.file : undefined
    if (values.json) {
      const shown = { source: choice.source, ...(file ? { file } : {}), text }
      if (document === 'signal') printJson(io, 'wholeloop/signal-template@1', shown)
      else printJson(io, 'wholeloop/template@2', { document, ...shown })
    } else if (values.default) io.out(text.trimEnd())
    else
      io.out(
        `Template: ${file ? `${file} (${SOURCES[choice.source]})` : 'built-in'}\n\n${text.trimEnd()}`,
      )
    return EXIT.ok
  },
}
