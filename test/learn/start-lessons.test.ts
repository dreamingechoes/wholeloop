// A plan or a build starts with the lessons recorded for its repository, with what failed (#107).
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findLessons, headlessLessons, startLines } from '../../src/learn/lessons.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { IN_CHECKOUT, run as sh, tempDir, tempRepo } from '../helpers/temp.js'

/** Records a build whose first attempt failed only on a criterion, with what its command printed. */
function recordCriterionFailure(store: string, repo: string, slug: string, printed: string) {
  const id = newRunId(slug)
  appendEvent(store, id, repo, { type: 'plan.started', slug, idea: slug, workType: 'feat' })
  appendEvent(store, id, repo, {
    type: 'build.started',
    branch: `feat/${slug}`,
    base: 'b',
    limit: 3,
  })
  appendEvent(store, id, repo, {
    type: 'check.recorded',
    attempt: 1,
    passed: false,
    tree: 't',
    checks: [{ name: 'lint', passed: true }],
    criteria: [
      {
        text: 'Every row is exported',
        status: 'failed',
        evidence: `command "node .wholeloop/work/${slug}/check.mjs" exited 1:${printed}`,
      },
      {
        text: 'Each total matches',
        status: 'failed',
        evidence: `command "node .wholeloop/work/${slug}/check.mjs": same result as criterion 1`,
      },
    ],
  })
}

// Runs recorded in the same millisecond have no defined order, so the two builds may come either way.
const LESSON_LINES = 5
function expectLesson(lines: string[]) {
  expect(lines[0]).toBe('Lessons from earlier builds here:')
  expect(lines[1]).toMatch(
    /^- A criterion failed on the first attempt while the checks passed, in 2 of \d+ builds\. \((export-csv, import-contacts|import-contacts, export-csv)\) \[first-attempt-criteria\]$/,
  )
  expect(lines.slice(2, 4).sort()).toEqual([
    "  export-csv: SyntaxError: Named export 'parse' not found",
    '  import-contacts: expected 12 rows, found 0',
  ])
  expect(lines[4]).toBe(
    '  Suggestion: Run each criterion command while implementing, before wl check --for, so a mistake in the change or in the command itself costs no attempt.',
  )
}

function seeded(store: string, repo: string) {
  recordCriterionFailure(
    store,
    repo,
    'export-csv',
    "\nSyntaxError: Named export 'parse' not found\nNode.js v24.22.0",
  )
  recordCriterionFailure(store, repo, 'import-contacts', ' expected 12 rows, found 0')
}

describe('the criteria lesson', () => {
  it('lists what failed in each build, on exact text', async () => {
    const store = tempDir()
    const repo = tempRepo(IN_CHECKOUT)
    seeded(store, repo)
    const out = memoryIo(repo, { WHOLELOOP_HOME: store })
    expect(await run(['lessons'], out)).toBe(0)
    const lines = out.stdout.join('\n').split('\n')
    expectLesson(['Lessons from earlier builds here:', ...lines.slice(1, LESSON_LINES)])
  })

  it('tells a headless step that wl check --for runs the criteria', () => {
    const store = tempDir()
    const repo = tempRepo(IN_CHECKOUT)
    seeded(store, repo)
    // Its client allows only wl calls, so running a criterion by hand would stop the run.
    const [lesson] = headlessLessons(findLessons(listRuns(store, { repo })))
    expect(lesson?.suggestion).toBe(
      'Only wl commands run in this step. Before wl check --for, which runs each criterion command, trace each command against the change, since a failed check costs an attempt.',
    )
  })

  it('prints nothing at the start when there is no lesson', () => {
    expect(startLines(findLessons([]))).toEqual([])
  })
})

describe('wl plan start', () => {
  it("prints this repository's lessons, and not another's", async () => {
    const store = tempDir()
    const here = tempRepo()
    const other = tempRepo()
    seeded(store, other)
    const io = (repo: string) => memoryIo(repo, { WHOLELOOP_HOME: store })
    const quiet = io(here)
    expect(await run(['plan', 'start', 'trim-names', 'Trim names'], quiet)).toBe(0)
    expect(quiet.stdout.join('\n')).not.toContain('Lessons from earlier builds here:')

    seeded(store, here)
    const loud = io(here)
    expect(await run(['plan', 'start', 'trim-emails', 'Trim emails'], loud)).toBe(0)
    const lines = loud.stdout.join('\n').split('\n')
    expectLesson(lines.slice(-LESSON_LINES - 1, -1))
    expect(lines.at(-1)).toMatch(/^Next: /)

    const json = io(here)
    expect(await run(['plan', 'start', 'trim-phones', 'Trim', '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).lessons).toHaveLength(1)
  })
})

describe('wl build start', () => {
  it("ends with this repository's lessons, and carries them in JSON", async () => {
    const { io, repo, store } = await committedBuild()
    sh(repo, 'git', ['switch', '--quiet', 'main'])
    seeded(store, repo)
    const next = 'trim-titles-twice'
    expect(await run(['plan', 'start', next, '--type', 'fix', 'Trim titles twice'], io())).toBe(0)
    writeFileSync(specPath(repo, next), SPEC.replaceAll(SLUG, next))
    expect(await run(['plan', 'approve', next], io())).toBe(0)
    const out = io()
    expect(await run(['build', 'start', next], out)).toBe(0)
    expectLesson(out.stdout.join('\n').split('\n').slice(-LESSON_LINES))
    const json = io()
    expect(await run(['build', 'start', next, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).lessons).toHaveLength(1)
  })
})
