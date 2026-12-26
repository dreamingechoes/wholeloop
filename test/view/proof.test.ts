// The proof of a change is believed by people who cannot look at its record, so it must not say more
// than the record does, and must not show what nobody meant to send (#685).
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { outputSchemas } from '../../src/contracts/output.js'
import { matches } from '../../src/contracts/validate.js'
import type { NewEvent } from '../../src/state/events.js'
import { appendEvent, keepGrant } from '../../src/state/store.js'
import { cleaner, type Own } from '../../src/view/proof/clean.js'
import { parseProof, proofPage } from '../../src/view/proof/file.js'
import { STATES } from '../../src/view/proof/page.js'
import { readProof } from '../../src/view/proof/read.js'
import { run as sh } from '../helpers/temp.js'
import { minute } from '../log/log-fixture.js'
import { proof as example } from './proof-data.js'
import {
  type Change,
  CRITERIA,
  changed,
  finished,
  RUN,
  recordChange,
  results,
  SPEC,
} from './proof-fixture.js'

const HOSTILE = '</script><script>alert(1)</script><img src=x onerror=alert(1)>$& __DATA__ "`'
let change: Change
beforeAll(() => {
  change = changed()
})

/** The same repository with another record. */
const recordedAs = (events: readonly NewEvent[], spec: string | null = SPEC): Change => {
  const own = { ...change, store: join(change.store, `${Math.random()}`) }
  mkdirSync(own.store)
  recordChange(own, events, spec)
  return own
}
const read = (own: Change, output = false) =>
  readProof(RUN, { store: own.store, env: { HOME: own.store }, now: Date.now(), output })

