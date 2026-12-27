// The rules that a person reserves for a plan (#682): how they are written, which ones an approval saw,
// and what of them can be said to whoever builds the change.
import { createHash } from 'node:crypto'
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import { isOwnTerminal } from '../person/place.js'
import { CliError, EXIT } from '../shared/errors.js'
import {
  RESERVED,
  type ReservedFile,
  readReservedFile,
  readReservedRules,
  reservedFiles,
} from '../state/reserved.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile, readUserConfig, writeRunFile } from '../state/store.js'
import { type Criterion, criterionLines, parseCriterion } from './criteria.js'

/** What the last approval saw, to say later what is different. */
const APPROVED = 'reserved-approved.json'

/**
 * The file that a person fills in. Its example shows the only two ways in which a rule can be
 * proved.
 */
export const RESERVED_TEMPLATE = (slug: string) => `# Reserved checks of ${slug}

Whoever builds this change is never told what is here. It only learns the rule that failed.

Write one rule in each line, as the criteria of a spec, with the command that checks it. The files that a
command needs go next to this one, and it finds them in \`reserved/\`:

\`- [ ] An empty list stays empty — checked by command "sh reserved/empty.sh"\`

Use \`checked by app command "..."\` for one that needs the app running.

## Rules

`

export interface Reserved {
  rules: Criterion[]
  files: ReservedFile[]
  problems: string[]
  /** Says which rules and files these are. Null when there is no rule. */
  hash: string | null
}

/**
 * The reserved checks as they are on disk now, with their problems and the hash that an approval
 * keeps. The hash is null when there are none.
 */
export function readReserved(store: string, run: string): Reserved {
  const text = readReservedRules(store, run)
  if (text === null) return { rules: [], files: [], problems: [], hash: null }
  const problems: string[] = []
  const rules: Criterion[] = []
  for (const line of criterionLines(text)) {
    const rule = parseCriterion(line)
    if (!rule?.text || rule.checks.some(({ kind }) => kind !== 'command' && kind !== 'app'))
      problems.push(
        `"${rule?.text || line}" needs — checked by command "<command>" or — checked by app command "<command>" at its end.`,
      )
    else if (rules.some((other) => other.text === rule.text))
      problems.push(`"${rule.text}" is there twice.`)
    else rules.push(rule)
  }
  if (!rules.length && !problems.length) return { rules, files: [], problems, hash: null }
  const files = reservedFiles(store, run)
  const hash = createHash('sha256')
    .update(JSON.stringify([rules, problems, files.map((file) => [file.path, file.hash])]))
    .digest('hex')
  return { rules, files, problems, hash }
}

/** A line that cannot be read can have a command in it, so only the person sees which one it is. */
export const reservedProblems = (
  { problems }: Reserved,
  slug: string,
  env: NodeJS.ProcessEnv,
): string[] =>
  !problems.length || isOwnTerminal(env)
    ? problems
    : [`Its reserved checks cannot be read. The person corrects them with wl plan reserve ${slug}.`]

type Known = Pick<Reserved, 'rules' | 'files'>

const approvedOf = (store: string, run: string): Known =>
  JSON.parse(readRunFile(store, run, APPROVED) ?? '{"rules":[],"files":[]}')

/** Keep what the approval saw, to say later what changed. */
export const keepApproved = (store: string, run: string, { rules, files }: Reserved): void =>
  writeRunFile(store, run, APPROVED, `${JSON.stringify({ rules, files }, null, 2)}\n`)

interface ReservedChanges {
  added: string[]
  changed: string[]
  removed: string[]
}

const commandsOf = ({ checks }: Criterion) =>
  checks.flatMap((check) => ('command' in check ? [check.command] : []))

/** Pure. A file that no command names can be used by any of them, so all of them changed with it. */
function reservedChanges(before: Known, now: Known): ReservedChanges {
  const names = (list: Known) => list.rules.map(({ text }) => text)
  const old = new Map(before.files.map(({ path, hash }) => [path, hash]))
  const own = new Map(now.files.map(({ path, hash }) => [path, hash]))
  const touched = [...new Set([...old.keys(), ...own.keys()])].filter(
    (path) => old.get(path) !== own.get(path),
  )
  const commands = [...before.rules, ...now.rules].flatMap(commandsOf)
  const uses = (rule: Criterion, path: string) =>
    commandsOf(rule).some((command) => command.includes(`${RESERVED}/${path}`)) ||
    !commands.some((command) => command.includes(`${RESERVED}/${path}`))
  return {
    added: names(now).filter((text) => !names(before).includes(text)),
    changed: now.rules.flatMap((rule) => {
      const earlier = before.rules.find(({ text }) => text === rule.text)
      if (!earlier) return []
      const same = JSON.stringify(earlier.checks) === JSON.stringify(rule.checks)
      return same && !touched.some((path) => uses(rule, path)) ? [] : [rule.text]
    }),
    removed: names(before).filter((text) => !names(now).includes(text)),
  }
}

/**
 * What is different from that, with the text of the rules. It is for the person, and never for
 * whoever builds.
 */
export const changesSinceApproval = (store: string, run: string, now: Reserved) =>
  reservedChanges(approvedOf(store, run), now)

