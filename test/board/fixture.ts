// An approved change with every kind of baseline, and a client session that keeps its own records.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { specPath, workFolder } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

export const NAME = 'launch-newsletter'
export const ROWS = [
  '| signup-rate | adoption | 2.1% (measured 2026-12-01 · site report) | up 20% | metric.signup-rate | 7 days | close on day 7 |',
  '| return-rate | adoption | none by construction | at least 10% | metric.return-rate | 30 days | close on day 30 |',
  '| page-weight | guardrail | 310 kB (declared 2026-12-01 · web team) | at most baseline +10% | metric.page-weight | one day | close at midnight |',
  '| support-requests | guardrail | not instrumented | at most 5 | person | 7 days | close on day 7 |',
]
export const plan = (rows: string[] = ROWS, goal = 'Readers can follow new posts by email.') => `---
slug: ${NAME}
status: draft
---
# Launch newsletter

## Goal
${goal}

## Context
Readers ask for a way to follow the site.

## Acceptance criteria
- [ ] The form is in every post — checked by command "true"

## Out of scope
- Paid subscriptions.

## Measurement plan
Checkpoints: D+7, D+30

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## Rollout
Flag: flag.newsletter

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 10% | always | signup-rate holds for 3 days — checked by command "bin/internal-check" | none |
| 100% | 10% exit met | always | none |

## Checks
true

## Open questions
`

type Folders = { repo: string; store: string; home: string }

function project({ repo, store, home }: Folders) {
  const env = { HOME: home, WHOLELOOP_HOME: store, PATH: process.env.PATH }
  const wl = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(repo, { ...env, ...extra })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const done = async (args: string[]) => {
    const result = await wl(args)
    if (result.code) throw new Error(`wl ${args.join(' ')}: ${result.err || result.out}`)
    return result
  }
  const state = () => {
    const found = findRun(store, repo, NAME)
    if (!found) throw new Error('no run')
    return found
  }
  return {
    repo,
    store,
    home,
    wl,
    done,
    state,
    board: (...args: string[]) => wl(['learn', NAME, '--board', ...args]),
    bind: (channel: string, source: string, ...args: string[]) =>
      done(['config', 'bind', 'board.publish', channel, source, ...args]),
    file: (name: string) => join(workFolder(repo, NAME), name),
    read: (name: string) => readFileSync(join(workFolder(repo, NAME), name), 'utf8'),
    boards: () => readRun(store, state().id).filter(({ type }) => type === 'learn.board'),
    async approve(text: string) {
      writeFileSync(specPath(repo, NAME), text)
      await done(['plan', 'approve', NAME])
    },
    /** A step that the person applied and wl read back. */
    apply(percent: number, at: string) {
      const steps = state().rollout?.steps ?? []
      const exposure = { percent, evidence: 'observed', channel: 'command' } as const
      appendEvent(
        store,
        state().id,
        repo,
        {
          type: 'rollout.updated',
          rollout: {
            flag: 'flag.newsletter',
            step: percent === 100 ? 2 : 1,
            exposure,
            due: 'decide',
            criteria: [],
            pending: null,
            decision: null,
            steps: [
              ...steps,
              {
                id: `step-${steps.length}`,
                step: 1,
                decision: percent < (steps.at(-1)?.exposure.percent ?? 0) ? 'rollback' : 'widen',
                at,
                note: 'As planned.',
                exposure,
                messages: [],
              },
            ],
            sent: [],
          },
        },
        new Date(at),
      )
    },
    /** What the person says in a session of the client, for the check that they answered. */
    said(at: number) {
      const folder = join(home, '.claude', 'projects', 'example')
      mkdirSync(folder, { recursive: true })
      const entry = {
        type: 'user',
        timestamp: new Date(at).toISOString(),
        message: { content: 'Yes.' },
      }
      writeFileSync(join(folder, 'talk.jsonl'), `${JSON.stringify(entry)}\n`)
      return { CLAUDE_CONFIG_DIR: join(home, '.claude'), CLAUDE_CODE_SESSION_ID: 'talk' }
    },
  }
}

const folders = repeatFixture(
  async () => {
    const f = {
      repo: tempRepo({ 'package.json': '{"scripts":{"test":"node --test"}}' }),
      store: tempDir(),
      home: tempDir(),
    }
    const { done, approve } = project(f)
    for (const metric of ['signup-rate', 'return-rate', 'page-weight'])
      await done(['config', 'bind', `metric.${metric}`, 'command', 'bin/internal-report 10.0.0.7'])
    await done(['plan', 'start', NAME, 'Readers follow new posts by email'])
    await approve(plan())
    return f
  },
  ({ repo, store, home }) => [repo, store, home],
)
export const fixture = async () => project(await folders())
