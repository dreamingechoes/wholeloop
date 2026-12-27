// Resolve explicit settings in the same order used to display the sources. Prose that the
// core cannot enforce stays guidance for the step; it cannot change an approval or a check.

import { type Config, configSource } from '../check/config.js'
import { APPROVALS } from '../check/settings/work.js'
import { SETTINGS } from '../check/settings.js'
import type { ruleConflict } from '../contracts/rules.js'
import type { Value } from '../contracts/schema.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import { repositoryFile } from './files.js'

export type RuleConflict = Value<typeof ruleConflict>
type Declaration = RuleConflict['chosen']
type SettingsKey = 'branch' | 'approvals'
type Topic = SettingsKey | 'commit cadence'

export const USER_CONFIG = 'per-user config.json'
export const APPROVAL_DEFAULT = 'default approvals'
const LABELS: Record<string, Topic> = {
  'branch pattern': 'branch',
  'branch naming': 'branch',
  approvals: 'approvals',
  'commit cadence': 'commit cadence',
}

/**
 * The settings that a document writes in the exact form that `wl` reads. Prose, examples and
 * comments declare nothing.
 */
export function declarations(text: string) {
  const found = new Map<Topic, string>()
  let fence = ''
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark) {
      if (!fence) fence = mark
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = ''
      continue
    }
    if (fence) continue
    const field =
      /^ {0,3}(?:[-*] +)?(?:\*\*)?(Branch pattern|Branch naming|Approvals|Commit cadence)(?:\*\*)?:(?:\*\*)? +`([^`]+)`\.?\s*$/i.exec(
        line,
      )
    const topic = LABELS[field?.[1]?.toLowerCase() ?? '']
    const value = field?.[2]?.trim()
    if (topic && value && !found.has(topic)) {
      const valid =
        topic === 'commit cadence'
          ? value === 'single' || value === 'small'
          : !('problem' in SETTINGS[topic].parse(value))
      if (valid) found.set(topic, value)
    } else if (!found.has('commit cadence')) {
      if (/^\s*(?:[-*] +)?(?:Use |Make )?one commit per change[.!]?\s*$/i.test(line))
        found.set('commit cadence', 'single')
      if (
        /^\s*(?:[-*] +)?(?:(?:Use |Make |Prefer )small commits|Keep commits small)[.!]?\s*$/i.test(
          line,
        )
      )
        found.set('commit cadence', 'small')
    }
  }
  return found
}

function userConfig(env: NodeJS.ProcessEnv): Config | null {
  try {
    return readUserConfig(storeRoot(env))
  } catch {
    return null
  }
}

const configured = (
  config: Config | null,
  file: string,
  key: SettingsKey,
): Declaration | undefined => {
  const value = config?.[key]
  return typeof value === 'string' && !('problem' in SETTINGS[key].parse(value))
    ? { file, value }
    : undefined
}

/** The sources that say something else than the chosen one. */
export function conflictsFor(
  rule: string,
  chosen: Declaration,
  others: readonly Declaration[],
  reason: RuleConflict['reason'] = 'repository order',
): RuleConflict[] {
  return others.flatMap((other) =>
    other.file !== chosen.file && other.value !== chosen.value
      ? [{ rule, chosen, other, reason }]
      : [],
  )
}

/**
 * Which value counts for each setting, and over which others. A document can ask for more approvals
 * than the person's settings, and never for fewer.
 */
export function resolveRules(
  root: string,
  env: NodeJS.ProcessEnv,
  files: string[],
  config: Config | null,
) {
  const user = userConfig(env)
  const values = new Map<Topic, Declaration[]>()
  for (const file of files)
    for (const [topic, value] of declarations(repositoryFile(root, file) ?? ''))
      values.set(topic, [...(values.get(topic) ?? []), { file, value }])

  const branch = configured(config, configSource(root, 'branch'), 'branch')
  const approvals = configured(config, configSource(root, 'approvals'), 'approvals')
  const personalBranch = configured(user, USER_CONFIG, 'branch')
  const personalApprovals = configured(user, USER_CONFIG, 'approvals')
  const [branchGuide, ...branchAlternatives] = values.get('branch') ?? []
  const [approvalGuide, ...approvalAlternatives] = values.get('approvals') ?? []
  const [cadence, ...cadenceAlternatives] = values.get('commit cadence') ?? []
  const chosenBranch = branchGuide ?? branch ?? personalBranch
  // Only an explicit preference chosen by the person can waive a stop. A guide can add one.
  const baseline = approvals ??
    personalApprovals ?? { file: APPROVAL_DEFAULT, value: SETTINGS.approvals.default }
  const level = (value: string) => (APPROVALS as readonly string[]).indexOf(value)
  const protectedApproval = approvalGuide && level(approvalGuide.value) > level(baseline.value)
  const chosenApprovals = approvalGuide && !protectedApproval ? approvalGuide : baseline
  const approvalSources = [
    ...approvalAlternatives,
    ...(approvalGuide ? [approvalGuide] : []),
    baseline,
  ]
  if (approvals && personalApprovals) approvalSources.push(personalApprovals)
  return {
    branch: chosenBranch,
    approvals: { ...chosenApprovals, value: chosenApprovals.value as (typeof APPROVALS)[number] },
    cadence,
    conflicts: [
      ...(chosenBranch
        ? conflictsFor('branch', chosenBranch, [
            ...branchAlternatives,
            ...(branch ? [branch] : []),
            ...(personalBranch ? [personalBranch] : []),
          ])
        : []),
      ...conflictsFor(
        'approvals',
        chosenApprovals,
        approvalSources,
        protectedApproval ? 'approval guarantee' : 'repository order',
      ),
      ...(cadence ? conflictsFor('commit cadence', cadence, cadenceAlternatives) : []),
    ],
  }
}

/** One conflict in words, with both files. */
export function conflictLine({ rule, chosen, other, reason }: RuleConflict): string {
  return `Rule conflict for ${rule}: ${chosen.file} (${chosen.value}) takes precedence over ${other.file} (${other.value}) by ${reason}.`
}