/**
 * Rules that say a value of their own files. The builder reads the rule, and could write the change for
 * that value alone. Ordinary words are in both without telling anything.
 */
export function telling(store: string, run: string, { rules, files }: Reserved): string[] {
  const texts = files.map(({ path }) => readReservedFile(store, run, path))
  return rules.flatMap((rule) => {
    const values = [
      ...rule.text.matchAll(
        /["'`“]([^"'`”]{2,})["'`”]|\b([A-Za-z]*[\d_][\w-]*\w|\w+(?:[-.@/]\w*\d\w*)+)\b/g,
      ),
    ].flatMap(([, quoted, word]) => quoted ?? word ?? [])
    const inside = commandsOf(rule).join('\n')
    const found = values.find(
      (value) => inside.includes(value) || texts.some((text) => text.includes(value)),
    )
    return found ? [`"${rule.text}" says ${found}, which its check uses.`] : []
  })
}

type Approved = Pick<RunState, 'id' | 'slug' | 'reserved'>

/** Whether the checks are still the approved ones. Without that, a build cannot count them. */
export const reservedStands = (store: string, run: Approved): boolean =>
  readReserved(store, run.id).hash === (run.reserved?.hash ?? null)

/** How many times a rule sends the change back before the person decides. */
export function reservedRounds(root: string, store: string): number {
  const own = [readConfig(root), readUserConfig(store)]
    .map((layer) => settingIn(layer, 'reserved-rounds'))
    .find((value) => value !== undefined)
  return Number(own ?? SETTINGS['reserved-rounds'].default)
}

/** The rules that already told the builder as much as they may, while one of them still fails. */
export function reservedSpent(
  { reserved, lastCheck }: Pick<RunState, 'reserved' | 'lastCheck'>,
  rounds: number,
): string[] {
  if (!lastCheck || lastCheck.passed) return []
  return (reserved?.told ?? []).flatMap(({ rule, since }) =>
    since >= rounds && lastCheck.reserved?.failed.includes(rule) ? [rule] : [],
  )
}

export const FIND_IT = [
  'Nobody can show you the command or its data. Read the criteria again, and look for the cases that your tests do not have.',
  'First add a visible test that fails for the same reason, and then correct the change.',
]

/** What a new conversation has to know of them, which has not read what the last check said. */
export function reservedPrompt({
  slug,
  lastCheck,
}: Pick<RunState, 'slug' | 'lastCheck'>): string[] {
  const seen = lastCheck?.reserved
  if (!seen?.failed.length) return []
  if (lastCheck?.passed)
    return seen.accepted
      ? [
          `The person took the checked files as they are, with a reserved check that failed. Edit nothing, and go straight to the commit with wl build commit ${slug}.`,
        ]
      : []
  return [
    `The last check failed for a rule that is not in the spec: ${seen.failed.join('; ')}.`,
    ...FIND_IT,
  ]
}

/** What the person can do with a rule that failed again. The rule can be the one that is wrong. */
export const reservedStop = (slug: string, rules: readonly string[], rounds: number) => ({
  message: `The change came back ${rounds === 1 ? 'once' : `${rounds} times`} for the same reserved check: ${rules.join('; ')}.`,
  next: `Look at why with wl plan reserve ${slug} --last. Then choose one: correct the rule, and approve it with wl plan check ${slug} and wl plan approve ${slug}; let the builder go on with wl plan reserve ${slug} --more; or take the change as it is with wl plan reserve ${slug} --accept "<why>".`,
})

/** The stop for when they are not. Only the person can approve the new ones. */
export const reservedMoved = (slug: string) => ({
  message: `The reserved checks of ${slug} are not the ones that its approval saw.`,
  next: `the person looks at them with wl plan check ${slug} and approves them with wl plan approve ${slug}, from their own terminal.`,
})

/** Nobody builds or commits against rules that the person has not approved. */
export function requireReserved(store: string, run: Approved): void {
  if (reservedStands(store, run)) return
  const { message, next } = reservedMoved(run.slug)
  throw new CliError(message, EXIT.refused, next)
}

export const UNREAD = 'A model wrote them, and no person read them.'

/** The rule and its result, for whoever reads the change. A command or a file of one is never here. */
export function reservedResults(store: string, run: Pick<RunState, 'id' | 'lastCheck'>) {
  const seen = run.lastCheck?.reserved
  if (!seen) return []
  return approvedOf(store, run.id).rules.map(({ text }) => {
    const passed = !seen.failed.includes(text)
    return { text, passed, ...(passed || !seen.accepted ? {} : { accepted: seen.accepted }) }
  })
}

/**
 * How they went, for the person. Do not show it to the builder, because it has the text of the
 * rules.
 */
export const reservedLines = ({
  count,
  failed,
  accepted,
}: NonNullable<NonNullable<RunState['lastCheck']>['reserved']>): string[] =>
  failed.length
    ? [
        `Reserved checks: ${failed.length} of ${count} failed${accepted ? `, and the person accepted it: ${accepted}` : '.'}`,
        ...failed.map((text) => `  ✗ ${text}`),
      ]
    : [`Reserved checks: ${count} passed.`]
