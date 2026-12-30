// The forms of wl config, and what each option of them decides.
import { APPLY, DETECT } from '../integrations/apply.js'
import { USER_CONFIG } from '../rules/order.js'
import type { Explained, Form } from '../shared/command.js'
import { CONFIG_PATH } from './config.js'
import { SETTINGS } from './settings.js'

export const ADD_CHECK = 'wl config add-check <name> "<command>" [--replace] [--shared] [--json]'
/** The names are not here, because there are over a hundred. The reference has a page for each topic. */
export const SET = 'wl config set <setting> <value> [--user | --shared] [--json]'
/** What a setting takes, for whoever gave it a value that it does not have. */
export function howToSet(key: string): string {
  const setting = Object.entries(SETTINGS).find(([name]) => name === key)?.[1]
  return setting
    ? `run it as ${SET.replace('<setting>', key)}, where ${key} is ${setting.help}`
    : 'wl config show --all lists every setting.'
}
export const SET_SIGNAL =
  'wl config set signals.<source>.<when|ignore|urgent|per-day> <value> [--user | --shared] [--json]'
export const SHOW = 'wl config show [--all] [--json]'
export const COPY = 'wl config copy-checks [--for <slug>] [--json]'
export const BIND = `wl config bind <point> <channel> ["<source>"] [--args '<json>'] [--value '<path|re:pattern>'] [--fields '<json>'] [--change "<template>"] [--about "<what for>"] [--repeatable] [--user | --shared] [--json]`
export const PERSONAL = 'wl config personal [--json]'

export const CONFIG_FORMS: readonly Form[] = [
  {
    usage: ADD_CHECK,
    schemas: ['config@1'],
    does: 'Declare a check of the repository, with the command that runs it.',
    example: 'wl config add-check syntax "node --check dates.js"',
  },
  {
    usage: SET,
    schemas: ['config@1'],
    does: 'Change a setting. wl config show --all has their names.',
    example: 'wl config set approvals spec',
  },
  {
    usage: SHOW,
    schemas: ['config@1'],
    does: 'Show what was changed and which file changes it.',
    example: 'wl config show',
  },
  {
    usage: PERSONAL,
    schemas: ['config@1'],
    does: 'Keep as yours the shared settings that nobody committed.',
  },
  {
    usage: COPY,
    schemas: ['config@1'],
    does: 'Bring to a build the checks that were declared after it started.',
  },
  {
    usage: BIND,
    schemas: ['config@1'],
    does: 'Say where wl reads or sends something, such as a metric or the tasks.',
    example: 'wl config bind metric.questions-about-dates person "the inbox of support"',
  },
  {
    usage: APPLY,
    schemas: ['config-apply@1'],
    does: 'Bind everything that a tool needs at once, with a recipe.',
    options: {
      '<recipe>': 'Its name, one of the ones that wl config detect lists.',
      value: 'What the recipe asks for, such as a project or a label. Once for each.',
    },
  },
  {
    usage: DETECT,
    schemas: ['config-detect@1'],
    does: 'Say which recipes fit what this repository already uses.',
  },
]

export const CONFIG_OPTIONS: Explained = {
  '<setting>':
    'Its name, such as approvals. An angle or a source has its own: review.security.model.',
  '<point>': 'What it is for, such as metric.signups, flag.new-search or tasks.queue.',
  '<channel>': 'command, tool, repository-skill, person or none.',
  replace: 'Change the command of a check that already exists.',
  user: 'For you, in every repository. Without it, for you in this one, or in .wholeloop/config.json when the repository has it.',
  shared: 'For everyone who works here, once .wholeloop/config.json is committed.',
  all: 'All the settings, also the ones that keep their default.',
  for: 'The build that needs them. Without it, the one of this folder.',
  args: 'What to send to the tool, as JSON.',
  value: 'Where the answer has the value: a path in its JSON, or re: and a pattern.',
  fields: 'How the tool calls each field that wl needs, as JSON.',
  change: 'The text that wl prepares to change a flag, for you to run.',
  about: 'What a source of research knows, for whoever chooses where to look.',
  repeatable: 'The command can run again without doing things twice, so wl can retry it.',
}

export interface Shown {
  key: string
  value: string | number
  source: 'file' | 'default'
  flow?: true
  sourceFile?: string
}
/** Mark an implied default even though it has no entry in a file. */
export const settingLine = ({ key, value, source, sourceFile, flow }: Shown, width: number) =>
  `  ${key.padEnd(width)}  ${value === '' ? 'unset' : value}  (${flow ? 'flow' : source !== 'file' ? source : sourceFile === USER_CONFIG ? 'your settings for every repository' : (sourceFile ?? CONFIG_PATH)})`
