// The settings of what reads a plan, a build, a decision or a brief, and of the checks a builder never sees.

import { DEFAULT_PLAN_ANGLES, DEFAULT_PLAN_ROUNDS, PLAN_ANGLE_NAMES } from '../../plan/angles.js'
import { isLevel, LEVELS } from '../../plan/difficulty.js'
import {
  ANGLE_NAMES,
  DEFAULT_ANGLES,
  DEFAULT_ROUNDS,
  MAX_ANGLES,
  MAX_MINIMUM,
} from '../../review/angles.js'
import { MAX_RESEARCH_ANGLES } from '../../state/research-angles.js'
import {
  clientSetting,
  fallbackList,
  modelSetting,
  type Parsed,
  type Setting,
  sourceNames,
  wholeNumber,
} from './setting.js'

const anglesSetting = (key: string, names: string, help: string) => ({
  default: names,
  help,
  parse: (value: string): Parsed => {
    const names = [...new Set(value.split(',').map((name) => name.trim()))]
    // Which ones exist depends on the files of the repository, so the command that sets it looks.
    if (names.some((name) => !name)) return { problem: `${key} needs a name between commas.` }
    return names.length <= MAX_ANGLES
      ? { value: names.join(',') }
      : { problem: `${key} takes at most ${MAX_ANGLES} angles.` }
  },
})

const minimumSetting = (key: string, before: string) => ({
  default: 'none',
  help: `the score that every angle has to reach before ${before}, 1 to ${MAX_MINIMUM}, or none`,
  parse: (raw: string): Parsed => {
    if (raw === 'none') return { value: raw }
    const value = Number(raw)
    return Number.isInteger(value) && value >= 1 && value <= MAX_MINIMUM
      ? { value }
      : { problem: `${key} must be a whole number from 1 to ${MAX_MINIMUM}, or none.` }
  },
})

const roundsSetting = (key: string, rounds: number, what: string) => ({
  default: rounds,
  help: `how many times ${what} with a minimum is reviewed before it stops for the person`,
  parse: (raw: string): Parsed => {
    const value = Number(raw)
    return Number.isInteger(value) && value >= 1
      ? { value }
      : { problem: `${key} must be a whole number, 1 or more.` }
  },
})

