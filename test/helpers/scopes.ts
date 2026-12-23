// An approved initiative with two scopes, and the steps that take its slices to a recorded merge.
import { writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { fakeGh } from './flow.js'
import { memoryIo } from './io.js'
import { repeatFixture, tempDir, tempRepo } from './temp.js'

export const NAME = 'readers-by-email'

export const SCOPES = `## Scopes
- [ ] email-signup: Readers can subscribe from any post.
  Measured by: signup-rate, form-errors
- [ ] weekly-digest (after email-signup): Subscribers receive one email a week.
  Measured by: open-rate, form-errors`

const steps = `| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |`

export const ROLLOUT = `## Rollout
### email-signup
Flag: flag.email-signup

${steps}

### weekly-digest
Flag: flag.weekly-digest

${steps}`

export const SLICES = `## Slices
- [ ] signup-form (feat, in email-signup): Add the form to every post.
  Covers: acceptance 1; instruments signup-rate, form-errors; adds flag email-signup
- [ ] confirm-address (feat, in email-signup): Confirm the address before the first email.
  Covers: acceptance 2
- [ ] send-digest (feat, in weekly-digest): Send the posts of the week.
  Covers: acceptance 3; instruments open-rate; adds flag weekly-digest`

export const PRD = `# Follow the site by email

## Problem
Readers ask for a way to follow the site without visiting it.

## Hypothesis
Readers who get the posts by email come back more often.

## Who it is for
Readers of the site.

## Goal
Readers follow the site by email.

## Acceptance
1. A reader can subscribe from any post.
2. An address is confirmed before it receives anything.
3. Subscribers receive the posts of the week.

## Measurement plan
Checkpoints: D+0

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | 1% (measured 2026-12-01 · site report) | at least 2% | metric.signup-rate | one week | close Friday |
| form-errors | guardrail | 1% (measured 2026-12-01 · site report) | at most 5% | metric.form-errors | one day | close at midnight |
| open-rate | adoption | none by construction | at least 20% | metric.open-rate | one week | close Friday |

${ROLLOUT}

## Launch
N/A — nothing is announced.

## Risks
Addresses with a typo never get an email.

## Out of scope
Emails for a single author.

${SCOPES}

${SLICES}
`

/** The same plan as one release, with the slices one after another. */
export const WHOLE = PRD.replace(`${SCOPES}\n\n`, '')
  .replace(ROLLOUT, `## Rollout\nFlag: flag.email-signup\n\n${steps}`)
  .replace(/, in [a-z-]+\)/g, ')')
  .replace('; adds flag weekly-digest', '')

export interface ScopedProject {
  repo: string
  store: string
  dir: string
  wl(...args: string[]): Promise<{ code: number; out: string; err: string }>
  /** Writes the working copy of the PRD. */
  write(text: string): void
  /** Starts a slice, and records the pull request that wl pr would. */
  start(slug: string): Promise<void>
  /** Its pull request was merged, and wl release recorded it. */
  release(slug: string): Promise<{ code: number; out: string; err: string }>
}

async function prepare(text: string): Promise<ScopedProject> {
  const repo = tempRepo()
  const store = tempDir()
  const dir = tempDir()
  const gh = fakeGh()
  const url = 'https://github.com/example/fixture/pull/7'
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, {
      HOME: dir,
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
      EXPOSURES: dir,
      FAKE_GH_VIEW: JSON.stringify({
        url,
        number: 7,
        state: 'MERGED',
        title: 'The change',
        mergedAt: new Date(Date.now() - 60_000).toISOString(),
        mergeCommit: { oid: 'abcdef1234567890' },
      }),
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const done = async (...args: string[]) => {
    const result = await wl(...args)
    if (result.code) throw new Error(`wl ${args.join(' ')}: ${result.err}`)
  }
  const write = (content: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', NAME, 'initiative.md'), content)
  for (const flag of ['email-signup', 'weekly-digest']) {
    writeFileSync(join(dir, flag), '0%\n')
    await done('config', 'bind', `flag.${flag}`, 'command', `cat "$EXPOSURES/${flag}"`)
  }
  for (const [metric, value] of [
    ['signup-rate', '3%'],
    ['form-errors', '2%'],
    ['open-rate', '40%'],
  ])
    await done('config', 'bind', `metric.${metric}`, 'command', `echo '${value}'`)
  await done('plan', 'start', NAME, '--type', 'initiative', 'Readers follow the site by email')
  write(text)
  await done('plan', 'approve', NAME)
  return {
    repo,
    store,
    dir,
    wl,
    write,
    async start(slug) {
      await done('plan', 'start', slug, '--in', NAME, `Build ${slug}`)
      const id = findRun(store, repo, slug)?.id ?? ''
      appendEvent(store, id, repo, { type: 'pr.opened', url, number: 7 })
    },
    release: (slug) => wl('release', slug),
  }
}

const reuse = (text: string) =>
  repeatFixture(
    () => prepare(text),
    ({ repo, store, dir }) => [repo, store, dir],
  )
export const scoped = reuse(PRD)
export const whole = reuse(WHOLE)
