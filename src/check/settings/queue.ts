// The settings that choose the next task: the signals and the queue.

import {
  ASSIGNED,
  DEFAULT_PRIORITIES,
  INCOMPLETE,
  type Incomplete,
  parseOrder,
  parseStates,
  QUEUE_ORDER,
  QUEUE_STATES,
} from '../../factory/order.js'
import { type Parsed, type Setting, wholeNumber } from './setting.js'

/** What happens with a signal that deserves a task (#551). */
export const SIGNALS_ACTIONS = ['list', 'propose', 'create'] as const

export type SignalsAction = (typeof SIGNALS_ACTIONS)[number]

/** The place of a correction next to the tasks of the queue (#552). */
export const QUEUE_SIGNALS = ['after', 'before', 'urgent'] as const

export const queueSettings = {
  'signals-action': {
    when: 'Signals',
    who: 'any layer',
    default: 'list' as SignalsAction,
    help: `what happens with a signal that deserves a task: ${SIGNALS_ACTIONS.join(', ')}; propose prepares it for you to send, and create sends it`,
    parse: (value: string): Parsed =>
      SIGNALS_ACTIONS.some((known) => known === value)
        ? { value }
        : { problem: `signals-action must be one of ${SIGNALS_ACTIONS.join(', ')}.` },
  },
  'signals-details': {
    when: 'Signals',
    who: 'any layer',
    default: 'off',
    help: 'on or off: whether the task of a signal has its details, which can hold private data',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'signals-details must be on or off.' },
  },
  'signals-interval': {
    when: 'Signals',
    who: 'any layer',
    default: 15,
    help: 'the minutes between two readings of a source of signals by the factory',
    parse: wholeNumber('signals-interval', 1),
  },
  'queue-order': {
    when: 'Queue',
    who: 'any layer',
    default: 'source',
    help: `what decides which queued task goes first: source for the order of the queue, or some of ${QUEUE_ORDER.slice(1).join(', ')}, separated by commas`,
    parse: (value: string): Parsed => {
      const order = parseOrder(value)
      return order
        ? { value: order.join(',') }
        : {
            problem:
              'queue-order takes source alone, or priority, position and oldest once each, such as priority,oldest.',
          }
    },
  },
  'queue-priorities': {
    when: 'Queue',
    who: 'any layer',
    default: DEFAULT_PRIORITIES,
    help: 'the names of the priorities in your tracker, the highest first, separated by commas',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.every(Boolean) &&
        new Set(names.map((name) => name.toLowerCase())).size === names.length
        ? { value: names.join(',') }
        : {
            problem: `queue-priorities needs different names separated by commas, such as ${DEFAULT_PRIORITIES}.`,
          }
    },
  },
  'queue-incomplete': {
    when: 'Queue',
    who: 'any layer',
    default: 'ask' as Incomplete,
    help: `what happens with a queued task without acceptance criteria: ${INCOMPLETE.join(', ')}; propose lets wl suggest them`,
    parse: (value: string): Parsed =>
      INCOMPLETE.some((known) => known === value)
        ? { value }
        : { problem: `queue-incomplete must be one of ${INCOMPLETE.join(', ')}.` },
  },
  'queue-states': {
    when: 'Queue',
    who: 'any layer',
    default: 'none',
    help: `none, or what your board calls each state, as in review=In review, separated by commas; the states are ${QUEUE_STATES.join(', ')}`,
    parse: (value: string): Parsed => {
      const names = parseStates(value)
      return names
        ? {
            value:
              Object.entries(names)
                .map((pair) => pair.join('='))
                .join(',') || 'none',
          }
        : {
            problem: `queue-states needs none, or a name for each state as in review=In review, separated by commas. The states are ${QUEUE_STATES.join(', ')}.`,
          }
    },
  },
  'queue-assigned': {
    when: 'Queue',
    who: 'any layer',
    default: 'skip' as (typeof ASSIGNED)[number],
    help: 'skip or take: whether the factory leaves a queued task that has somebody assigned',
    parse: (value: string): Parsed =>
      ASSIGNED.some((known) => known === value)
        ? { value }
        : { problem: `queue-assigned must be one of ${ASSIGNED.join(', ')}.` },
  },
  'queue-authors': {
    when: 'Queue',
    who: 'any layer',
    default: 'writers',
    help: 'whose tasks the factory starts with nobody there: writers, which are the accounts that can write to the repository, names of accounts separated by commas, or anyone; every layer counts, so nobody can take away what the repository asks for',
    parse: (value: string): Parsed => {
      const names = value.split(',').map((name) => name.trim())
      return names.some((name) => !name) ||
        (names.length > 1 && names.some((name) => ['writers', 'anyone'].includes(name)))
        ? { problem: 'queue-authors takes writers, anyone, or names of accounts.' }
        : { value: [...new Set(names)].join(',') }
    },
  },
  'queue-signals': {
    when: 'Queue',
    who: 'any layer',
    default: 'after',
    help: `when the factory starts the corrections of signals: ${QUEUE_SIGNALS.join(', ')}; urgent puts before the queue only what the rule signals.<source>.urgent chooses`,
    parse: (value: string): Parsed =>
      QUEUE_SIGNALS.some((known) => known === value)
        ? { value }
        : { problem: `queue-signals must be one of ${QUEUE_SIGNALS.join(', ')}.` },
  },
  'queue-goals': {
    when: 'Queue',
    who: 'any layer',
    default: 'after',
    help: 'after or before: whether the factory works for a granted goal after the queue or before it',
    parse: (value: string): Parsed =>
      value === 'after' || value === 'before'
        ? { value }
        : { problem: 'queue-goals must be after or before.' },
  },
} as const satisfies Record<string, Setting>
