// The order in which a step's client and model are chosen, without running anything.

import { describe, expect, it } from 'vitest'
import {
  buildChoice,
  type Choice,
  choicesFor,
  escalates,
  type Given,
  levelAbove,
  PERSONAL,
  REPOSITORY,
  resolveAngles,
  resolveChoices,
  resolveReaders,
  reviewMode,
} from '../../src/run/choice.js'
import { nextReader } from '../../src/run/reader-fallback.js'

const fallback = { client: 'claude', from: 'the default client' }
type Files = { repository?: Record<string, string>; user?: Record<string, string> }
const resolve = ({ repository, user }: Files, given?: Given) =>
  resolveChoices({ given, repository, user, fallback })
const plain = ({ client, model }: Choice) => `${client} ${model ?? 'default'}`

describe('resolveChoices', () => {
  it.each<[string, Files, Given | undefined, string, string]>([
    ['nothing chosen', {}, undefined, 'claude default', 'claude default'],
    [
      'the whole run',
      { repository: { 'run-client': 'opencode', 'run-model': 'one' } },
      undefined,
      'opencode one',
      'opencode one',
    ],
    [
      'a model for each step',
      { user: { 'plan-model': 'large', 'build-model': 'small' } },
      undefined,
      'claude large',
      'claude small',
    ],
    [
      'a step over the whole run',
      { user: { 'run-client': 'opencode', 'run-model': 'one', 'build-model': 'small' } },
      undefined,
      'opencode one',
      'opencode small',
    ],
    [
      'a personal step over the whole run of the repository',
      {
        repository: { 'run-client': 'opencode', 'run-model': 'one' },
        user: { 'plan-model': 'my' },
      },
      undefined,
      'opencode my',
      'opencode one',
    ],
    [
      'the repository over the person at the same level',
      { repository: { 'plan-model': 'team' }, user: { 'plan-model': 'my', 'build-model': 'my' } },
      undefined,
      'claude team',
      'claude my',
    ],
    [
      'a client named without a model',
      { repository: { 'run-client': 'opencode', 'run-model': 'one', 'plan-client': 'codex' } },
      undefined,
      'codex default',
      'opencode one',
    ],
    [
      'the same client named again',
      { repository: { 'run-client': 'opencode', 'run-model': 'one', 'plan-client': 'opencode' } },
      undefined,
      'opencode one',
      'opencode one',
    ],
    [
      'the repository client without the model of a personal one',
      {
        repository: { 'run-client': 'codex' },
        user: { 'run-client': 'opencode', 'run-model': 'one' },
      },
      undefined,
      'codex default',
      'codex default',
    ],
    [
      'the command over every setting',
      { repository: { 'plan-client': 'codex', 'plan-model': 'large', 'run-model': 'one' } },
      { client: 'opencode', model: 'given' },
      'opencode given',
      'opencode given',
    ],
    [
      'a client on the command without the models of others',
      { repository: { 'run-client': 'opencode', 'run-model': 'one', 'plan-model': 'large' } },
      { client: 'codex' },
      'codex default',
      'codex default',
    ],
    [
      'a model on the command for the client of each step',
      { user: { 'plan-client': 'codex', 'build-client': 'opencode', 'build-model': 'small' } },
      { model: 'given' },
      'codex given',
      'opencode given',
    ],
  ])('chooses %s', (_name, files, given, plan, build) => {
    const resolved = resolve(files, given)
    expect([plain(resolved.plan), plain(resolved.build)]).toEqual([plan, build])
  })

  it('says where each choice came from', () => {
    const { plan, build } = resolve({
      repository: { 'run-client': 'opencode' },
      user: { 'plan-model': 'large' },
    })
    expect(plan).toMatchObject({
      clientFrom: `run-client in ${REPOSITORY}`,
      modelFrom: `plan-model in ${PERSONAL}`,
    })
    expect(build).toMatchObject({ model: null, modelFrom: null })
    expect(resolve({}, { model: 'x' }).plan).toMatchObject({
      clientFrom: 'the default client',
      modelFrom: '--model',
    })
  })
})

