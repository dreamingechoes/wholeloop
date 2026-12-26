// From outcome.md, the readings, steps and decisions are the ones of a change built with wl (#591).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { learnEvidence } from '../../src/against/evidence.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { daysAgo, METRICS, outcome, PURPOSE, project, ROLLOUT, SLUG } from './fixture.js'

const PERIOD = 'test -n "$WHOLELOOP_CHECKPOINT_FROM" && cat "$FOUND"'
const PERSON = '- [ ] Orders appear first — checked by the person'
const found = (source: string, channel = 'command') => ({ 'metric.found': { channel, source } })
const start = ['learn', 'start', SLUG, '--change', '7', PURPOSE]
/** Words that would claim something that nobody recorded. */
const CLAIMS = /approved by|approvals:|criteria (?:passed|met)|checks passed|all criteria/i

async function measured(options: Parameters<typeof project>[0], success = PERSON, more = METRICS) {
  const f = project(options)
  await f.ok(...start)
  f.write(outcome(success, more))
  return f
}

describe('outcome.md', () => {
  it.each([
    ['nothing written', null, 'not one wl can read|placeholder|<'],
    ['no Success', outcome(''), 'Success is empty'],
    ['a check without its form', outcome('- [ ] It works'), 'checked by'],
    [
      'a metric without a source',
      outcome('- [ ] x — checked by metric "other" at least 1'),
      'metric.other',
    ],
  ])('is refused with %s', async (_, text, reason) => {
    const f = project()
    await f.ok(...start)
    if (text !== null) f.write(text)
    const refused = await f.wl('learn', SLUG, '--no-wait')
    expect(refused.code).toBe(3)
    expect(refused.err).toMatch(new RegExp(reason))
    expect(f.state()?.outside?.hash).toBeUndefined()
    expect(await f.ok('next')).toContain('has no agreed checks yet')
  })

  it('is taken again only when it changes', async () => {
    const f = await measured({}, PERSON, '')
    await f.ok('learn', SLUG, '--no-wait')
    await f.ok('learn', SLUG, '--no-wait')
    const taken = () => f.events().filter(({ type }) => type === 'outcome.written')
    expect(taken()).toHaveLength(1)
    f.write(outcome('- [ ] Orders load — checked by command "true"'))
    expect(await f.ok('learn', SLUG, '--no-wait')).toContain('Orders load')
    expect(taken()).toHaveLength(2)
    expect(f.kept('outcome.md')).toContain('Orders load')
  })
})

it('waits for the person to agree, and says that it is not a decision yet', async () => {
  const f = await measured({}, PERSON, '')
  const home = join(f.temp, 'client')
  mkdirSync(join(home, 'projects', 'example'), { recursive: true })
  writeFileSync(
    join(home, 'projects', 'example', 'measure.jsonl'),
    '{"type":"user","timestamp":"2020-01-01T00:00:00Z","message":{"content":"Measure it."}}\n',
  )
  Object.assign(f.env, { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'measure' })
  const waiting = await f.wl('learn', SLUG, '--no-wait')
  expect(waiting.code).toBe(3)
  expect(waiting.err).toContain('they have not agreed to what outcome.md says')
  expect(waiting.err).toContain('ask the person for their agreement to its Success checks')
  expect(waiting.err).not.toContain('decision')
  expect(f.state()?.outside?.hash).toBeUndefined()
})

describe('its Success checks', () => {
  it.each([
    ['a command that passes', 'checked by command "true"', 'exited 0'],
    ['a command that fails', 'checked by command "false"', 'exited 1'],
    ['a metric', 'checked by metric "found" at least 5', 'met its target at least 5'],
    ['the person', 'checked by the person', 'for the person'],
  ])('reads %s', async (_, form, evidence) => {
    const f = await measured({ bindings: found('echo 6') }, `- [ ] It works — ${form}`, '')
    const out = await f.ok('learn', SLUG, '--no-wait')
    expect(out).toContain('It works')
    expect(out).toContain(evidence)
    expect(out).not.toMatch(CLAIMS)
    const decided = await f.ok(
      ...['learn', SLUG, '--no-wait', '--decision', 'iterate'],
      ...['--note', 'Not checked: it needs another look'],
    )
    expect(decided).toContain('Recorded: iterate.')
    expect(f.state()?.learned?.decision).toBe('iterate')
  })

  it('leads to a plan that comes after it', async () => {
    const f = await measured({}, '- [ ] It works — checked by command "false"', '')
    await refusedElsewhere('outcome/document 1', ['learn', SLUG, '--no-wait'], {
      ...{ cwd: f.repo, env: f.env },
    })
    await f.ok('learn', SLUG, '--no-wait')
    await f.ok('learn', SLUG, '--no-wait', '--decision', 'iterate', '--note', 'Too slow')
    const plan = await f.ok('plan', 'start', 'search-again', '--after', SLUG, 'Search again')
    expect(plan).toContain('Too slow')
    expect(f.state('search-again')?.after).toMatchObject({ slug: SLUG, decision: 'iterate' })
  })
})

