// After release, wl learn checks what the spec's Success section names and records the person's
// decision (#90).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { approvalProblems, parseSpec } from '../../src/plan/spec.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const MERGED = JSON.stringify({
  state: 'MERGED',
  title: 'fix(titles): collapse repeated spaces',
  url: 'https://github.com/example/fixture/pull/7',
  mergedAt: '2026-12-01T09:30:00Z',
  mergeCommit: { oid: 'abcdef1234567890' },
})
const WITH_SUCCESS = SPEC.replace(
  '## Checks',
  `## Success
- [ ] Titles in the export have no repeated spaces — checked by command \`node -e "process.exit(0)"\`
- [ ] Readers stop reporting messy titles — checked by the person, in the feedback after two weeks

## Checks`,
)

async function prepareReleased(spec = WITH_SUCCESS) {
  const context = await committedBuild({ spec })
  expect(await run(['pr', SLUG], context.io())).toBe(0)
  expect(await run(['release', SLUG], context.io({ FAKE_GH_VIEW: MERGED }))).toBe(0)
  return { ...context, state: () => findRun(context.store, context.repo, SLUG) }
}

const reuseReleased = (spec: string) =>
  repeatFixture(
    () => prepareReleased(spec),
    ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
  )
const withSuccess = reuseReleased(WITH_SUCCESS)
const withoutSuccess = reuseReleased(SPEC)
const released = (spec = WITH_SUCCESS) =>
  spec === WITH_SUCCESS ? withSuccess() : spec === SPEC ? withoutSuccess() : prepareReleased(spec)

describe('the Success section', () => {
  it('is optional, and validated like the criteria when present', () => {
    expect(approvalProblems(parseSpec(SPEC))).toEqual([])
    expect(approvalProblems(parseSpec(WITH_SUCCESS))).toEqual([])
    const vague = SPEC.replace(
      '## Checks',
      '## Success\n- [ ] More readers — checked by analytics\n\n## Checks',
    )
    expect(approvalProblems(parseSpec(vague))).toEqual([
      'Success check 1 does not end with a recognised check. End it with — checked by test "<name>", — checked by command "<command>" or — checked by the person, or — checked by metric "<name>" <target>.',
    ])
  })
})