describe('choicesFor', () => {
  const steps = {
    plan: { client: 'claude', model: 'large' },
    build: { client: 'opencode', model: 'small' },
  }
  const started = { started: '', client: 'claude', model: null, turns: [] }
  const settings = { user: { 'run-client': 'codex', 'run-model': 'later' } }

  it.each<[string, object, Given, string, string]>([
    [
      'keeps what the run started with',
      { ...started, steps },
      {},
      'claude large',
      'opencode small',
    ],
    ['reads a run without steps', { ...started, model: 'one' }, {}, 'claude one', 'claude one'],
    ['keeps a default model', started, {}, 'claude default', 'claude default'],
    [
      'changes the model of a stopped run',
      { ...started, steps },
      { model: 'new' },
      'claude new',
      'opencode new',
    ],
    [
      'changes only the steps of another client',
      { ...started, steps },
      { client: 'claude' },
      'claude large',
      'claude default',
    ],
    [
      'uses the model set for the new client',
      { ...started, steps },
      { client: 'codex' },
      'codex later',
      'codex later',
    ],
  ])('%s', (_name, headless, given, plan, build) => {
    const run = { headless } as Parameters<typeof choicesFor>[0]
    const chosen = choicesFor(run, given, resolve(settings, given)).steps
    expect([plain(chosen.plan), plain(chosen.build)]).toEqual([plan, build])
  })
})

describe('the review', () => {
  it.each<[string, Files, Given | undefined, string]>([
    ['nothing chosen', {}, undefined, 'claude default'],
    ['its own model', { user: { 'review-model': 'reader' } }, undefined, 'claude reader'],
    [
      'the repository before the person',
      { repository: { 'review-model': 'team' }, user: { 'review-model': 'mine' } },
      undefined,
      'claude team',
    ],
    [
      'the command before both',
      { repository: { 'review-model': 'team' } },
      { model: 'now' },
      'claude now',
    ],
    [
      'never the model of the build',
      { user: { 'build-client': 'codex', 'build-model': 'small' } },
      undefined,
      'claude default',
    ],
  ])('uses %s', (_name, files, given, review) => {
    expect(plain(resolve(files, given).review)).toBe(review)
  })

  it('is kept from the start of the run, and is absent while it is off', () => {
    const review = { client: 'claude', model: 'first' }
    const steps = { plan: review, build: review, review }
    const run = {
      headless: { started: '', client: 'claude', model: null, turns: [], steps },
    } as unknown as Parameters<typeof choicesFor>[0]
    const later = resolve({ user: { 'review-model': 'later' } })
    expect(choicesFor(run, {}, later, true).steps.review).toMatchObject(review)
    expect(choicesFor(run, {}, later).steps).not.toHaveProperty('review')
    expect(choicesFor({ headless: undefined }, {}, later, true).steps.review).toMatchObject({
      model: 'later',
    })
  })

  it.each([
    [{}, {}, 'off'],
    [{}, { 'run-review': 'on' }, 'on'],
    [{}, { 'run-review': 'angles' }, 'angles'],
    [{ 'run-review': 'off' }, { 'run-review': 'on' }, 'off'],
    [{ 'run-review': 'on' }, { 'run-review': 'angles' }, 'on'],
  ])('with %j here and %j for the person it is %s', (repository, user, mode) => {
    expect(reviewMode(repository, user)).toBe(mode)
  })
})

