// The commands, the settings and the skills as the documentation compares them with its pages. The help
// and the reference read the same text, so what one says is what the other says.
import { ADAPTERS } from '../../adapters/index.js'
import { SETTINGS } from '../check/settings.js'
import { classOf, EXPERIMENTAL_OPTIONS, STABILITY } from '../contracts/stability.js'
import { formsHelp } from '../shared/help.js'
import { wrapForm } from '../shared/wrap.js'
import { COMMANDS, MOMENTS } from './commands.js'

export { EXPERIMENTAL_OPTIONS, MOMENTS, STABILITY }

export const DESCRIBED = Object.fromEntries(
  Object.entries(COMMANDS).map(([name, command]) => [
    name,
    {
      summary: command.summary,
      negative: command.negative,
      class: classOf('commands', name),
      forms: formsHelp(command).map((form) => ({ ...form, lines: wrapForm(form.usage, 100, '') })),
    },
  ]),
)

const WHO = {
  repository: 'This repository',
  'any layer': 'Anyone',
  'one person': 'Only you',
} as const

export const DESCRIBED_SETTINGS = Object.fromEntries(
  Object.entries(SETTINGS).map(([key, setting]) => [
    key,
    {
      default: String(setting.default),
      who: WHO[setting.who],
      class: classOf('settings', key),
      takes: (value: string) => !('problem' in setting.parse(value)),
    },
  ]),
)

/** What a person types for each skill, in each client. */
export const typedSkills = (names: readonly string[]) =>
  Object.fromEntries(
    names.map((name) => [name, Object.values(ADAPTERS).map(({ invoke }) => invoke(name, ''))]),
  )