describe('its dates', () => {
  it('counts from the merge and says how late a reading is', async () => {
    const f = await measured({ age: 40, bindings: found('echo 6') })
    await f.ok('learn', SLUG, '--baseline')
    expect(await f.ok('status')).toMatch(/D\+7 was due \d{4}-\d\d-\d\d, 33 days ago/)
    const out = await f.ok('learn', SLUG, '--no-wait')
    expect(out).toContain('D+7')
    expect(f.state()?.checkpoints?.history[0]?.anchor).toBe(f.at)
  })

  it('counts from the declared day without a commit', async () => {
    const f = project({ bindings: found('echo 6') })
    await f.ok('learn', 'start', SLUG, '--since', daysAgo(8).slice(0, 10), PURPOSE)
    f.write(outcome(PERSON, METRICS))
    expect(await f.ok('learn', SLUG, '--no-wait')).toContain('D+7')
  })
})

describe('what it was before the change', () => {
  const decide = (f: Awaited<ReturnType<typeof measured>>, ...more: string[]) =>
    f.ok(
      ...['learn', SLUG, '--no-wait', '--decision', 'keep'],
      ...['--note', 'Not checked: enough for now', ...more],
    )

  it('reads a past period when the source names one', async () => {
    const f = await measured({ bindings: found(PERIOD) })
    writeFileSync(f.files.FOUND, '5\n')
    expect(await f.ok('learn', SLUG, '--baseline')).toContain('5')
    writeFileSync(f.files.FOUND, '9\n')
    const out = await f.ok('learn', SLUG, '--no-wait')
    expect(out).toMatch(/\| found .*5 \(measured .*\| 9 \| 80% \|/)
    expect(await decide(f)).not.toContain('Not compared')
  })

  it.each([
    ['a source of the present', 'command'],
    ['a person', 'person'],
  ])('never takes today for the past with %s, and accepts a declared value', async (_, channel) => {
    const f = await measured({ bindings: found('echo 9', channel) })
    const read = await f.ok('learn', SLUG, '--baseline')
    expect(read).not.toMatch(/found[^\n]* 9\b/)
    const given = ['--metric', 'found', '--value', '5']
    expect(await f.ok('learn', SLUG, '--baseline', ...given)).toContain('declared by the person')
    if (channel === 'person') await f.ok('learn', SLUG, '--metric', 'found', '--value', '9')
    const out = await f.ok('learn', SLUG, '--no-wait')
    expect(out).toMatch(/\| found .*5 \(declared by the person\).*\| 9 \| 80% \|/)
  })

  it('says no baseline everywhere, and keeps the change without a comparison', async () => {
    const f = await measured({ bindings: found('echo 9') })
    const line =
      'Not compared with anything before the change, because there is no baseline: found.'
    expect(await f.ok('learn', SLUG, '--no-wait')).toMatch(/\| found \| adoption \| no baseline/)
    const kept = JSON.parse(await decide(f, '--json'))
    expect(kept).toMatchObject({ decision: 'keep', notCompared: ['found'] })
    const again = await f.ok('learn', SLUG, '--no-wait')
    expect(again).toContain(line)
    expect(f.kept('release.md')).toContain(line)
    expect(await f.ok('learn', SLUG, '--metric', 'found', '--value', '9').catch(() => '')).toBe('')
  })

  it('says it too when the plan has no fixed days', async () => {
    const f = await measured(
      { bindings: found('echo 9') },
      PERSON,
      METRICS.replace('Checkpoints: D+7, D+30', 'Checkpoints: none'),
    )
    const out = await f.ok('learn', SLUG, '--no-wait')
    expect(out).toContain('no baseline')
    expect(await decide(f)).toContain('Not compared with anything before the change')
  })
})

describe('its rollout', () => {
  const bindings = {
    'flag.search': {
      ...{ channel: 'command', source: 'cat "$EXPOSURE"' },
      change: 'Set {flag} to {percent}%',
    },
  }
  const rolledOut = async () => {
    const f = project({ bindings })
    await f.ok('rollout', 'start', SLUG, '--change', '7', PURPOSE)
    f.write(outcome(PERSON, ROLLOUT))
    const step = async (decision: string, percent: number) => {
      const said = await f.ok('rollout', SLUG, '--decision', decision, '--note', 'As agreed')
      expect(said).toContain(`${percent}%`)
      writeFileSync(f.files.EXPOSURE, `${percent}%\n`)
      return f.ok('rollout', SLUG, '--applied')
    }
    expect(await f.ok('rollout', SLUG)).toContain('0%')
    return { ...f, step }
  }

  it('goes from nothing to everybody, and then it is measured', async () => {
    const f = await rolledOut()
    await f.step('widen', 25)
    await f.step('widen', 100)
    expect(f.state()?.rollout?.exposure).toMatchObject({ percent: 100, evidence: 'observed' })
    await f.ok('learn', SLUG, '--no-wait')
    await f.ok(
      ...['learn', SLUG, '--no-wait', '--decision', 'keep'],
      ...['--note', 'Not checked: enough'],
    )
    const notes = await f.ok('release', '7')
    expect(notes).toContain('## Rollout progress')
    expect(notes).not.toMatch(CLAIMS)
  })

  it('goes back to nothing', async () => {
    const f = await rolledOut()
    await f.step('widen', 25)
    await f.step('rollback', 0)
    expect(f.state()?.rollout?.exposure.percent).toBe(0)
  })
})

describe('what comes with a release', () => {
  it('writes notes from what the host and Git say, and claims nothing else', async () => {
    const f = project()
    const out = await f.ok('release', '7')
    for (const text of [
      '# Look in every field',
      'Not built with wl: no criteria, checks or approval were recorded.',
      'Orders were hard to find.',
      `- ${f.commit.slice(0, 7)} feat(search): look in every field`,
      'Next: nothing.',
    ])
      expect(out).toContain(text)
    expect(out).not.toMatch(CLAIMS)
    const slug = 'pull-request-7'
    expect(await f.ok('next')).not.toContain(slug)
    for (const args of [
      ['status', '--json'],
      ['log', slug, '--json'],
      ['release', '7', '--json'],
    ])
      expect(await f.ok(...args)).not.toMatch(CLAIMS)
    expect(await f.ok('status')).toContain('not built with wl')
  })

  it('shows the errors that are new since its release', async () => {
    const tracker = `printf '[{"id":"E-1","title":"Search fails","count":3,"firstSeen":"2099-01-11T10:00:00Z"}]'`
    const f = await measured(
      { bindings: { 'errors.read': { channel: 'command', source: tracker } } },
      PERSON,
      '',
    )
    expect(await f.ok('learn', SLUG, '--no-wait')).toContain('E-1  "Search fails"')
    expect(await f.ok('learn', SLUG, '--errors')).toContain('E-1')
  })

  it('has a board, and a case made from what was read', async () => {
    const f = await measured({ bindings: found('echo 9') })
    await f.ok('learn', SLUG, '--no-wait')
    const board = await f.ok('learn', SLUG, '--board')
    for (const text of [PURPOSE, 'found', 'D+7, D+30']) expect(board).toContain(text)
    const run = f.state()
    if (!run) throw new Error('It is not recorded.')
    const facts = learnEvidence(
      run,
      f.events(),
      f.kept('outcome.md') ?? '',
      run.checkpoints?.history,
      [7, 30],
    )
    expect(facts).toContainEqual({
      text: `Goal: ${PURPOSE}`,
      label: 'written after the change',
    })
    const read = facts?.find(({ text }) => text.startsWith('found (adoption) was 9 at D+7'))
    expect(read?.text).toContain('Nothing says what it was before (')
  })

  it('stops being followed, and starts again', async () => {
    const f = project()
    await f.ok(...start)
    await f.ok('drop', SLUG, 'Nobody uses it')
    expect(f.state()?.phase).toBe('dropped')
    expect(await f.ok('next')).not.toContain(SLUG)
    await f.ok('learn', 'start', 'search-later', '--change', '7', PURPOSE)
    expect(f.state('search-later')?.phase).toBe('released')
  })
})