export const reviewsSettings = {
  flow: {
    when: 'Plan',
    who: 'any layer',
    default: 'light',
    help: 'light keeps existing defaults, full adds parallel research, plan review, quality assurance and review',
    parse: (value: string): Parsed =>
      value === 'light' || value === 'full'
        ? { value }
        : { problem: 'flow must be light or full.' },
  },
  qa: {
    when: 'Review',
    who: 'any layer',
    default: 'off',
    help: 'check acceptance before review: off, on for the whole change, or each for one reader per criterion',
    parse: (value: string): Parsed =>
      ['off', 'on', 'each'].includes(value)
        ? { value }
        : { problem: 'qa must be off, on or each.' },
  },
  'qa-rounds': {
    ...roundsSetting('qa-rounds', 4, 'a build'),
    help: 'how many QA rounds one change gets before the person decides',
    when: 'Review',
    who: 'any layer',
  },
  'qa-client': {
    ...clientSetting('the readers of acceptance criteria'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-model': {
    ...modelSetting('the readers of acceptance criteria'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-tests-client': {
    ...clientSetting('the reader of changed tests'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-tests-model': {
    ...modelSetting('the reader of changed tests'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-refute-client': {
    ...clientSetting('the second look at a demonstrated failure'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-refute-model': {
    ...modelSetting('the second look at a demonstrated failure'),
    when: 'Review',
    who: 'any layer',
  },
  'qa-readers': {
    when: 'Review',
    who: 'any layer',
    default: 3,
    help: `how many readers check the whole change with wl qa run, 1 to ${MAX_ANGLES}`,
    parse: (raw: string): Parsed =>
      /^[1-9]$/.test(raw) && Number(raw) <= MAX_ANGLES
        ? { value: Number(raw) }
        : { problem: `qa-readers must be a whole number from 1 to ${MAX_ANGLES}.` },
  },
  'reader-fallback': {
    when: 'Review',
    who: 'any layer',
    default: '',
    help: 'the next readers after a client reaches its limit or loses its sign-in, in order as client or client:model',
    parse: fallbackList('reader-fallback'),
  },
  'review-client': {
    ...clientSetting('reviews and the check of briefs'),
    when: 'Review',
    who: 'any layer',
  },
  'review-model': {
    ...modelSetting('reviews and the check of briefs'),
    when: 'Review',
    who: 'any layer',
  },
  'review-angles': {
    ...anglesSetting(
      'review-angles',
      DEFAULT_ANGLES,
      `the questions of a review from several angles, separated by commas, from ${ANGLE_NAMES.join(', ')} and your own (wl review angles)`,
    ),
    when: 'Review',
    who: 'any layer',
  },
  'review-parallel': {
    when: 'Review',
    who: 'any layer',
    default: 4,
    help: `how many angles of a review work at the same time, 1 to ${MAX_ANGLES}`,
    parse: (value: string): Parsed =>
      /^[1-9]$/.test(value) && Number(value) <= MAX_ANGLES
        ? { value: Number(value) }
        : { problem: `review-parallel must be a whole number from 1 to ${MAX_ANGLES}.` },
  },
  'review-minimum': {
    ...minimumSetting('review-minimum', 'a build is committed'),
    when: 'Review',
    who: 'any layer',
  },
  'review-rounds': {
    ...roundsSetting('review-rounds', DEFAULT_ROUNDS, 'a build'),
    when: 'Review',
    who: 'any layer',
  },
  'reserved-rounds': {
    when: 'Review',
    who: 'any layer',
    default: 2,
    help: 'how many times a reserved check sends a change back before the build stops for the person',
    parse: wholeNumber('reserved-rounds', 1),
  },
  'reserve-client': {
    ...clientSetting('writing the checks that a builder does not see'),
    when: 'Review',
    who: 'any layer',
  },
  'reserve-model': {
    ...modelSetting('writing the checks that a builder does not see'),
    when: 'Review',
    who: 'any layer',
  },
  'reserved-limit': {
    when: 'Review',
    who: 'any layer',
    default: 3,
    help: 'how many reserved checks a model writes for a change at most, 1 to 10',
    parse: (raw: string): Parsed => {
      const value = Number(raw)
      return Number.isInteger(value) && value >= 1 && value <= 10
        ? { value }
        : { problem: 'reserved-limit must be a whole number, 1 to 10.' }
    },
  },
  'reserved-for': {
    when: 'Review',
    who: 'any layer',
    default: LEVELS.join(','),
    help: `the difficulties of a task that get reserved checks from a model, separated by commas, from ${LEVELS.join(', ')}`,
    parse: (raw: string): Parsed => {
      const names = raw.split(',').map((name) => name.trim())
      return names.every(isLevel)
        ? { value: LEVELS.filter((level) => names.includes(level)).join(',') }
        : { problem: `reserved-for takes some of ${LEVELS.join(', ')}, separated by commas.` }
    },
  },
  'plan-angles': {
    ...anglesSetting(
      'plan-angles',
      DEFAULT_PLAN_ANGLES,
      `the questions of the review of a plan, separated by commas, from ${PLAN_ANGLE_NAMES.join(', ')} and your own (wl review angles --plan)`,
    ),
    when: 'Plan',
    who: 'any layer',
  },
  'plan-minimum': {
    ...minimumSetting('plan-minimum', 'the spec of a change is approved'),
    when: 'Plan',
    who: 'any layer',
  },
  'plan-rounds': {
    ...roundsSetting('plan-rounds', DEFAULT_PLAN_ROUNDS, 'a spec'),
    when: 'Plan',
    who: 'any layer',
  },
  'decision-against': {
    when: 'Release',
    who: 'any layer',
    default: 'off',
    help: 'on or off: whether another reader writes the best case against a decision, before the person takes it on a framed problem or a released change',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'decision-against must be on or off.' },
  },
  'against-client': {
    ...clientSetting('the case against a decision'),
    when: 'Release',
    who: 'any layer',
  },
  'against-model': {
    ...modelSetting('the case against a decision'),
    when: 'Release',
    who: 'any layer',
  },
  'review-refute-client': {
    ...clientSetting('the second look at the findings of a review'),
    when: 'Review',
    who: 'any layer',
  },
  'review-refute-model': {
    ...modelSetting('the second look at the findings of a review'),
    when: 'Review',
    who: 'any layer',
  },
  'verify-research': {
    when: 'Plan',
    who: 'any layer',
    default: 'off',
    help: 'on or off: whether a finished brief asks for a check of its sources by the reviewer',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'verify-research must be on or off.' },
  },
  'research-angles': {
    when: 'Plan',
    who: 'any layer',
    default: 'off',
    help: 'on or off: whether a research asks each source with a reader of its own, at the same time',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off'
        ? { value }
        : { problem: 'research-angles must be on or off.' },
  },
  'research-parallel': {
    when: 'Plan',
    who: 'any layer',
    default: MAX_RESEARCH_ANGLES,
    help: `how many readers of a research work at the same time, 1 to ${MAX_RESEARCH_ANGLES}`,
    parse: (value: string): Parsed =>
      /^[1-9]$/.test(value) && Number(value) <= MAX_RESEARCH_ANGLES
        ? { value: Number(value) }
        : { problem: `research-parallel must be a whole number from 1 to ${MAX_RESEARCH_ANGLES}.` },
  },
  'research-required': {
    when: 'Plan',
    who: 'any layer',
    default: '',
    help: 'the sources without which a brief is not finished, separated by commas, such as usage,decisions',
    parse: sourceNames('research-required', 'usage,decisions'),
  },
  'research-client': {
    ...clientSetting('the readers of a research'),
    when: 'Plan',
    who: 'any layer',
  },
  'research-model': {
    ...modelSetting('the readers of a research'),
    when: 'Plan',
    who: 'any layer',
  },
} as const satisfies Record<string, Setting>
