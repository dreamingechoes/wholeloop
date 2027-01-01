// The registry of wl commands. Each command lives with its feature and is listed here once;
// help is generated from this table.
import { buildCommand } from '../build/command.js'
import { checkCommand } from '../check/command.js'
import { configCommand } from '../check/config-command.js'
import { cleanCommand } from '../clean/command.js'
import { confirmCommand } from '../confirm/command.js'
import { costCommand } from '../cost/command.js'
import { discoverCommand } from '../discover/command.js'
import { doctorCommand } from '../doctor/command.js'
import { doneCommand } from '../done/command.js'
import { dropCommand } from '../drop/command.js'
import { answerCommand } from '../factory/answer-command.js'
import { factoryCommand } from '../factory/command.js'
import { frameCommand } from '../frame/command.js'
import { goalCommand } from '../goal/command.js'
import { guidesCommand } from '../guides/command.js'
import { installCommand, uninstallCommand } from '../install/command.js'
import { prepareCommand } from '../integrations/repository-skill-command.js'
import { learnCommand } from '../learn/command.js'
import { lessonsCommand } from '../learn/lessons-command.js'
import { logCommand } from '../log/command.js'
import { maintainCommand } from '../maintenance/command.js'
import { openCommand } from '../open/command.js'
import { planCommand } from '../plan/command.js'
import { policyCommand } from '../policy/command.js'
import { prCommand } from '../pr/command.js'
import { releaseCommand } from '../release/command.js'
import { repoCommand } from '../repo/command.js'
import { reviewCommand } from '../review/command.js'
import { qaCommand } from '../review/qa-command.js'
import { rolloutCommand } from '../rollout/command.js'
import { rulesCommand } from '../rules/command.js'
import { runCommand } from '../run/command.js'
import { flowCommand } from '../run/flow-command.js'
import { setupCommand } from '../setup/command.js'
import type { Command } from '../shared/command.js'
import { signalsCommand } from '../signals/command.js'
import { statusCommand } from '../status/command.js'
import { nextCommand } from '../status/next-command.js'
import { templateCommand } from '../templates/command.js'
import { tourCommand } from '../tour/command.js'
import { viewCommand } from '../view/command.js'

/** The help and the command reference list each command under the moment when a person needs it. */
export const MOMENTS: readonly { title: string; commands: readonly string[] }[] = [
  { title: 'Get ready', commands: ['tour', 'setup', 'doctor', 'install', 'uninstall'] },
  { title: 'Follow the work', commands: ['next', 'status', 'view', 'log', 'open', 'cost'] },
  {
    title: 'Take a change to its pull request',
    commands: [
      'discover',
      'frame',
      'plan',
      'build',
      'check',
      'confirm',
      'qa',
      'review',
      'prepare',
      'pr',
      'done',
      'drop',
    ],
  },
  { title: 'Reach a result with several changes', commands: ['goal'] },
  { title: 'Release and learn', commands: ['release', 'rollout', 'learn', 'lessons', 'clean'] },
  {
    title: 'Let it work alone',
    commands: ['policy', 'run', 'factory', 'answer', 'maintain', 'signals'],
  },
  { title: 'Settings', commands: ['config', 'flow', 'guides', 'rules', 'template', 'repo'] },
]

/**
 * The commands that change something and then record it. They find out first whether they can, so
 * that no branch, pull request or folder is left without its record.
 */
export const RECORDING: ReadonlySet<string> = new Set([
  ...[
    'answer',
    'build',
    'clean',
    'confirm',
    'discover',
    'done',
    'drop',
    'factory',
    'frame',
    'goal',
    'learn',
  ],
  ...['maintain', 'plan', 'policy', 'pr', 'prepare', 'qa', 'release', 'review', 'rollout', 'run'],
  'signals',
])

/** They record nothing, and run the checks of the project, which need what an earlier wl could have left busy. */
export const STARTING: ReadonlySet<string> = new Set(['check', 'setup'])

export const COMMANDS: Record<string, Command> = {
  answer: answerCommand,
  build: buildCommand,
  check: checkCommand,
  clean: cleanCommand,
  config: configCommand,
  confirm: confirmCommand,
  cost: costCommand,
  discover: discoverCommand,
  doctor: doctorCommand,
  done: doneCommand,
  drop: dropCommand,
  factory: factoryCommand,
  flow: flowCommand,
  frame: frameCommand,
  goal: goalCommand,
  guides: guidesCommand,
  install: installCommand,
  learn: learnCommand,
  lessons: lessonsCommand,
  log: logCommand,
  maintain: maintainCommand,
  next: nextCommand,
  open: openCommand,
  plan: planCommand,
  policy: policyCommand,
  prepare: prepareCommand,
  pr: prCommand,
  release: releaseCommand,
  repo: repoCommand,
  qa: qaCommand,
  review: reviewCommand,
  rollout: rolloutCommand,
  rules: rulesCommand,
  run: runCommand,
  setup: setupCommand,
  signals: signalsCommand,
  status: statusCommand,
  template: templateCommand,
  tour: tourCommand,
  uninstall: uninstallCommand,
  view: viewCommand,
}
