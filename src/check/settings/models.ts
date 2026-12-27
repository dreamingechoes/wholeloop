// The settings that say which client and which model take each step, and what they read.

import { parseRules } from '../../guides/rules.js'
import { clientSetting, modelSetting, type Parsed, type Setting } from './setting.js'

export const modelsSettings = {
  'run-client': { ...clientSetting('headless runs'), when: 'Plan', who: 'any layer' },
  'run-model': { ...modelSetting('headless runs'), when: 'Plan', who: 'any layer' },
  'plan-client': {
    ...clientSetting('the plan step of headless runs'),
    when: 'Plan',
    who: 'any layer',
  },
  'plan-model': {
    ...modelSetting('the plan step of headless runs'),
    when: 'Plan',
    who: 'any layer',
  },
  'build-client': {
    ...clientSetting('the build step of headless runs'),
    when: 'Build',
    who: 'any layer',
  },
  'build-model': {
    ...modelSetting('the build step of headless runs'),
    when: 'Build',
    who: 'any layer',
  },
  'build-easy-client': {
    ...clientSetting('headless builds of easy tasks'),
    when: 'Build',
    who: 'any layer',
  },
  'build-easy-model': {
    ...modelSetting('headless builds of easy tasks'),
    when: 'Build',
    who: 'any layer',
  },
  'build-hard-client': {
    ...clientSetting('headless builds of hard tasks'),
    when: 'Build',
    who: 'any layer',
  },
  'build-hard-model': {
    ...modelSetting('headless builds of hard tasks'),
    when: 'Build',
    who: 'any layer',
  },
  escalate: {
    when: 'Build',
    who: 'any layer',
    default: 'on',
    help: 'on or off: whether a headless build that fails twice goes on with the model of the next level',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off' ? { value } : { problem: 'escalate must be on or off.' },
  },
  guides: {
    when: 'Plan',
    who: 'any layer',
    default: '',
    help: 'the guide that each model reads, such as "local/*=short-own,*=payments" (wl guides)',
    parse: (value: string): Parsed => {
      const parsed = parseRules(value)
      return 'problem' in parsed
        ? parsed
        : { value: parsed.rules.map(({ pattern, name }) => `${pattern}=${name}`).join(',') }
    },
  },
  'run-review': {
    when: 'Review',
    who: 'any layer',
    default: 'off',
    help: 'on, off or angles: whether another model reviews a headless build before its pull request, in one reading or from several angles',
    parse: (value: string): Parsed =>
      value === 'on' || value === 'off' || value === 'angles'
        ? { value }
        : { problem: 'run-review must be on, off or angles.' },
  },
} as const satisfies Record<string, Setting>
