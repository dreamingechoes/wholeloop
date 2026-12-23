// The order in which a step's client and model are chosen, without running anything.
import { describe, expect, it } from 'vitest'
import {
  type Choice,
  choicesFor,
  type Given,
  PERSONAL,
  REPOSITORY,
  resolveChoices,
  reviewOn,
} from '../../src/run/choice.js'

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
    [{}, {}, false],
    [{}, { 'run-review': 'on' }, true],
    [{ 'run-review': 'off' }, { 'run-review': 'on' }, false],
    [{ 'run-review': 'on' }, { 'run-review': 'off' }, true],
  ])('with %j here and %j for the person is on: %s', (repository, user, on) => {
    expect(reviewOn(repository, user)).toBe(on)
  })
})
