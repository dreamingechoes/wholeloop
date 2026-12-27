// The settings of the factory: its rhythm, what it merges and exposes, and what it tells.

import { isAbsolute } from 'node:path'
import { LATER_POINTS, MERGE_METHODS } from '../../contracts/policy.js'
import { NOTICE_KINDS, quietHours } from '../../factory/notice-rules.js'
import { type Parsed, type Setting, wholeNumber } from './setting.js'

const REHEARSAL = ['offer', 'require'] as const

export const factorySettings = {
  'factory-interval': {
    when: 'Factory',
    who: 'any layer',
    default: 5,
    help: 'the minutes between two looks of wl factory --watch at the queue, up to 1440',
    parse: (raw: string): Parsed => {
      const value = Number(raw)
      return value > 0 && value <= 1440
        ? { value }
        : { problem: 'factory-interval must be a number of minutes, more than 0 and up to 1440.' }
    },
  },
  'factory-parallel': {
    when: 'Factory',
    who: 'any layer',
    default: 1,
    help: 'how many tasks the factory works on at the same time, never more than the runs of the policy',
    parse: wholeNumber('factory-parallel', 1),
  },
  'factory-restarts': {
    when: 'Factory',
    who: 'any layer',
    default: 5,
    help: 'how many times in a row the factory service starts again after an error, before it gives up and tells you',
    parse: wholeNumber('factory-restarts', 0),
  },
  'factory-pause-after': {
    when: 'Factory',
    who: 'any layer',
    default: 3 as number | 'off',
    help: 'how many tasks in a row can stop for the same cause before the factory takes nothing new and asks you, or off',
    parse: (raw: string): Parsed =>
      raw === 'off' ? { value: raw } : wholeNumber('factory-pause-after', 2)(raw),
  },
  'factory-fallback': {
    when: 'Factory',
    who: 'any layer',
    default: '',
    help: 'the clients that a new task uses while the one of your settings has no sign-in or reached its limit, in order and separated by commas, each one with its model after a colon if you want',
    parse: (value: string): Parsed => {
      const given = value.split(',').map((entry) => entry.trim())
      return given.every((entry) => /^[a-z][a-z0-9-]*(?::\S+)?$/.test(entry))
        ? { value: given.join(',') }
        : {
            problem:
              'factory-fallback needs client ids separated by commas, each one with its model after a colon if you want.',
          }
    },
  },
  'merge-method': {
    when: 'Factory',
    who: 'any layer',
    default: 'detect',
    help: `how a policy merges a pull request: detect, which asks the code host, or ${MERGE_METHODS.join(', ')}`,
    parse: (value: string): Parsed =>
      value === 'detect' || MERGE_METHODS.some((known) => known === value)
        ? { value }
        : { problem: `merge-method must be detect or one of ${MERGE_METHODS.join(', ')}.` },
  },
  'merge-wait': {
    when: 'Factory',
    who: 'any layer',
    default: 60,
    help: 'the minutes that the pipeline of the default branch can take after a merge of the policy, before you are told',
    parse: wholeNumber('merge-wait', 1),
  },
  'merge-watch': {
    when: 'Factory',
    who: 'any layer',
    default: 60,
    help: 'the minutes that a merge of the policy is still looked at after the checks of the default branch passed, because a host can list another one later, or 0',
    parse: wholeNumber('merge-watch', 0),
  },
  'expose-wait': {
    when: 'Factory',
    who: 'any layer',
    default: 24,
    help: 'the hours that each step of a rollout lasts at least when a policy takes them, which a grant keeps as they were',
    parse: wholeNumber('expose-wait', 1),
  },
  'expose-interval': {
    when: 'Factory',
    who: 'any layer',
    default: 15,
    help: 'the minutes between two readings of a rollout that a policy follows',
    parse: wholeNumber('expose-interval', 1),
  },
  'policy-person': {
    when: 'Factory',
    who: 'any layer',
    default: 'none',
    help: `none, or the decisions that stay with a person whatever a policy says, separated by commas, from ${LATER_POINTS.join(', ')}`,
    parse: (value: string): Parsed => {
      const given = value.split(',').map((point) => point.trim())
      return value === 'none' || given.every((point) => LATER_POINTS.some((one) => one === point))
        ? { value: [...new Set(given)].join(',') }
        : { problem: `policy-person needs names from ${LATER_POINTS.join(', ')}, or none.` }
    },
  },
  'policy-rehearsal': {
    when: 'Factory',
    who: 'any layer',
    default: 'offer' as (typeof REHEARSAL)[number],
    help: 'offer or require: whether a grant that goes further than a draft first needs a good trial of it (wl policy rehearse)',
    parse: (value: string): Parsed =>
      REHEARSAL.some((known) => known === value)
        ? { value }
        : { problem: `policy-rehearsal must be one of ${REHEARSAL.join(', ')}.` },
  },
  'proof-folder': {
    when: 'Where things live and how they look',
    who: 'any layer',
    default: 'none',
    help: 'none, or the folder for the proof of each change that a policy finished: an absolute path, or one that starts with ~/',
    parse: (value: string): Parsed =>
      value === 'none' || isAbsolute(value) || /^~\/./.test(value)
        ? { value }
        : { problem: 'proof-folder must be none, an absolute path or one that starts with ~/.' },
  },
  'notify-about': {
    when: 'Factory',
    who: 'any layer',
    default: 'parked,policy,paused,goal',
    help: `what notify.person hears, separated by commas, from ${NOTICE_KINDS.join(', ')}, or none`,
    parse: (value: string): Parsed => {
      const given = value.split(',').map((kind) => kind.trim())
      return value === 'none' ||
        given.every((kind) => (NOTICE_KINDS as readonly string[]).includes(kind))
        ? { value: [...new Set(given)].join(',') }
        : { problem: `notify-about needs names from ${NOTICE_KINDS.join(', ')}, or none.` }
    },
  },
  'notify-before': {
    when: 'Factory',
    who: 'any layer',
    default: 24,
    help: 'how many hours before its end you hear that the policy ends',
    parse: wholeNumber('notify-before', 1),
  },
  'notify-quiet': {
    when: 'Factory',
    who: 'any layer',
    default: 'none',
    help: 'the hours in which nothing is sent, as in 22:00-08:00 in the time of this machine, or none. What waited comes after them in one message',
    parse: (value: string): Parsed =>
      value === 'none' || quietHours(value)
        ? { value: value.replaceAll(' ', '') }
        : { problem: 'notify-quiet needs two different times, as in 22:00-08:00, or none.' },
  },
  'notify-summary': {
    when: 'Factory',
    who: 'any layer',
    default: 'day',
    help: 'day or week: how often the summary comes, when notify-about names it',
    parse: (value: string): Parsed =>
      value === 'day' || value === 'week'
        ? { value }
        : { problem: 'notify-summary must be day or week.' },
  },
  terminal: {
    when: 'Where things live and how they look',
    who: 'one person',
    default: 'rich',
    help: 'rich or plain: whether your own terminal shows colour, progress and lines of its width',
    parse: (value: string): Parsed =>
      value === 'rich' || value === 'plain'
        ? { value }
        : { problem: 'terminal must be rich or plain.' },
  },
  'agent-programs': {
    when: 'Factory',
    who: 'one person',
    default: 'none',
    help: 'none, or the names of other programs whose commands are never yours, separated by commas, as ps shows them; the clients that wl knows are always among them',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.some((name) => !name || /[/\s]/.test(name))
        ? { problem: 'agent-programs takes none or names of programs without their folder.' }
        : { value: [...new Set(names)].join(',') }
    },
  },
} as const satisfies Record<string, Setting>