describe('the page', () => {
  it('has its seven parts in order, its data inside and nothing to run or to ask for', () => {
    const page = proofPage(example)
    expect([...page.matchAll(/<h2>([^<]*)<\/h2>/g)].map(([, title]) => title)).toEqual([
      'What was asked',
      'How each one is proven',
      'What you have to know',
      'The review',
      'Who decided each step',
      'What happened after',
      'The commit, its files and its cost',
    ])
    expect(parseProof(page)).toEqual({ proof: example, whole: true, same: true })
    expect(page.match(/<script/g)).toHaveLength(1)
    expect(page).toContain('<script type="application/json" id="proof">')
    const style = /<style>([\s\S]*?)<\/style>/.exec(page)?.[1] ?? ''
    const policy = /Content-Security-Policy" content="([^"]*)"/.exec(page)?.[1]
    expect(policy).toBe(
      `default-src 'none'; style-src 'sha256-${createHash('sha256').update(style).digest('base64')}'; img-src data:; base-uri 'none'; form-action 'none'`,
    )
    // The only address is the name of the format of the icon.
    expect(page.replace("xmlns='http://www.w3.org/2000/svg'", '')).not.toMatch(
      /https?:|src=|@import/,
    )
    // Whoever has only a keyboard reaches every part that a narrow screen hides.
    expect(page.match(/class="scroll"/g)?.length).toBe(
      page.match(/class="scroll" role="region" aria-label="[^"]+" tabindex="0"/g)?.length,
    )
  })

  it('keeps every text as text, whatever it has inside', () => {
    const hostile = { ...example, title: HOSTILE, asked: HOSTILE, unknown: [HOSTILE] }
    const page = proofPage(hostile)
    expect(page.match(/<\/script>/g)).toHaveLength(1)
    expect(page).not.toContain('<img')
    expect(parseProof(page)?.proof).toEqual(hostile)
    expect(parseProof(page)?.whole).toBe(true)
  })

  it('tells a page whose text or data somebody changed', () => {
    const page = proofPage(example)
    expect(parseProof(page)).toMatchObject({ whole: true, same: true })
    expect(parseProof(page.replace('>Proven<', '>Proven twice<'))).toMatchObject({
      ...{ whole: false, same: false },
    })
    // Another version can draw the same data in another way, so nobody can tell.
    const drawn = page.replace(/(name="wholeloop-page" content=")[\da-f]+/, '$1abc')
    expect(parseProof(drawn)).toMatchObject({ whole: false, same: null })
    expect(parseProof('<!doctype html><title>Notes</title>')).toBeNull()
  })
})

describe('the criteria', () => {
  it('draws only a proven one as something that passed', () => {
    const proof = read(recordedAs(finished(change)))
    const states = Object.fromEntries(proof.criteria.map(({ text, state }) => [text, state]))
    expect(states).toEqual({
      [CRITERIA.proven]: 'proven',
      [CRITERIA.before]: 'held before',
      [CRITERIA.apart]: 'not compared',
      [CRITERIA.person]: 'met for a person',
      [CRITERIA.open]: 'left to a person',
      [CRITERIA.failed]: 'not met',
      [CRITERIA.unproven]: 'not proven',
    })
    // Every state is there, so none can be added without a word for it.
    expect(new Set(Object.values(states)).size).toBe(Object.keys(STATES).length)
    const drawn = proofPage(proof).split('<li class="criterion ').slice(1)
    expect(drawn).toHaveLength(7)
    for (const [index, { state, text }] of proof.criteria.entries()) {
      const row = drawn[index] ?? ''
      expect(row.startsWith(`${state.replaceAll(' ', '-')}"`), text).toBe(true)
      expect(row).toContain(STATES[state].word)
      expect(row.includes('✓'), text).toBe(state === 'proven')
      expect(row.includes('<p class="word">Proven</p>'), text).toBe(state === 'proven')
    }
  })

  it.each([
    [
      'not tried',
      'not compared',
      'sensitivity not tried: the base check failed for another reason',
    ],
    ['insensitive', 'held before', 'passes without the change'],
  ] as const)(
    'says why a test that was %s without the change proves less',
    (status, state, why) => {
      const [first] = results('')
      const own = {
        ...{ text: CRITERIA.proven, status: 'passed' as const, evidence: first?.evidence ?? '' },
        sensitivity: [
          {
            ...{ test: 'counts a repeated product once', status },
            ...(status === 'not tried'
              ? { reason: 'the base check failed for another reason: PRINTED BY THE BASE' }
              : {}),
          },
        ],
      }
      const proof = read(recordedAs(finished(change, 'person', { criteria: [own] })))
      expect(proof.criteria[0]).toMatchObject({ state, without: expect.stringContaining(why) })
      expect(proof.criteria[1]).toMatchObject({ state: 'not proven' })
      expect(proofPage(proof)).not.toContain('PRINTED')
    },
  )
})

describe('who decided', () => {
  const by = (proof: ReturnType<typeof read>) =>
    Object.fromEntries(proof.decisions.map(({ step, by }) => [step, by]))

  it('says at each step of a policy that it was not a person, and what it allowed', () => {
    const own = recordedAs([
      ...finished(change, 'policy'),
      {
        ...{ type: 'policy.merging', url: 'https://code.example.test/orders/pull/7', number: 7 },
        ...{ branch: 'main', head: change.commit, base: change.base, method: 'squash' },
        policy: {
          id: 'policy-one',
          point: 'merge',
          heard: 'policy',
          evidence: 'All of it passed.',
        },
      },
      {
        type: 'policy.merged',
        commit: 'f'.repeat(40),
        base: change.base,
        mergedAt: '2026-12-02T10:00:00.000Z',
      },
      { type: 'policy.overridden', point: 'ready', note: 'The words were wrong.' },
    ])
    keepGrant(own.store, 'policy-one', {
      ...{ id: 'policy-one', root: own.repo, grantedAt: '', changedAt: '', expiresAt: '' },
      ...{ revoked: false, until: 'ready', integration: null, points: ['spec'], kinds: ['fix'] },
      ...{ paths: ['src'], forbid: [], attempts: 3, maxDiff: 400, runs: 1, comment: false },
      ...{ tokens: { run: 1, day: 1 }, seconds: { run: 1, day: 1 } },
      review: { by: 'angles', minimum: 8, angles: [{ angle: 'tests', minimum: 8 }] },
    })
    const proof = read(own)
    expect(by(proof)).toEqual({
      spec: 'policy',
      result: 'policy',
      ready: 'policy',
      merge: 'policy',
    })
    const page = proofPage(proof)
    expect(page.match(/A policy, and not a person</g)).toHaveLength(4)
    expect(page.match(/The policy allowed:/g)).toHaveLength(4)
    expect(proof.decisions[0]?.allowed).toBe(
      'fix work in src, up to a change ready for review. Each change could use 3 attempts and 400 changed lines. Its review had to reach 8 from tests.',
    )
    expect(page).toContain('The words were wrong.')
    expect(proof.review?.reader).toBe('another model')
  })

  it('does not give a step to anybody when its record does not say who', () => {
    const events = finished(change).map((event) => {
      if (event.type === 'plan.approved') return { type: event.type, hash: 'spec' }
      if (event.type === 'build.started') return { ...event, approvals: undefined }
      if (event.type === 'build.committed') return { ...event, heard: undefined }
      return event
    }) as NewEvent[]
    expect(by(read(recordedAs(events)))).toEqual({ spec: 'not known', result: 'not known' })
    const alone = events.map((event) =>
      event.type === 'build.started' ? { ...event, approvals: 'none' } : event,
    )
    expect(by(read(recordedAs(alone)))).toEqual({ spec: 'not known', result: 'settings' })
  })

  it('names a policy that was not kept', () => {
    expect(read(recordedAs(finished(change, 'policy'))).unknown).toContain(
      'What the policy policy-one allowed was not kept.',
    )
  })
})

describe('what a reader has to know', () => {
  it('has what was altered, accepted, added and decided with nobody there', () => {
    const finding = { file: 'products.js', line: 1, note: 'The order is lost.' }
    const events = finished(change, 'person', {
      altered: [{ path: 'package.json', reason: 'its test command changed', checks: ['test'] }],
    }).flatMap((event): NewEvent[] => {
      if (event.type !== 'build.reviewed') return [event]
      const { tree } = change
      return [
        { ...event, result: { ...event.result, passed: false, findings: [finding] } },
        {
          ...{ type: 'review.accepted', heard: 'yes' },
          accepted: { review: 'read-one', tree, note: 'Nobody needs the order.' },
        },
      ]
    })
    const { notes } = read(recordedAs(events))
    expect(notes).toEqual([
      { kind: 'altered check', text: expect.stringContaining('its test command changed') },
      {
        ...{ kind: 'accepted finding', text: 'products.js:1: The order is lost.' },
        why: 'Nobody needs the order.',
      },
      { kind: 'decided alone', text: expect.stringContaining('Which name wins?') },
    ])
  })

  it('goes by the checks of the commit when the build was opened again', () => {
    const later = read(
      recordedAs([
        ...finished(change),
        { type: 'build.reopened', limit: 3 },
        {
          ...{ type: 'check.recorded', attempt: 1, passed: false, tree: 'later' },
          checks: [{ name: 'test', passed: false }],
        },
      ]),
    )
    expect(later).toMatchObject({ checked: true, checks: [{ name: 'test', passed: true }] })
    expect(later.unknown).toContain(
      'It was opened again after this commit, and what came later is not here.',
    )
  })
})

describe('earlier records', () => {
  it('writes the proof of each recorded form and names what is not known', () => {
    const own = recordedAs([])
    const id = 'trim-titles-fixture'
    const file = join(own.store, 'runs', id, 'events.jsonl')
    mkdirSync(dirname(file), { recursive: true })
    copyFileSync('test/fixtures/events/recorded.jsonl', file)
    // The record names more work than this one, and a commit that no repository has.
    const lines = readFileSync(file, 'utf8').split('\n').slice(0, 9)
    writeFileSync(file, `${lines.join('\n')}\nnot a record\n`)
    const proof = readProof(id, { store: own.store, env: { HOME: own.store }, now: Date.now() })
    expect(matches(outputSchemas['wholeloop/proof@1'], proof)).toBe(true)
    expect(proof).toMatchObject({ commit: 'c', files: [], checked: false })
    expect(proof.unknown).toEqual(
      expect.arrayContaining([
        'The repository does not have its commits now, so its files are not listed.',
        'The text of its plan was not kept.',
        'An earlier version recorded its checks, without a result for each criterion.',
        'One line of its record cannot be read.',
      ]),
    )
    expect(proof.decisions.map(({ by }) => by)).toEqual(['not known', 'not known'])
    const page = proofPage(proof)
    expect(page).not.toContain('✓')
    for (const line of proof.unknown) expect(page).toContain(line.replaceAll('"', '&quot;'))
  })
})

describe('what stays out', () => {
  const own: Own = {
    folders: ['/Users/ada/work/orders'],
    places: ['/srv/people/ada'],
    names: ['Ada Lovelace', 'ada@example.test', 'Lovelace', 'Ada', 'Áda', 'studio-7'],
  }
  it.each([
    ['/Users/ada/work/orders/src/a.js fails', 'src/a.js fails', 'paths'],
    ['in /Users/ada/work/orders.', 'in [the project].', 'paths'],
    ['cc -I/home/ada/include a.c', 'cc -I[a path of this machine] a.c', 'paths'],
    ['reads /srv/people/ada/.npmrc', 'reads [a path of this machine]', 'paths'],
    ['at /home/ada/notes.txt, then', 'at [a path of this machine], then', 'paths'],
    ['see ~/notes', 'see [a path of this machine]', 'paths'],
    ['C:\\Users\\ada\\notes', '[a path of this machine]', 'paths'],
    ['file:///Users/x/a.html', '[a path of this machine]', 'paths'],
    ['Ada Lovelace said it', "[a person's name] said it", 'names'],
    ['ask ada.l+x@example.test', "ask [a person's name]", 'names'],
    ['on studio-7', "on [a person's name]", 'names'],
    ['https://wiki.example.test/a?b=1 says', '[an address] says', 'addresses'],
    ['10.1.2.3:8080 answers', '[an address] answers', 'addresses'],
    ['git@code.example.test:orders/web.git', '[an address]', 'addresses'],
    ['localhost:3000', '[an address]', 'addresses'],
    ['db.orders.internal is down', '[an address] is down', 'addresses'],
    ['fe80::1 answers', '[an address] answers', 'addresses'],
  ] as const)('takes %s out', (text, clean, kind) => {
    const { left, text: cleaned } = cleaner(own, {})
    expect(cleaned(text)).toBe(clean)
    expect(left).toEqual({ paths: 0, names: 0, addresses: 0, secrets: 0, [kind]: 1 })
  })

  it.each([
    'The route /home shows /media/1.png and /health',
    'npm run test:unit -- a@1.2.3',
    'version 1.2.3 of std::vector, at 10:20:30',
    'Adapt the Adaptor, adamant',
    'src/users/tmp/a.js and ./tmp/b',
  ])('leaves %s as it is', (text) => {
    expect(cleaner(own, {}).text(text)).toBe(text)
  })

  it('finds none of what was marked in any part of a real change', () => {
    const { repo } = change
    sh(repo, 'git', ['config', 'user.name', 'Grace Hopper'])
    sh(repo, 'git', ['config', 'user.email', 'grace@people.example.test'])
    const SECRET = 'q1w2e3r4t5y6'
    const marks = `Grace Hopper ran it in /Users/grace/orders and ${repo}/a.js with http://10.9.8.7/x and ${SECRET}`
    const events = finished(change, 'person', {
      altered: [{ path: null, reason: marks }],
      criteria: results('').map((one) => ({ ...one, evidence: `${one.evidence} ${marks}` })),
    }).map((event): NewEvent => {
      if (event.type === 'criterion.confirmed')
        return { ...event, confirmation: { ...event.confirmation, note: marks } }
      if (event.type === 'build.reviewed') {
        const finding = { file: 'products.js', line: 1, note: marks }
        return { ...event, result: { ...event.result, passed: false, findings: [finding] } }
      }
      return event
    })
    const { tree } = change
    const more: NewEvent[] = [
      { type: 'build.answered', finding: 1, reason: marks },
      {
        type: 'review.accepted',
        heard: 'yes',
        accepted: { review: 'read-one', tree, note: marks },
      },
      { type: 'headless.replied', text: `WORDS OF A CONVERSATION ${marks}` } as NewEvent,
      { type: 'learn.recorded', decision: 'keep', note: marks, success: [], heard: 'yes' },
    ]
    const spec = SPEC.replace('An order can', `${marks}. An order can`).replace(
      '# Count each product once',
      `# ${marks}`,
    )
    const own = recordedAs([...events, ...more], spec)
    const env = { HOME: '/nowhere', ORDERS_TOKEN: SECRET }
    const proof = readProof(RUN, { store: own.store, env, now: Date.now() })
    const page = proofPage(proof)
    expect(page).toContain('Decided with no person to ask')
    for (const mark of ['Grace', 'Hopper', '/Users', repo, '10.9.8.7', SECRET, 'WORDS OF'])
      expect(page.includes(mark), mark).toBe(false)
    expect(proof.left.names).toBeGreaterThan(5)
    expect(proof.left.paths).toBeGreaterThan(proof.left.addresses)
    expect(proof.left.secrets).toBeGreaterThan(5)
    sh(repo, 'git', ['config', '--unset', 'user.name'])
    sh(repo, 'git', ['config', '--unset', 'user.email'])
  })
})