describe('wl learn', () => {
  it('shows the end of a failed Success command after release', async () => {
    const spec = SPEC.replace(
      '## Checks',
      `## Success\n- [ ] The rows load — checked by command "printf '%s\\n' 'Read the export' 'HTTP 400'; exit 1"\n\n## Checks`,
    )
    const { io } = await released(spec)
    const out = io()
    expect(await run(['learn', SLUG, '--no-wait'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('\n    Read the export\n    HTTP 400')
  })

  it('names the slice and the recorded merge count of its initiative', async () => {
    const repo = tempRepo()
    const store = tempDir()
    const initiative = 'improve-titles'
    const partOf = { run: 'initiative', slug: initiative }
    appendEvent(store, partOf.run, repo, {
      type: 'plan.started',
      slug: initiative,
      kind: 'initiative',
    })
    appendEvent(store, partOf.run, repo, {
      type: 'plan.approved',
      hash: 'spec',
      slices: [
        { slug: 'trim-titles', type: 'fix', delivers: 'Titles have no outer spaces.' },
        { slug: SLUG, type: 'fix', delivers: 'Titles have no repeated spaces.' },
        { slug: 'export-titles', type: 'feat', delivers: 'Titles can be exported.' },
      ],
    })
    for (const slug of ['trim-titles', SLUG]) {
      appendEvent(store, slug, repo, { type: 'plan.started', slug, partOf })
      appendEvent(store, slug, repo, {
        type: 'pr.merged',
        url: 'https://example.invalid/pr/1',
        number: 1,
        commit: 'abc',
        mergedAt: '2026-12-01T09:30:00Z',
      })
    }
    const out = memoryIo(repo, { WHOLELOOP_HOME: store })
    expect(await run(['learn', SLUG], out)).toBe(0)
    expect(out.stdout.join('\n')).toBe(
      [
        'Slice 2 of 3 of improve-titles: Titles have no repeated spaces.',
        '2 of 3 slices merged.',
        'The spec says nothing about how to tell whether the change succeeded.',
        `Next: ask the person whether to keep the change, iterate on it or remove it, then run wl learn ${SLUG} --decision <keep|iterate|remove> --note "<why>"`,
      ].join('\n'),
    )
  })

  it('runs the success commands, lists the person checks, and records a decision', async () => {
    const { store, io, state } = await released()
    const look = io()
    expect(await run(['learn', SLUG], look)).toBe(0)
    expect(look.stdout.join('\n')).toBe(
      [
        'Success:',
        '  ✓ Titles in the export have no repeated spaces: command `node -e "process.exit(0)"` exited 0',
        '  ◦ Readers stop reporting messy titles: for the person, in the feedback after two weeks',
        `Run wl confirm ${SLUG} 'Readers stop reporting messy titles — checked by the person, in the feedback after two weeks' --note "<what the person saw>".`,
        `Next: ask the person whether to keep the change, iterate on it or remove it, then run wl learn ${SLUG} --decision <keep|iterate|remove> --note "<why>"`,
      ].join('\n'),
    )
    expect(state()?.phase).toBe('released')
    // The check is recorded, so wl cost counts it in the learn step (#153).
    expect(readFileSync(join(store, 'runs', state()?.id ?? '', 'events.jsonl'), 'utf8')).toContain(
      '"type":"learn.checked"',
    )

    const refused = io()
    expect(
      await run(
        ['learn', SLUG, '--decision', 'keep', '--note', 'no reports since release'],
        refused,
      ),
    ).toBe(3)
    expect(refused.stderr.join('\n')).toContain(`wl confirm ${SLUG}`)
    expect(
      await run(
        [
          'confirm',
          SLUG,
          'Readers stop reporting messy titles',
          '--note',
          'No reports since release.',
        ],
        io(),
      ),
    ).toBe(0)
    const decide = io()
    expect(
      await run(
        ['learn', SLUG, '--decision', 'keep', '--note', 'no reports since release'],
        decide,
      ),
    ).toBe(0)
    expect(decide.stdout.at(-1)?.split('\n').at(-1)).toBe(
      'Recorded: keep. Reason: no reports since release',
    )
    expect(state()).toMatchObject({
      phase: 'learned',
      learned: { decision: 'keep', note: 'no reports since release' },
    })
    const events = readFileSync(join(store, 'runs', state()?.id ?? '', 'events.jsonl'), 'utf8')
    expect(events).toContain('"type":"learn.recorded"')
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain('keep: no reports since release')
  })

  it('accepts a decision with an explicit reason for an unchecked Success line', async () => {
    const { io } = await released()
    const out = io()
    expect(
      await run(
        [
          'learn',
          SLUG,
          '--decision',
          'iterate',
          '--note',
          'Not checked: the feedback window has not ended.',
        ],
        out,
      ),
    ).toBe(0)
    expect(out.stdout.join('\n')).toContain('Recorded: iterate.')
  })

  it('records a check and reading from the reply before a learn decision', async () => {
    const spec = SPEC.replace(
      '## Checks',
      `## Success
- [ ] Readers report fewer errors — checked by command \`printf 'checked\\n' >> "$CHECK_COUNT"\` and metric "bounce" at most 90% and the person

## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| bounce | guardrail | 90% (declared 2026-12-01 · report) | at most 90% | person: report | day | Friday |

## Checks`,
    )
    const f = await released(spec)
    const home = tempDir()
    const folder = join(home, 'projects', 'example')
    mkdirSync(folder, { recursive: true })
    const count = join(home, 'checks')
    const env = {
      CLAUDE_CONFIG_DIR: home,
      CLAUDE_CODE_SESSION_ID: 'learn-inputs',
      CHECK_COUNT: count,
    }
    const invoke = async (...args: string[]) => {
      const out = f.io(env)
      const code = await run(args, out)
      expect(code, out.stderr.join('\n')).toBe(0)
    }
    await invoke('learn', SLUG, '--no-wait')
    writeFileSync(
      join(folder, 'learn-inputs.jsonl'),
      JSON.stringify({
        type: 'user',
        timestamp: new Date(Date.now() + 1).toISOString(),
        message: { content: 'Readers report fewer errors. Bounce is 89%. Keep it.' },
      }) + '\n',
    )
    await invoke(
      'confirm',
      SLUG,
      'Readers report fewer errors',
      '--note',
      'No new support reports.',
    )
    await invoke('learn', SLUG, '--metric', 'bounce', '--value', '89%')
    await invoke(
      'learn',
      SLUG,
      '--decision',
      'keep',
      '--note',
      'The evidence meets the target.',
      '--no-wait',
    )
    expect(f.state()?.learned?.decision).toBe('keep')
    expect(readFileSync(count, 'utf8')).toBe('checked\nchecked\n')
  })

  it.each([
    ['It works in production.', 'Recorded: keep. Reason: It works in production.'],
    ['Readers asked for it!', 'Recorded: keep. Reason: Readers asked for it!'],
  ])('quotes the note %j as given', async (note, line) => {
    const { io } = await released(SPEC)
    const out = io()
    expect(await run(['learn', SLUG, '--decision', 'keep', '--note', note], out)).toBe(0)
    expect(out.stdout.join('\n').split('\n').at(-1)).toBe(line)
  })

  it('says when the spec has no Success section, and still records a decision', async () => {
    const { io } = await released(SPEC)
    const out = io()
    expect(await run(['learn', SLUG, '--decision', 'iterate'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'The spec says nothing about how to tell whether the change succeeded.\nRecorded: iterate.',
    )
    expect(out.stdout.join('\n')).toContain(`Next: plan it now with /wl-plan --after ${SLUG}`)
  })

  it('refuses a run that is not released, and an unknown decision', async () => {
    const { io } = await committedBuild()
    const early = io()
    expect(await run(['learn', SLUG], early)).toBe(3)
    expect(early.stderr.join('')).toBe(`${SLUG} is not released yet.\nNext: wl pr ${SLUG}`)
    const bad = io()
    expect(await run(['learn', SLUG, '--decision', 'maybe'], bad)).toBe(2)
    expect(bad.stderr.join('')).toContain(
      'The decision must be one of continue, keep, iterate, remove.',
    )
  })
})
