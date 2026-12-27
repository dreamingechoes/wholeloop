// The PR approves launch copy. A decision prepares a flag change, and read-back records it.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../../src/cli/run.js'
import type { Io } from '../../src/shared/io.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { run as git, repeatFixture, tempDir } from '../helpers/temp.js'

export const pr = 'https://github.com/example/fixture/pull/7'
export const plan = `${SPEC}
## Success
- [ ] The checklist looks clear — checked by the person

## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| errors | guardrail | unverified — no baseline | at most 5% | metric.errors | one day | close after 100 requests |

## Rollout
Flag: flag.checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | Errors are low — checked by metric "errors" at most 5% | none |
| 100% | always | always | none |

## Launch
| Audience | Channel | Message |
| --- | --- | --- |
| support | weekly brief | Checkout will reach {percent}% of readers. |
`

export async function prepareFixture(channel: 'command' | 'person' | 'client-tool', spec = plan) {
  const temp = tempDir()
  const exposureFile = join(temp, 'exposure')
  const errorFile = join(temp, 'errors')
  const touched = join(temp, 'template-ran')
  writeFileSync(exposureFile, '0%\n')
  writeFileSync(errorFile, '1%\n')
  const { repo, remote, gh, store, io } = await committedBuild({
    spec,
    bindings: {
      'flag.checkout': {
        channel,
        source:
          channel === 'command'
            ? 'cat "$EXPOSURE_FILE"'
            : channel === 'client-tool'
              ? 'fixture.exposure'
              : 'the flag dashboard',
        ...(channel === 'client-tool'
          ? { tool: { args: '{"flag":"checkout"}', value: '$.percent' } }
          : {}),
        change: 'printf "%s" "{percent}" > "$TEMPLATE_RAN" # {flag}',
      },
      'metric.errors': { channel: 'command', source: 'cat "$ERROR_FILE"' },
      'comms.support': { channel: 'repository-skill', source: 'prepare-brief' },
    },
  })
  let body: string | null = null
  let mergedAt: string | null = null
  const head = git(repo, 'git', ['rev-parse', 'HEAD'])
  const given = (extra: NodeJS.ProcessEnv = {}) =>
    io({
      EXPOSURE_FILE: exposureFile,
      ERROR_FILE: errorFile,
      TEMPLATE_RAN: touched,
      FAKE_GH_VIEW: JSON.stringify({
        state: mergedAt ? 'MERGED' : 'OPEN',
        title: 'The checkout change',
        url: pr,
        mergedAt,
        mergeCommit: { oid: head },
        body,
      }),
      ...extra,
    })
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}, over: Partial<Io> = {}) => {
    const input = given(extra)
    const code = await run(args, { ...input, ...over })
    return { code, out: input.stdout.join('\n'), err: input.stderr.join('\n') }
  }
  return {
    repo,
    remote,
    temp,
    store,
    gh,
    exposureFile,
    errorFile,
    touched,
    invoke,
    /** What a command in a process of its own needs, so that a case can end it. */
    env: () => given().env,
    reset() {
      body = null
      mergedAt = null
    },
    merge(edited: string) {
      body = edited
      mergedAt = '2026-12-01T10:00:00Z'
    },
  }
}

const reuse = (channel: 'command' | 'person') =>
  repeatFixture(
    () => prepareFixture(channel),
    ({ repo, remote, temp, store, gh }) => [repo, remote, temp, store, gh.bin],
  )
const commandFixture = reuse('command')
const personFixture = reuse('person')

export async function fixture(channel: 'command' | 'person' | 'client-tool', spec = plan) {
  const ready =
    spec !== plan || channel === 'client-tool'
      ? await prepareFixture(channel, spec)
      : await (channel === 'command' ? commandFixture : personFixture)()
  ready.reset()
  return ready
}

export const call = ['rollout', SLUG]
export const decide = (decision: string, note: string) => [
  ...call,
  '--decision',
  decision,
  '--note',
  note,
]
