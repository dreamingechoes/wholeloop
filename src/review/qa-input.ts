// Pin intent independently of the diff. A summary, a commit message or an earlier verdict is not a request.
import { changedTestFiles } from '../build/sensitivity-trial.js'
import { testPaths } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'
import { matchesTestPath } from '../check/test-paths.js'
import { pickGuide } from '../guides/give.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { bodyHash, parseSpec } from '../plan/spec.js'
import type { Choice } from '../run/choice.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { markdownSection } from '../shared/markdown-headings.js'
import { checkedTree } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import type { Prepared } from './open-angles.js'
import { NO_RECORDED_CHECKS } from './qa-prompt.js'

function outside(text: string) {
  const heading =
    markdownSection(text, 'Acceptance criteria') ?? markdownSection(text, 'Requirements')
  const section = heading ?? text
  return section.split('\n').flatMap((line) => {
    const match = (
      heading ? /^\s*(?:[-*+]|\d+\.)\s+(?:\[[ x]\]\s+)?(.+)/i : /^\s*[-*]\s+\[[ x]\]\s+(.+)/i
    ).exec(line)
    return match?.[1]?.trim() ? [match[1].trim()] : []
  })
}

/** Only an approved list or an explicit outside checklist can supply acceptance criteria. */
export function requested(
  root: string,
  store: string,
  io: Io,
  prepared: Prepared,
  choice: Choice,
  testsReader: Choice,
) {
  const { head, base, text, target } = prepared
  const tree = git(root, ['rev-parse', `${head}^{tree}`])
  const spec = parseSpec(text)
  const built = target.startsWith('run:')
  const run = built ? findRun(store, root, target.slice(4)) : null
  if (
    built &&
    (!run?.specHash ||
      run.specHash !== bodyHash(spec) ||
      !run.lastCheck?.passed ||
      !checkedTree(run.lastCheck, tree))
  )
    throw new CliError(
      'QA needs the approved request and the tree that passed.',
      EXIT.refused,
      'check the approved build again.',
    )
  const approved = built || prepared.intent.startsWith('Approved spec')
  const lines = approved
    ? criterionLines(spec.sections.get('Acceptance criteria') ?? '')
    : outside(text)
  const parsed = lines.map(parseCriterion)
  const criteria = lines.map((line, index) => parsed[index]?.text ?? line)
  const person = parsed.flatMap((item, index) =>
    item?.checks.some(({ kind }) => kind === 'person') ? [index + 1] : [],
  )
  if (
    !criteria.length ||
    criteria.some((line) => !line.trim()) ||
    prepared.intent.startsWith('Branch commit')
  )
    throw new CliError(
      'There are no explicit acceptance criteria.',
      EXIT.refused,
      'name a build or a pull request with an acceptance checklist.',
    )
  const checks = run?.lastCheck?.checks.map(
    (check) => check.name + (check.passed ? ' passed' : ' failed'),
  ) ?? [NO_RECORDED_CHECKS]
  const goal =
    spec.sections.get('Goal') ??
    (approved ? spec.title : (text.split(/^#{1,6}\s+Acceptance criteria/im)[0] ?? ''))
  const patterns = testPaths(readConfig(root), conventionsIn(root).tests)
  const tests = changedTestFiles(root, base, head).filter((path) => matchesTestPath(path, patterns))
  const guideFor = (reader: Choice) =>
    pickGuide({ root, store, env: io.env }, 'qa', { base, reader }).text
  const guide = guideFor(choice)
  const testsGuide = tests.length ? guideFor(testsReader) : guide
  return {
    tree,
    input: {
      goal,
      criteria,
      ...(person.length ? { person } : {}),
      checks,
      guide,
      ...(testsGuide !== guide ? { testsGuide } : {}),
      tests,
      diff: git(root, ['diff', '--no-ext-diff', '--no-textconv', '--unified=40', base, head]),
    },
  }
}
