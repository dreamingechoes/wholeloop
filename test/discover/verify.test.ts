// Another model reads the sources of a finished brief, and its results follow the words it judged
// (#456).
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { fixture } from '../run/headless-fixture.js'
import {
  ALL,
  brief,
  briefed,
  FINDINGS,
  log,
  researchOf,
  result,
  SESSION,
  SLUG,
  turn,
  verify,
  write,
} from './verify-fixture.js'

const eventsOf = (f: Awaited<ReturnType<typeof briefed>>) =>
  readRun(f.store, findRun(f.store, f.root, SLUG)?.id ?? '')

describe('wl discover verify', () => {
  it('records a result for each finding and for the answer, from a new conversation', async () => {
    const f = await briefed()
    await f.invoke(['config', 'set', 'review-model', 'fixture/reader', '--user'])
    const { code, result: report } = await verify(f, ALL)
    expect(code, log(f)).toBe(0)
    expect(report).toMatchObject({
      schema: 'wholeloop/discover-verify@1',
      client: 'opencode',
      model: 'fixture/reader',
      tokens: 4,
      results: {
        answer: { result: 'supported' },
        findings: [
          { finding: FINDINGS[0], result: 'supported' },
          { finding: FINDINGS[1], result: 'unsupported', note: 'The line only trims.' },
          { finding: FINDINGS[2], result: 'unchecked', note: 'It is a web page.' },
        ],
      },
      next: expect.stringContaining('what is unsupported first'),
    })
    expect(report).not.toHaveProperty('problem')
    const { argv, prompt, step } = turn(f)
    expect(step).toBe('verify')
    expect(argv).not.toContain('--session')
    expect(prompt).toContain(`2. ${FINDINGS[1]}`)
    expect(prompt).toContain(`wl discover result ${SLUG} <number> supported`)
    const results = eventsOf(f).filter(({ type }) => type === 'discover.result')
    expect(results).toHaveLength(4)
    for (const { session } of results) {
      expect(session?.id).toMatch(/^fixture-\d+-verify$/)
      expect(session?.id).not.toBe(SESSION.OPENCODE_SESSION_ID)
    }
    // The checker's conversation does not become the one that holds the work.
    expect(findRun(f.store, f.root, SLUG)?.lastSession?.id).toBe(SESSION.OPENCODE_SESSION_ID)
  })

  it('gives the turn nothing but reading and its own command', async () => {
    const f = await briefed()
    await verify(f, ALL)
    const { permissions } = JSON.parse(turn(f).config)
    expect(permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
    expect(
      permissions
        .filter(({ effect }: { effect: string }) => effect === 'allow')
        .map(({ action, resource }: Record<string, string>) => `${action} ${resource}`),
    ).toEqual(['read *', 'glob *', 'grep *', 'question *', 'shell wl *'])
  })

  it.each([
    ['another brief', ['discover', 'result', 'other-brief', '1', 'supported']],
    ['another step', ['discover', 'finish', '<slug>']],
    ['a check', ['check']],
    ['a decision', ['drop', '<slug>', 'Not needed.']],
  ])('refuses %s and keeps the results', async (_name, call) => {
    const f = await briefed()
    const { code, result: report } = await verify(f, [call, ...ALL])
    expect(code).toBe(0)
    expect(log(f)).toContain(`Check call ${call.join(' ')}: 3 `)
    expect(report.results.findings[0].result).toBe('supported')
    expect(findRun(f.store, f.root, SLUG)?.phase).toBe('briefed')
  })

  it.each([
    [result(4, 'supported'), 'Name a finding from 1 to 3, or answer.'],
    [result(1, 'true'), 'The result must be one of supported, unsupported, unchecked.'],
    [result(1, 'unsupported'), 'Say what the source says with --note.'],
    [result(1, 'unchecked'), 'Say why it could not be checked with --note.'],
  ])('asks again for %j', async (call, message) => {
    const f = await briefed()
    await verify(f, [call])
    expect(log(f)).toContain(`Check call ${call.join(' ')}: 2 `)
    expect(log(f)).toContain(message)
  })

  it('refuses a result from outside a check', async () => {
    const f = await briefed()
    const call = ['discover', 'result', SLUG, '1', 'supported']
    const { code, result: refused } = await f.invoke(call, SESSION)
    expect(code).toBe(3)
    expect(refused.message).toBe('Results are recorded only by the model that checks a brief.')
  })

  it('keeps what a turn recorded before it ended early', async () => {
    const f = await briefed()
    const { code, result: report } = await verify(f, ALL.slice(0, 1), {
      WHOLELOOP_TEST_CHECK_HANG: '1',
      WHOLELOOP_CHECK_MS: '1500',
    })
    expect(code).toBe(0)
    const note = 'The check reached its limit of 2s.'
    expect(report).toMatchObject({
      problem: note,
      results: {
        answer: { result: 'unchecked', note },
        findings: [{ result: 'supported' }, { result: 'unchecked', note }, { note }],
      },
    })
    // The check is over, so nothing can be added to it.
    expect(researchOf(f)?.check?.ended).toBeDefined()
  })

  it.each([
    ['ends without a word', {}, /^The model ended the check without this result\.$/],
    [
      'has a client that fails',
      { WHOLELOOP_TEST_RUN_MODE: 'client' },
      /^The client of the check stopped: Client unavailable$/,
    ],
  ])('leaves everything unchecked when the turn %s', async (_name, extra, problem) => {
    const f = await briefed()
    const { code, result: report } = await verify(f, [], extra)
    expect(code).toBe(1)
    expect(report.problem).toMatch(problem)
    expect(report.results.findings.map(({ result }: { result: string }) => result)).toEqual([
      'unchecked',
      'unchecked',
      'unchecked',
    ])
    expect(report.next).toContain('Nothing else is needed.')
  })

  it('says when the checkout changed, and when one model did both', async () => {
    const f = await briefed()
    const names = {
      WHOLELOOP_TEST_RUN_NAMES: JSON.stringify({ providerID: 'fixture', id: 'local' }),
    }
    const { result: first } = await verify(f, ALL, { ...names, WHOLELOOP_TEST_CHECK_EDITS: '1' })
    expect(first.changedCheckout).toBe(true)
    // Nothing recorded the model of the research.
    expect(first).not.toHaveProperty('sameModel')
    const { conversation } = Object.assign(
      {},
      ...eventsOf(f).filter(({ type }) => type === 'discover.verified'),
    )
    const own = { OPENCODE_SESSION_ID: conversation.id }
    await f.invoke(['discover', 'finish', SLUG], own)
    const { result: second } = await verify(f, ALL, names)
    expect(second).not.toHaveProperty('changedCheckout')
    expect(second.sameModel).toBe(true)
  })

  it('adds the issues that the findings cite', async () => {
    const f = await briefed()
    write(f, brief(['Tabs stay. Source: #12', 'Tabs stay too. Source: #12, a comment']))
    await f.invoke(['discover', 'finish', SLUG], SESSION)
    const issue = { number: 12, title: 'Tabs in titles', body: 'Tabs are kept.', labels: [] }
    await verify(f, [], { FAKE_GH_ISSUE: JSON.stringify(issue) })
    const { prompt } = turn(f)
    expect(prompt).toContain('with the issues that they cite')
    expect(prompt.split('# #12 Tabs in titles')).toHaveLength(2)
    expect(prompt).toContain('Tabs are kept.')
    await verify(f, [], { FAKE_GH_ISSUE: 'fail' })
    expect(JSON.parse(log(f).split('\n')[1] ?? '').prompt).toContain('It could not be read:')
  })

  it('leaves a finding from a bound place unchecked, whatever the model records', async () => {
    const f = await briefed()
    const bind = ['config', 'bind', 'research.decisions', 'person', 'Ask', '--about', 'Decisions']
    expect((await f.invoke(bind)).code).toBe(0)
    const decided = 'It was decided so. Source: decisions, "Titles", 2026-11-12'
    write(f, brief([FINDINGS[0] ?? '', decided]))
    expect((await f.invoke(['discover', 'finish', SLUG], SESSION)).code).toBe(0)
    const { result: report } = await verify(f, [
      result(1, 'supported'),
      result(2, 'supported'),
      result('answer', 'supported'),
    ])
    expect(report.results).toMatchObject({
      answer: { result: 'supported' },
      findings: [
        { result: 'supported' },
        { finding: decided, result: 'unchecked', note: 'Only the research can ask decisions.' },
      ],
    })
    expect(turn(f).prompt).toContain('Leave out finding 2: its source cannot be read from here')
  })

  it('asks a bound command itself, and believes no result about one that it did not ask', async () => {
    const f = await fixture()
    const bind = (name: string, channel: string, source: string) =>
      f.invoke(['config', 'bind', `research.${name}`, channel, source, '--about', 'Use'])
    await bind('usage', 'command', 'echo 40')
    await bind('orders', 'command', 'echo 12')
    await f.invoke(['discover', 'start', SLUG, 'What happens to spaces in titles?'], SESSION)
    const used = '40 people do it. Source: usage, "Weekly", 2026-11-12'
    const sold = '12 people pay. Source: orders, "Weekly", 2026-11-12'
    write(f, brief([used, sold]))
    for (const name of ['usage', 'orders'])
      await f.invoke(['discover', 'ask', SLUG, name, 'titles'], SESSION)
    const done = await f.invoke(['discover', 'finish', SLUG], SESSION)
    expect(done.code, JSON.stringify(done.result)).toBe(0)
    const { result: report } = await verify(f, [
      ['discover', 'ask', '<slug>', 'usage', 'titles'],
      ...[result(1, 'supported'), result(2, 'supported'), result('answer', 'supported')],
    ])
    expect(report.results.findings).toEqual([
      { finding: used, result: 'supported' },
      { finding: sold, result: 'unchecked', note: 'The check did not get an answer from orders.' },
    ])
    expect(turn(f).prompt).toContain(
      `Finding 1: ask usage, with one plain command: wl discover ask ${SLUG} usage "<query>"`,
    )
  })

  it('refuses a brief that is not finished as it stands, or a client that is missing', async () => {
    const f = await briefed()
    write(f, brief(FINDINGS, 'Something else.'))
    const moved = await verify(f, ALL)
    expect(moved.code).toBe(3)
    expect(moved.result.next).toContain(`finish it again with wl discover finish ${SLUG}`)
    await f.invoke(['discover', 'finish', SLUG], SESSION)
    rmSync(join(f.log, '..', 'opencode'))
    const missing = await verify(f, ALL, { PATH: `${join(f.log, '..')}:/usr/bin:/bin` })
    expect(missing.code).toBe(3)
    expect(missing.result.next).toContain('wl config set review-client <id>')
    await f.invoke(['drop', SLUG, 'Not needed.'])
    expect((await verify(f, ALL)).result.message).toBe(`${SLUG} was dropped.`)
  })
})