describe('the angles of a review', () => {
  const show = ({ repository, user }: Files, given?: Given) => {
    const { angles, refuter } = resolveAngles({
      angles: [{ name: 'security' }, { name: 'tests' }],
      given,
      repository,
      user,
      review: resolve({ repository, user }, given).review,
    })
    return [...angles.map(({ choice }) => choice), refuter].map(plain)
  }
  it.each<[string, Files, Given | undefined, string[]]>([
    ['nothing chosen', {}, undefined, ['claude default', 'claude default', 'claude default']],
    [
      'the reviewer of the whole review',
      { user: { 'run-model': 'one', 'review-client': 'codex', 'review-model': 'large' } },
      undefined,
      ['codex large', 'codex large', 'codex large'],
    ],
    [
      'a model for one angle',
      { user: { 'review-model': 'large', 'review.security.model': 'careful' } },
      undefined,
      ['claude careful', 'claude large', 'claude large'],
    ],
    [
      'a client for one angle, without the model of another client',
      { user: { 'review-model': 'large', 'review.security.client': 'codex' } },
      undefined,
      ['codex default', 'claude large', 'claude large'],
    ],
    [
      'the repository over the person for the same angle',
      {
        repository: { 'review.tests.model': 'team' },
        user: { 'review.tests.model': 'my', 'review.security.model': 'my' },
      },
      undefined,
      ['claude my', 'claude team', 'claude default'],
    ],
    [
      'a second look of its own',
      { user: { 'review-refute-client': 'opencode', 'review-refute-model': 'other' } },
      undefined,
      ['claude default', 'claude default', 'opencode other'],
    ],
    [
      'the command over everything',
      {
        repository: { 'review.security.client': 'codex', 'review-refute-model': 'other' },
        user: { 'review-model': 'large' },
      },
      { client: 'opencode', model: 'given' },
      ['opencode given', 'opencode given', 'opencode given'],
    ],
  ])('uses %s', (_name, files, given, expected) => {
    expect(show(files, given)).toEqual(expected)
  })

  it('lets a setting go before what the file of an angle names', () => {
    const file = '.wholeloop/angles/review/design-system.md'
    const own = { name: 'design-system', client: 'codex', model: 'eyes', file }
    const used = (user: Record<string, string>, given?: Given) =>
      resolveAngles({
        angles: [own],
        given,
        repository: {},
        user,
        review: resolve({ user }).review,
      }).angles[0]?.choice
    expect(used({ 'review-model': 'large' })).toMatchObject({
      ...{ client: 'codex', model: 'eyes', clientFrom: `client in ${file}` },
    })
    expect(used({ 'review.design-system.model': 'mine' })).toMatchObject({
      ...{ client: 'codex', model: 'mine' },
    })
    // The model of the file belongs to its own client.
    expect(used({ 'review.design-system.client': 'claude' })).toMatchObject({
      ...{ client: 'claude', model: null },
    })
    expect(used({}, { model: 'given' })).toMatchObject({ client: 'codex', model: 'given' })
  })

  it('says where each choice comes from', () => {
    const user = { 'review-client': 'codex', 'review.security.model': 'careful' }
    const { angles, refuter } = resolveAngles({
      angles: [{ name: 'security' }],
      repository: {},
      user,
      review: resolve({ user }).review,
    })
    expect(angles[0]?.choice).toMatchObject({
      clientFrom: `review-client in ${PERSONAL}`,
      modelFrom: `review.security.model in ${PERSONAL}`,
    })
    expect(refuter).toMatchObject({ clientFrom: `review-client in ${PERSONAL}`, modelFrom: null })
  })
})

describe('the level of a task', () => {
  const show = (files: Files, given?: Given) => {
    const resolved = resolve(files, given)
    return (['easy', 'normal', 'hard'] as const).map((one) => plain(buildChoice(resolved, one)))
  }
  it.each<[string, Files, Given | undefined, string[]]>([
    [
      'no level chosen',
      { user: { 'build-client': 'opencode', 'build-model': 'medium' } },
      undefined,
      ['opencode medium', 'opencode medium', 'opencode medium'],
    ],
    [
      'a client and a model for each',
      {
        user: {
          'build-model': 'medium',
          'build-easy-client': 'opencode',
          'build-easy-model': 'small',
          'build-hard-client': 'codex',
          'build-hard-model': 'large',
        },
      },
      undefined,
      ['opencode small', 'claude medium', 'codex large'],
    ],
    [
      'only a model, for the client of the build',
      { user: { 'build-client': 'opencode', 'build-easy-model': 'small' } },
      undefined,
      ['opencode small', 'opencode default', 'opencode default'],
    ],
    [
      'only a client, which does not get the model of another one',
      { user: { 'run-model': 'one', 'build-hard-client': 'opencode' } },
      undefined,
      ['claude one', 'claude one', 'opencode default'],
    ],
    [
      'the whole run below them',
      { user: { 'run-client': 'opencode', 'run-model': 'one', 'build-hard-model': 'large' } },
      undefined,
      ['opencode one', 'opencode one', 'opencode large'],
    ],
    [
      'a model on the command line over all of them',
      { user: { 'build-easy-model': 'small', 'build-hard-model': 'large' } },
      { model: 'mine' },
      ['claude mine', 'claude mine', 'claude mine'],
    ],
    [
      'a client on the command line over all of them',
      { user: { 'build-easy-client': 'opencode', 'build-easy-model': 'small' } },
      { client: 'codex' },
      ['codex default', 'codex default', 'codex default'],
    ],
    [
      'the repository before the person for the same level',
      { repository: { 'build-easy-model': 'team' }, user: { 'build-easy-model': 'small' } },
      undefined,
      ['claude team', 'claude default', 'claude default'],
    ],
    [
      'a level of the person before the build of the repository',
      { repository: { 'build-model': 'team' }, user: { 'build-easy-model': 'small' } },
      undefined,
      ['claude small', 'claude team', 'claude team'],
    ],
  ])('with %s', (_name, files, given, expected) => {
    expect(show(files, given)).toEqual(expected)
  })

  it('has something above only when a harder level builds with something else', () => {
    const steps = resolve({ user: { 'build-easy-model': 'small', 'build-model': 'medium' } })
    expect(levelAbove(steps, 'easy')?.level).toBe('normal')
    expect(levelAbove(steps, 'normal')).toBeNull()
    const skipping = resolve({ user: { 'build-hard-model': 'large' } })
    expect(levelAbove(skipping, 'easy')?.level).toBe('hard')
    expect(levelAbove(skipping, 'hard')).toBeNull()
  })

  it('is kept from the start of the run, also when it had none', () => {
    const now = resolve({ user: { 'build-easy-model': 'later' } })
    const recorded = { client: 'claude', model: null }
    const run = (levels?: { easy: Choice; hard: Choice }) =>
      ({
        headless: {
          started: '',
          ...recorded,
          steps: { plan: recorded, build: recorded, ...(levels ? { levels } : {}) },
          turns: [],
        },
      }) as Parameters<typeof choicesFor>[0]
    expect(choicesFor(run(), {}, now).steps).not.toHaveProperty('levels')
    const small = { client: 'claude', model: 'small' }
    expect(choicesFor(run({ easy: small, hard: recorded }), {}, now).steps.levels).toEqual({
      easy: small,
      hard: recorded,
    })
    expect(choicesFor({}, {}, now).steps.levels?.easy).toEqual({ client: 'claude', model: 'later' })
  })

  it.each([
    [{}, {}, true],
    [{ escalate: 'off' }, { escalate: 'on' }, false],
    [{}, { escalate: 'off' }, false],
  ])('moves up unless it is turned off %#', (repository, user, on) => {
    expect(escalates(repository, user)).toBe(on)
  })
})

