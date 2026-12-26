// The rules that a person reserves for a plan (#682): how they are written, which ones an approval saw,
// and what of them can be said to whoever builds the change.
import { createHash } from 'node:crypto'
import { CliError, EXIT } from '../cli/errors.js'
import { isOwnTerminal } from '../run/guard.js'
import type { RunState } from '../state/project.js'
import { RESERVED, type ReservedFile, readReservedRules, reservedFiles } from '../state/reserved.js'
import { readRunFile, writeRunFile } from '../state/store.js'
import { type Criterion, criterionLines, parseCriterion } from './criteria.js'

/** What the last approval saw, to say later what is different. */
const APPROVED = 'reserved-approved.json'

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

export const keepApproved = (store: string, run: string, { rules, files }: Reserved): void =>
  writeRunFile(store, run, APPROVED, `${JSON.stringify({ rules, files }, null, 2)}\n`)

export interface ReservedChanges {
  added: string[]
  changed: string[]
  removed: string[]
}

const commandsOf = ({ checks }: Criterion) =>
  checks.flatMap((check) => ('command' in check ? [check.command] : []))

/** Pure. A file that no command names can be used by any of them, so all of them changed with it. */
export function reservedChanges(before: Known, now: Known): ReservedChanges {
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

export const changesSinceApproval = (store: string, run: string, now: Reserved) =>
  reservedChanges(approvedOf(store, run), now)

type Approved = Pick<RunState, 'id' | 'slug' | 'reserved'>

export const reservedStands = (store: string, run: Approved): boolean =>
  readReserved(store, run.id).hash === (run.reserved?.hash ?? null)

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

/** The rule and its result, for whoever reads the change. A command or a file of one is never here. */
export function reservedResults(store: string, run: Pick<RunState, 'id' | 'lastCheck'>) {
  const seen = run.lastCheck?.reserved
  if (!seen) return []
  return approvedOf(store, run.id).rules.map(({ text }) => ({
    text,
    passed: !seen.failed.includes(text),
  }))
}

export const reservedLines = ({ count, failed }: { count: number; failed: string[] }): string[] =>
  failed.length
    ? [
        `Reserved checks: ${failed.length} of ${count} failed.`,
        ...failed.map((text) => `  ✗ ${text}`),
      ]
    : [`Reserved checks: ${count} passed.`]
