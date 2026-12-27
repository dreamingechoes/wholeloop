// How an acceptance criterion says it is checked (#36). One precise syntax, parsed by a pure
// function, so approval can refuse a vague criterion and the build can verify each one (#38).

export type CriterionCheck =
  | { kind: 'test'; name: string }
  | { kind: 'command'; command: string }
  /** Runs against the app started from the build's worktree, with WHOLELOOP_APP_URL set (#411). */
  | { kind: 'app'; command: string }
  /** `detail` says what the person looks at, such as "at 375px width". */
  | { kind: 'person'; detail: string }

export interface Criterion {
  text: string
  checks: CriterionCheck[]
}

export type MetricCheck = { kind: 'metric'; name: string; target: string }
export type SuccessCheck = CriterionCheck | MetricCheck
type SuccessCriterion = { text: string; checks: SuccessCheck[] }

export const CHECKED_BY_FORMS =
  '— checked by test "<name>", — checked by command "<command>" or — checked by the person'
/** Acceptance criteria can also run against the app the build starts (#411); Success cannot. */
export const ACCEPTANCE_FORMS =
  '— checked by test "<name>", — checked by command "<command>", — checked by app command "<command>" or — checked by the person'

/** The checklist lines of an Acceptance criteria section, without their checkbox. */
export function criterionLines(section: string): string[] {
  return section
    .split('\n')
    .filter((line) => /^\s*-\s*\[[ x]\]/i.test(line))
    .map((line) => line.replace(/^\s*-\s*\[[ x]\]\s*/i, ''))
}

// A quoted name or command: "double quotes" or a `code span`.
const QUOTED = /^(?:"([^"]+)"|`([^`]+)`)/
// Where one check ends and the next begins: "and", optionally "and by", then a known form.
const NEXT = /\s+and\s+(?:by\s+)?(?=test\s|command\s|app\s+command\s|metric\s|the person\b)/i

/**
 * Parses the checks at the end of a criterion. `checked by X and checked by Y` reads as two
 * checks, as `checked by X and Y` does (#268): reading only after the last "checked by" left X in
 * the text, never run and never reported. Earlier forms are taken only while each is joined to
 * the next by "and", so prose that happens to say "checked by" stays text.
 */
export function parseCriterion(line: string): Criterion | null {
  const parsed = parseLine(line, false)
  return (
    parsed && {
      text: parsed.text,
      checks: parsed.checks.filter((check) => check.kind !== 'metric'),
    }
  )
}

/**
 * Read a line of `Success`, which can also be proved by a metric. The ones of a build cannot,
 * because there is nothing to measure yet.
 */
export const parseSuccessCriterion = (line: string) => parseLine(line, true)

function parseLine(line: string, metrics: boolean): SuccessCriterion | null {
  const last = parseChecks(line, metrics)
  if (!last) return null
  let { text, checks } = last
  for (;;) {
    const joined = /\s+and$/i.exec(text)
    const earlier = joined ? parseChecks(text.slice(0, joined.index), metrics) : null
    if (!earlier) return { text, checks }
    text = earlier.text
    checks = [...earlier.checks, ...checks]
  }
}

/** A check written in a criterion's text, where wl would never run it (#268). */
export const HIDDEN_CHECK = /checked\s+by\s+(?:command|app\s+command|test|metric)\s+["`]/i

/**
 * Parses the checks after a line's last "checked by". Returns null when there is no "checked by",
 * or when what follows is not a sequence of known forms joined by "and". A person check may carry
 * free text saying what to look at; tests and commands may not, because #38 runs them exactly as
 * written.
 */
function parseChecks(line: string, metrics: boolean): SuccessCriterion | null {
  const at = line.toLowerCase().lastIndexOf('checked by')
  if (at < 0) return null
  const text = line
    .slice(0, at)
    .replace(/[\s—–-]+$/, '')
    .trim()
  let rest = line.slice(at + 'checked by'.length).trim()
  const checks: SuccessCheck[] = []
  while (rest) {
    rest = rest.replace(/^by\s+/i, '')
    const kind = /^(test|command|app\s+command|metric)\s+/i.exec(rest)
    if (kind?.[1]) {
      const quoted = QUOTED.exec(rest.slice(kind[0].length))
      const value = quoted?.[1] ?? quoted?.[2]
      if (!quoted || !value?.trim()) return null
      rest = rest
        .slice(kind[0].length + quoted[0].length)
        .replace(/^[.,;]\s*$/, '')
        .trim()
      switch (kind[1].toLowerCase().replace(/\s+/, ' ')) {
        case 'test':
          checks.push({ kind: 'test', name: value.trim() })
          break
        case 'command':
          checks.push({ kind: 'command', command: value.trim() })
          break
        case 'app command':
          checks.push({ kind: 'app', command: value.trim() })
          break
        case 'metric': {
          if (!metrics || !rest) return null
          const next = NEXT.exec(rest)
          const target = (next ? rest.slice(0, next.index) : rest).replace(/[.;]$/, '').trim()
          if (!target) return null
          checks.push({ kind: 'metric', name: value.trim(), target })
          rest = next ? rest.slice(next.index + next[0].length) : ''
          continue
        }
      }
    } else if (/^the person\b/i.test(rest)) {
      const after = rest.slice('the person'.length)
      const next = NEXT.exec(after)
      const detail = (next ? after.slice(0, next.index) : after).replace(/^[\s,:]+|[.\s]+$/g, '')
      checks.push({ kind: 'person', detail })
      rest = next ? after.slice(next.index + next[0].length) : ''
      continue
    } else return null
    if (!rest) break
    const joined = /^and\s+/i.exec(rest)
    if (!joined) return null
    rest = rest.slice(joined[0].length)
  }
  return checks.length ? { text, checks } : null
}

/** Whether somebody has to look at it, alone or besides a test. */
export const checkedByPerson = (criterion: Criterion) =>
  criterion.checks.some((check) => check.kind === 'person')