describe('the readers of a research', () => {
  const FILE = { client: 'codex', model: 'file' }
  it.each<[string, Files, Given | undefined, typeof FILE | undefined, string[]]>([
    ['the client of the session', {}, undefined, undefined, ['claude default', 'claude default']],
    [
      'nothing from the settings of a run or a review',
      { user: { 'run-client': 'opencode', 'review-model': 'large' } },
      ...[undefined, undefined, ['claude default', 'claude default']],
    ] as never,
    [
      'one for the whole research',
      { user: { 'research-client': 'opencode', 'research-model': 'small' } },
      undefined,
      undefined,
      ['opencode small', 'opencode small'],
    ],
    [
      'the file of an angle over the whole research',
      { user: { 'research-client': 'opencode', 'research-model': 'small' } },
      undefined,
      FILE,
      ['codex file', 'opencode small'],
    ],
    [
      'the setting of an angle over its file',
      { user: { 'research.numbers.client': 'opencode', 'research.numbers.model': 'mine' } },
      undefined,
      FILE,
      ['opencode mine', 'claude default'],
    ],
    [
      'the repository over the person, for the same angle',
      {
        repository: { 'research.numbers.model': 'team' },
        user: { 'research.numbers.model': 'mine', 'research.code.model': 'mine' },
      },
      undefined,
      undefined,
      ['claude team', 'claude mine'],
    ],
    [
      'the command over everything',
      { repository: { 'research.numbers.model': 'team' } },
      { client: 'opencode', model: 'now' },
      FILE,
      ['opencode now', 'opencode now'],
    ],
  ])('%s', (_case, { repository, user }, given, file, expected) => {
    const angles = [{ name: 'numbers', file: 'numbers.md', ...file }, { name: 'code' }]
    expect(resolveReaders({ angles, given, repository, user, fallback }).map(plain)).toEqual(
      expected,
    )
  })
})

describe('the next reader after a known client stop', () => {
  const first = { client: 'one', model: 'writer/standard' }
  const others = [
    { client: 'one', model: 'different' },
    { client: 'two', model: null },
    { client: 'two', model: 'again' },
    { client: 'three', model: 'own:model' },
  ]
  it.each(['limit', 'sign-in'] as const)('uses each client once on %s and then waits', (kind) => {
    const problem = { kind, client: 'one' }
    expect(nextReader(first, [], problem, [])).toBeUndefined()
    expect(nextReader(first, [], problem, others)).toEqual({ client: 'two', model: null })
    const tried = [{ client: 'two', model: null }]
    expect(nextReader(first, tried, { kind, client: 'two' }, others)).toEqual(others.at(-1))
    expect(nextReader(first, others, { kind, client: 'three' }, others)).toBeUndefined()
  })
  it.each([undefined, { kind: 'service' as const }, { kind: 'base' as const }])(
    'does not move the reading on a task or environment error: %j',
    (problem) => {
      expect(nextReader(first, [], problem, others)).toBeUndefined()
    },
  )
})
