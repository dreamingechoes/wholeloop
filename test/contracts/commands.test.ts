// Exercise public JSON through the same command routing and repository fixtures as a real run.
import { once } from 'node:events'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { delimiter, join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { COMMANDS } from '../../src/cli/commands.js'
import { run } from '../../src/cli/run.js'
import { outputSchemas } from '../../src/contracts/output.js'
import type { Schema } from '../../src/contracts/schema.js'
import { matches } from '../../src/contracts/validate.js'
import { approvalHash } from '../../src/plan/approval.js'
import { findGoal } from '../../src/state/goals.js'
import { saveQa } from '../../src/state/qa.js'
import { readReviews, saveReviews } from '../../src/state/reviews.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, newRunId, readRunFile, writeRunFile } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { goalText } from '../goal/goal-text.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { PRD, NAME as SCOPED } from '../helpers/scopes.js'
import { run as gitRun, IN_CHECKOUT, tempDir, tempRepo } from '../helpers/temp.js'

const brief = 'card-component-usage'
const frame = 'old-cards-linger'
const goal = 'lighter-home'
const initiative = 'retire-old-cards'
const client = Object.keys(ADAPTERS)[0] as string
const pr = { url: 'https://github.com/example/fixture/pull/7', number: 7 }
const open = { ...pr, state: 'OPEN', title: 'Trim titles', headRefOid: 'aabbccddee' }

interface Fixture {
  repo: string
  origin: string
  env: NodeJS.ProcessEnv
}

const server = createServer((_req, res) => res.end('A title.'))
const outputs: { code: number; stdout: string[]; stderr: string[] }[] = []

function writeDoc(repo: string, slug: string, name: string, text: string) {
  writeFileSync(join(repo, '.wholeloop', 'work', slug, name), text)
}

interface Case {
  name: keyof typeof outputSchemas
  args: string[]
  code?: number
  /** The decision of the person that it records, which nobody else can make from any place (#704). */
  decides?: string
  before?(fixture: Fixture): void | Promise<void>
}

const name = <T extends string>(suffix: T) => `wholeloop/${suffix}@1` as const

/** A client whose turn ends without recording anything. */
const PROBLEM = `# Old cards linger

## Problem
Old cards look different.

## Owner
The pages team decides and readers see them.

## Evidence
- Old cards render in the archive. Source: the brief.

## Unknowns
How many pages readers visit.

## Success measure
Titles keep consistent spacing.
`

function endingClient({ env }: Fixture) {
  const bin = tempDir()
  writeExecutable(join(bin, client), '#!/bin/sh\n')
  env.PATH = `${bin}${delimiter}${env.PATH}`
}
/** From here on, each command is one of a reader that wl started. */
function reading({ repo, env }: Fixture, angle: string, refutes = false) {
  const store = env.WHOLELOOP_HOME ?? ''
  const id = findRun(store, repo, 'card-usage')?.id ?? ''
  const mark = refutes ? { refutes: true as const } : {}
  appendEvent(store, id, repo, {
    type: 'discover.angle-reading',
    ...{ angle, ...mark, client, model: null, pid: 99_999_999 },
  })
  env.WHOLELOOP_HEADLESS = id
  env.WHOLELOOP_HEADLESS_STEP = 'research'
  env.WHOLELOOP_HEADLESS_CHECK = refutes ? `${angle}/refute` : angle
}

// This is one flow so all output shapes come from real recorded state. The status run has work in
// several phases, and the same PR fixture provides a preview, a close and a later merge.
/** Its fourth word is the commit, which exists once the repository does. */
const EARLIER = ['learn', 'start', 'first-titles', '--change', '', 'Titles are easy to read']

const cases: Case[] = [
  { name: 'wholeloop/setup@2', args: ['setup'] },
  { name: name('setup-try'), args: ['setup', '--try'] },
  { name: name('install'), args: ['install', client] },
  { name: name('doctor'), args: ['doctor'], code: 1 },
  { name: name('doctor'), args: ['doctor', client], code: 1 },
  { name: name('uninstall'), args: ['uninstall', client] },
  { name: name('uninstall'), args: ['uninstall', client] },
  { name: name('flow'), args: ['flow'] },
  { name: 'wholeloop/config@2', args: ['config', 'show'] },
  { name: name('rules'), args: ['rules'] },
  { name: name('guides'), args: ['guides'] },
  { name: name('guides'), args: ['guides', 'standard', 'build'] },
  { name: 'wholeloop/template@2', args: ['template', 'spec'] },
  { name: name('signal-template'), args: ['template', 'signal'] },
  { name: name('policy'), decides: 'policy/give 2', args: ['policy', 'grant'] },
  { name: name('policy-report'), args: ['policy', 'report'] },
  { name: name('factory'), args: ['factory', 'report'] },
  {
    name: name('answer'),
    decides: 'factory/answer-command 1',
    args: ['answer', 'parked-change', 'Use sentence case.'],
    before({ repo, env }) {
      const session = { client: 'opencode', id: 'fixture-parked' }
      const add = (event: Parameters<typeof appendEvent>[3]) =>
        appendEvent(env.WHOLELOOP_HOME ?? '', 'parked-change-fixture', repo, event)
      add({
        type: 'plan.started',
        slug: 'parked-change',
        workType: 'fix',
        tracker: { id: '7', title: 'Titles', body: '', url: 'https://tracker.invalid/7' },
      })
      add({ type: 'headless.started', client: 'opencode', model: null })
      add({
        type: 'headless.turn',
        turn: {
          step: 'plan',
          at: '2026-12-01T10:00:00.000Z',
          seconds: 1,
          tokens: 4,
          recorded: [],
          message: 'Which format should titles use?',
          session,
        },
      })
      add({
        type: 'headless.stopped',
        stop: {
          reason: 'person',
          step: 'plan',
          message: 'The plan turn ended without the required recorded progress.',
          next: 'wl run parked-change --reply "<answer>"',
        },
      })
      add({
        type: 'factory.escalated',
        kind: 'question',
        message: 'Which format should titles use?',
        next: 'wl answer parked-change "<answer>"',
      })
    },
  },
  { name: name('factory'), args: ['factory', 'report'] },
  { name: 'wholeloop/status@3', args: ['status'] },
  {
    name: 'wholeloop/config@2',
    args: ['config', 'bind', 'comms.readers', 'repository-skill', 'reader-notes', '--user'],
  },
  {
    name: 'wholeloop/config@2',
    args: [
      ...['config', 'bind', 'tasks.queue', 'command'],
      `printf '{"id":"%s","title":"Titles","body":"","blockedBy":[%s]}\\n' 1 '' 2 1 7 ''`,
      '--user',
    ],
  },
  { name: name('factory-next'), args: ['factory', 'next'] },
  {
    name: name('factory-accept'),
    decides: 'factory/accept 1',
    args: ['factory', 'accept', '1'],
  },
  { name: 'wholeloop/config@2', args: ['config', 'set', 'queue-authors', 'anyone', '--user'] },
  { name: name('factory-service-check'), args: ['factory', 'service', 'check'] },
  {
    name: name('factory-service'),
    args: ['factory', 'service', 'status'],
    before({ env }) {
      // Without the one of the system, so nothing of this machine is read.
      const bin = tempDir()
      for (const program of ['launchctl', 'systemctl'])
        writeExecutable(join(bin, program), '#!/bin/sh\nexit 1\n')
      env.PATH = `${bin}${delimiter}${env.PATH}`
    },
  },
  { name: name('config-detect'), args: ['config', 'detect'] },
  { name: name('config-apply'), args: ['config', 'apply', 'http-page-weight'] },
  { name: 'wholeloop/config@2', args: ['config', 'add-check', 'test', 'node --test'] },
  { name: 'wholeloop/config@2', args: ['config', 'set', 'site', '<site>'] },
  {
    name: 'wholeloop/config@2',
    args: ['config', 'bind', 'metric.signups', 'person', 'the weekly report'],
  },
  { name: name('check-list'), args: ['check', '--list'] },
  { name: 'wholeloop/check@2', args: ['check'] },
  {
    name: name('discover-start'),
    args: ['discover', 'start', brief, 'Which pages use old cards?'],
  },
  { name: name('discover-check'), args: ['discover', 'check', brief] },
  {
    name: 'wholeloop/config@2',
    args: ['config', 'bind', 'research.usage', 'command', 'echo 40', '--about', 'Weekly use'],
  },
  {
    name: name('discover-start'),
    args: ['discover', 'start', 'card-usage', 'Who uses cards?', '--sources', 'usage'],
  },
  { name: name('discover-ask'), args: ['discover', 'ask', 'card-usage', 'usage', 'cards'] },
  {
    name: name('discover-angles'),
    args: ['discover', 'angle', 'card-usage', 'numbers', '--source', 'usage', 'How many?'],
  },
  {
    name: name('discover-run'),
    args: ['discover', 'run', 'card-usage'],
    // The client ends its turn without recording anything.
    code: 1,
    before: endingClient,
  },
  {
    name: name('discover-finding'),
    args: ['discover', 'finding', 'card-usage', '--at', '"Weekly"', '--note', '40 people do.'],
    before(fixture) {
      reading(fixture, 'numbers')
    },
  },
  { name: name('discover-read'), args: ['discover', 'read', 'card-usage'] },
  {
    name: name('discover-result'),
    args: ['discover', 'result', 'card-usage', '1', 'supported'],
    before(fixture) {
      reading(fixture, 'numbers', true)
    },
  },
  {
    name: name('discover-run'),
    args: ['discover', 'run', 'card-usage'],
    before({ env }) {
      for (const variable of ['', '_STEP', '_CHECK']) delete env[`WHOLELOOP_HEADLESS${variable}`]
    },
  },
  {
    name: name('discover-finish'),
    args: ['discover', 'finish', brief],
    before({ repo }) {
      writeDoc(
        repo,
        brief,
        'brief.md',
        `# Which pages use old cards?

## Question
Which pages use old cards?

## Answer
Only the archive.

## Findings
- The archive uses old cards. Source: a search of the pages folder.

## Unknowns
Whether it builds more at runtime.
`,
      )
    },
  },
  {
    name: name('discover-verify'),
    args: ['discover', 'verify', brief],
    // The client ends its turn without recording anything.
    code: 1,
    before: endingClient,
  },
  {
    name: name('discover-result'),
    args: ['discover', 'result', brief, 'answer', 'supported'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, brief)?.id ?? ''
      appendEvent(store, id, repo, {
        type: 'discover.verifying',
        check: 'check-fixture',
        client,
        model: null,
        answer: 'Only the archive.',
        findings: [],
      })
      env.WHOLELOOP_HEADLESS = id
      env.WHOLELOOP_HEADLESS_STEP = 'verify'
      env.WHOLELOOP_HEADLESS_CHECK = 'check-fixture'
    },
  },
  {
    name: name('frame-start'),
    before({ env }) {
      for (const variable of ['', '_STEP', '_CHECK']) delete env[`WHOLELOOP_HEADLESS${variable}`]
    },
    args: ['frame', 'start', frame, '--from', brief, 'Old cards linger'],
  },
  {
    name: name('case-against'),
    args: ['frame', 'decide', frame, '--against', 'go'],
    // The client ends its turn without recording anything, and the person decides all the same.
    code: 1,
    before(fixture) {
      writeDoc(fixture.repo, frame, 'problem.md', PROBLEM)
      endingClient(fixture)
    },
  },
  {
    name: name('case-said'),
    args: ['frame', 'decide', frame, '--settles', 'Count the visits.'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, frame)?.id ?? ''
      appendEvent(store, id, repo, {
        type: 'decision.case-started',
        ...{
          case: 'case-fixture',
          option: 'go',
          evidence: [],
          client,
          model: null,
          pid: 99_999_999,
        },
      })
      env.WHOLELOOP_HEADLESS = id
      env.WHOLELOOP_HEADLESS_STEP = 'against'
      env.WHOLELOOP_HEADLESS_CHECK = 'case-fixture'
    },
  },
  {
    name: name('frame-decide'),
    decides: 'frame/command 1',
    args: ['frame', 'decide', frame, 'go', '--note', 'The archive should look consistent'],
    before({ env }) {
      for (const variable of ['', '_STEP', '_CHECK']) delete env[`WHOLELOOP_HEADLESS${variable}`]
    },
  },
  {
    name: name('plan-start'),
    args: [
      'plan',
      'start',
      initiative,
      '--type',
      'initiative',
      '--from',
      frame,
      'Retire old cards',
    ],
  },
  {
    name: name('plan-approve'),
    decides: 'plan/approve-initiative 1',
    args: ['plan', 'approve', initiative],
    before({ repo }) {
      writeDoc(
        repo,
        initiative,
        'initiative.md',
        `# Retire old cards

${prdFields('Two parts of the site use old styles.', 'Titles have one space between words.')}
## Goal
Retire old cards.

## Context
Two parts of the site use old styles.

## Slices
- [ ] ${SLUG} (fix): Titles have one space between words.
  Covers: acceptance 1
- [ ] remove-old-cards (chore): Old styles are removed.

## Out of scope
New styles.

## Open questions
`,
      )
    },
  },
  { name: name('plan-approve'), args: ['plan', 'approve', initiative] },
  {
    name: 'wholeloop/config@2',
    args: ['config', 'bind', 'tasks.track', 'person', 'the team board'],
  },
  { name: name('plan-publish'), args: ['plan', 'publish', initiative] },
  {
    name: name('plan-publish'),
    decides: 'publication/command 1',
    args: ['plan', 'publish', initiative, '--create'],
  },
  { name: 'wholeloop/config@2', args: ['config', 'bind', 'tasks.track', 'none'] },
  { name: 'wholeloop/status@3', args: ['status', initiative] },
  {
    name: name('plan-start'),
    args: ['plan', 'start', SLUG, '--in', initiative, 'Collapse spaces in titles'],
  },
  { name: name('open'), args: ['open', SLUG] },
  {
    name: name('plan-reserve'),
    decides: 'plan/reserve-command 1',
    args: ['plan', 'reserve', SLUG],
  },
  { name: name('plan-check'), args: ['plan', 'check', SLUG] },
  {
    name: name('plan-check'),
    args: ['plan', 'check', SLUG],
    before({ repo, origin }) {
      writeDoc(
        repo,
        SLUG,
        'spec.md',
        SPEC +
          `\n## Success\n- [ ] The output loads — checked by command "curl -fsS ${origin}/titles"\n`,
      )
    },
  },
  {
    // The same text was already reviewed, so no client has to start.
    name: 'wholeloop/plan-review@2',
    args: ['plan', 'review', SLUG],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, SLUG)?.id
      if (!id) throw new Error('Expected the plan.')
      const hash = approvalHash(readFileSync(specPath(repo, SLUG), 'utf8'))
      const choice = { client: 'opencode', model: null }
      const at = '2026-12-01T10:00:00Z'
      const found = {
        ...{ file: 'spec.md', line: 9, note: 'Two criteria cannot both be true.' },
        level: 'serious' as const,
      }
      saveReviews(store, repo, [
        {
          ...{ id: 'review-spec', target: `plan:${SLUG}`, url: null, head: 'a', base: 'a' },
          ...{ started: at, finished: at, seconds: 30, folder: '', intent: 'What was asked.' },
          ...{ paths: [], answers: [], findings: [], round: 1, plan: { run: id, hash } },
          angles: [
            {
              ...{ angle: 'criteria', question: 'fixture', ...choice, refuter: choice },
              ...{ read: true, score: 5 },
              findings: [{ number: 1, ...found, verdict: 'confirmed', reason: 'It says so.' }],
              turns: [{ ...choice, at, seconds: 30, tokens: 40 }],
            },
          ],
        },
      ])
      appendEvent(store, id, repo, {
        type: 'plan.reviewed',
        result: {
          ...{ review: 'review-spec', round: 1, hash, commit: 'a', aside: [] },
          scores: [{ angle: 'criteria', score: 5, ...choice }],
          findings: [{ ...found, angle: 'criteria' }],
        },
      })
    },
  },
  {
    name: name('plan-approve'),
    decides: 'plan/approve-command 1',
    args: ['plan', 'approve', SLUG],
  },
  { name: name('prepare'), args: ['prepare', SLUG, 'comms.readers'] },
  { name: name('next'), args: ['next'] },
  {
    name: name('build-start'),
    args: ['build', 'start', SLUG],
    before({ repo }) {
      gitRun(repo, 'git', ['add', '.wholeloop/config.json'])
      gitRun(repo, 'git', ['commit', '--quiet', '-m', 'declare checks and site'])
      gitRun(repo, 'git', ['push', '--quiet', 'origin', 'main'])
    },
  },
  { name: name('build-note'), args: ['build', 'note', SLUG, 'The fixture needs a stricter test'] },
  {
    name: name('build-remove'),
    args: ['build', 'remove', SLUG, 'scratch.txt'],
    before({ repo }) {
      writeFileSync(join(repo, 'scratch.txt'), 'Temporary fixture.\n')
    },
  },
  { name: name('check-list'), args: ['check', '--for', SLUG, '--list'] },
  {
    name: 'wholeloop/check@2',
    args: ['check', '--for', SLUG],
    before({ repo }) {
      writeFileSync(
        join(repo, 'titles.js'),
        "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
      )
      writeFileSync(
        join(repo, 'titles.test.js'),
        titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
      )
    },
  },
  { name: 'wholeloop/build-finish@2', args: ['build', 'finish', SLUG] },
  { name: name('policy-review'), decides: 'policy/command 3', args: ['policy', 'review', SLUG] },
  {
    // A review that did not reach its minimum, without a client that has to answer.
    name: name('review-accept'),
    decides: 'review/held 1',
    args: ['review', 'accept', SLUG, '--note', 'Nobody types a tab here.'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const { id, branch, base, limit, lastCheck } = findRun(store, repo, SLUG) ?? {}
      if (!id || !branch || !base || !limit || !lastCheck) throw new Error('Expected the build.')
      const angles = [{ angle: 'tests', minimum: 10 }]
      const gate = { minimum: 10, from: 'user' as const, rounds: 1, angles }
      appendEvent(store, id, repo, { type: 'build.started', branch, base, limit, gate })
      const choice = { client: 'opencode', model: null }
      const found = { file: 'titles.js', line: 1, note: 'Tabs stay.', angle: 'tests' }
      const result = {
        ...{ review: 'review-held', round: 1, tree: lastCheck.tree, base, passed: false },
        scores: [{ angle: 'tests', score: 5, minimum: 10, ...choice }],
        findings: [{ ...found, level: 'serious' as const }],
        ...{ aside: [], stopped: 'rounds' as const },
      }
      appendEvent(store, id, repo, { type: 'build.reviewed', result })
    },
  },
  {
    name: name('build-commit'),
    args: ['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'],
  },
  {
    name: name('build-answer'),
    args: ['build', 'answer', SLUG, '1', 'The spec leaves tabs out.'],
    before({ repo, env }) {
      const { id, commit, committedTree } = findRun(env.WHOLELOOP_HOME ?? '', repo, SLUG) ?? {}
      if (!id || !commit || !committedTree) throw new Error('Expected the committed build.')
      appendEvent(env.WHOLELOOP_HOME ?? '', id, repo, {
        type: 'headless.reviewed',
        review: 'review-fixture',
        commit,
        tree: committedTree,
        findings: [{ file: 'titles.js', line: 1, note: 'Tabs stay.' }],
      })
      appendEvent(env.WHOLELOOP_HOME ?? '', id, repo, { type: 'build.reopened' })
    },
  },
  {
    // Nothing changed and every finding has its answer, so the same commit stands.
    name: name('build-commit'),
    args: ['build', 'commit', SLUG, '--message', 'fix(titles): keep the change'],
  },
  { name: name('pr'), args: ['pr', SLUG] },
  {
    name: 'wholeloop/qa@1',
    args: ['qa', 'show', SLUG],
    before({ repo, env }) {
      const choice = { client: 'fixture', model: null }
      const pinned = {
        id: 'qa-deed12',
        target: `run:${SLUG}`,
        head: 'a',
        tree: 'b',
        base: 'c',
        round: 1,
        ...choice,
        mode: 'whole' as const,
      }
      const report = {
        ...pinned,
        state: 'passed' as const,
        criteria: [],
        findings: [],
        notices: [],
        missing: [],
        tests: [],
        cases: [],
        turns: [],
      }
      saveQa(env.WHOLELOOP_HOME ?? '', repo, [], {
        ...pinned,
        report,
        started: 'then',
        finished: 'now',
        key: 'd',
        readers: 3,
        name: SLUG,
        criteria: [],
        checks: [],
        parts: [],
        tasks: [],
        cases: {},
      })
    },
  },
  { name: name('review'), args: ['review', 'start', `fix/${SLUG}`] },
  {
    // One question that was already answered, so no client has to start.
    name: 'wholeloop/review-run@2',
    args: ['review', 'show', 'review-angles'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const record = readReviews(store, repo).at(-1)
      if (!record) throw new Error('Expected the review that was started.')
      const at = '2026-12-01T10:00:00Z'
      const refuter = { client: 'opencode', model: null }
      saveReviews(store, repo, [
        record,
        {
          ...record,
          id: 'review-angles',
          finished: at,
          seconds: 30,
          angles: [
            {
              ...{ angle: 'tests', question: 'fixture', client: 'opencode', model: null, refuter },
              ...{ read: true, score: 5 },
              findings: [
                {
                  ...{ number: 1, file: 'titles.js', line: 1, note: 'Tabs stay.' },
                  ...{ level: 'serious', verdict: 'confirmed', reason: 'It happens.' },
                },
              ],
              turns: [{ client: 'opencode', model: null, at, seconds: 30, tokens: 40 }],
            },
          ],
        },
      ])
    },
  },
  { name: name('cost-angles'), args: ['cost', '--by', 'angle'] },
  { name: name('review-angles'), args: ['review', 'angles'] },
  {
    name: name('pr-status'),
    args: ['pr', SLUG, '--status'],
    before({ env, repo }) {
      env.FAKE_GH_VIEW = JSON.stringify({
        ...open,
        headRefOid: gitRun(repo, 'git', ['rev-parse', 'HEAD']),
        baseRefOid: gitRun(repo, 'git', ['rev-parse', 'main']),
        baseRefName: 'main',
      })
    },
  },
  { name: 'wholeloop/run@2', args: ['run', SLUG] },
  {
    name: name('pr'),
    args: ['pr', SLUG],
    before({ env }) {
      env.FAKE_GH_EXISTING = JSON.stringify([{ ...pr, isDraft: true }])
    },
  },
  { name: name('build-update'), args: ['build', 'start', SLUG, '--update'] },
  { name: name('learn'), args: ['learn', SLUG, '--rehearse'] },
  {
    name: name('release'),
    args: ['release', SLUG],
    code: 1,
    before({ env }) {
      env.FAKE_GH_VIEW = JSON.stringify({ ...open, state: 'CLOSED' })
    },
  },
  {
    name: name('release'),
    args: ['release', SLUG],
    before({ env, repo }) {
      env.FAKE_GH_VIEW = JSON.stringify({
        ...open,
        state: 'MERGED',
        mergedAt: '2026-12-01T10:00:00Z',
        mergeCommit: { oid: gitRun(repo, 'git', ['rev-parse', 'HEAD']) },
      })
    },
  },
  {
    name: name('learn'),
    decides: 'learn/learn 1',
    args: ['learn', SLUG, '--no-wait', '--decision', 'keep', '--note', 'It passed'],
  },
  {
    name: name('confirm'),
    decides: 'confirm/command 1',
    args: ['confirm', SLUG, 'The titles look clear', '--note', 'They fit at the supported width.'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, SLUG)?.id ?? ''
      const plan = readRunFile(store, id, 'spec.md') ?? ''
      writeRunFile(
        store,
        id,
        'spec.md',
        plan.replace(
          '## Success',
          '## Success\n- [ ] The titles look clear — checked by the person',
        ),
      )
    },
  },
  {
    name: name('board'),
    args: ['learn', SLUG, '--board'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, SLUG)?.id ?? ''
      const plan = readRunFile(store, id, 'spec.md') ?? ''
      writeRunFile(
        store,
        id,
        'spec.md',
        `${plan}
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| tidy-titles | adoption | 40% (declared 2026-12-01 · editors) | up 20% | person | one week | Friday |
`,
      )
    },
  },
  { name: name('board'), decides: 'board/command 1', args: ['learn', SLUG, '--board', '--create'] },
  { name: name('board'), args: ['learn', SLUG, '--board', '--at', 'https://boards.invalid/7'] },
  {
    name: name('rollout'),
    decides: 'rollout/exposure 1',
    args: ['rollout', SLUG, '--exposure', '0'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const id = findRun(store, repo, SLUG)?.id ?? ''
      const plan = readRunFile(store, id, 'spec.md') ?? ''
      writeRunFile(
        store,
        id,
        'spec.md',
        `${plan}
## Rollout
Flag: flag.checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
`,
      )
    },
  },
  { name: name('lessons-retire'), args: ['lessons', '--retire', SLUG, '--note', 'Fixed'] },
  { name: name('lessons'), args: ['lessons'] },
  { name: name('cost'), args: ['cost', SLUG] },
  { name: name('cost'), args: ['cost'] },
  { name: name('cost-difficulty'), args: ['cost', '--by', 'difficulty'] },
  {
    name: name('learn-task'),
    args: ['learn', SLUG, '--next-task'],
    async before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      appendEvent(store, findRun(store, repo, SLUG)?.id ?? '', repo, {
        type: 'learn.recorded',
        ...{ decision: 'iterate', note: 'Nobody used it.', success: [] },
      })
      await run(['config', 'bind', 'tasks.track', 'command', 'echo'], memoryIo(repo, env))
    },
  },
  { name: name('plan-start'), args: ['plan', 'start', 'other-change', 'Try another change'] },
  { name: name('open'), args: ['open', SLUG, '--to', 'docs/spec-of-the-titles.md'] },
  // A change that was in the repository before wl.
  {
    name: name('outcome-start'),
    args: EARLIER,
    before({ repo }) {
      EARLIER[4] = gitRun(repo, 'git', ['rev-list', '--max-parents=0', 'main'])
    },
  },
  { name: name('outside-release'), args: ['release', 'first-titles'] },
  {
    name: name('pr-start'),
    args: ['pr', 'start', 'by-hand', '--as', 'written-by-hand'],
    before({ repo }) {
      // A branch of one commit, made without leaving the branch of the other cases.
      const commit = gitRun(repo, 'git', [
        ...['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'docs: say more'],
      ])
      gitRun(repo, 'git', ['branch', 'by-hand', commit])
    },
  },
  { name: name('drop'), args: ['drop', 'other-change', 'Leave it for later'] },
  { name: name('clean'), args: ['clean', 'other-change'] },
  // An initiative in parts, its revision, and what leaving a part out reports.
  {
    name: name('plan-start'),
    args: ['plan', 'start', SCOPED, '--type', 'initiative', 'Readers follow the site by email'],
  },
  {
    name: name('plan-approve'),
    args: ['plan', 'approve', SCOPED],
    before({ repo }) {
      writeDoc(repo, SCOPED, 'initiative.md', PRD)
    },
  },
  {
    name: name('plan-check'),
    args: ['plan', 'check', SCOPED],
    before({ repo }) {
      writeDoc(
        repo,
        SCOPED,
        'initiative.md',
        PRD.replace('weekly-digest (after email-signup)', 'weekly-digest'),
      )
    },
  },
  { name: name('plan-approve'), args: ['plan', 'approve', SCOPED] },
  { name: name('done'), args: ['done', SCOPED, '--note', 'Another team delivers it'] },
  {
    name: name('plan-start'),
    args: ['plan', 'start', 'signup-form', '--in', SCOPED, 'Add the form'],
  },
  { name: name('next'), args: ['next'] },
  { name: 'wholeloop/status@3', args: ['status', '--all'] },
  { name: name('log'), args: ['log', 'email-signup'] },
  { name: name('view'), args: ['view'] },
  { name: name('proof'), args: ['view', SLUG, '--json'] },
  {
    name: name('proof-check'),
    args: ['view', '--verify', 'proof.html', '--again', '--yes'],
    async before({ repo, env }) {
      const written = await run(['view', SLUG, '--to', 'proof.html'], memoryIo(repo, env))
      if (written !== 0) throw new Error('Expected the proof of the change.')
    },
  },
  { name: name('drop'), args: ['drop', 'weekly-digest', 'Nobody asked for it'] },
  { name: name('drop'), args: ['drop', SCOPED, 'The site closes'] },
  { name: name('log'), args: ['log'] },
  { name: name('log'), args: ['log', 'parked-change'] },
  {
    name: 'wholeloop/config@2',
    args: [
      ...['config', 'bind', 'maintenance.licenses', 'command'],
      `echo '${JSON.stringify(['a', 'b', 'c'].map((id) => ({ id, title: `Renew ${id}`, body: 'Type: docs', url: 'https://example.com/' })))}'`,
      '--user',
    ],
  },
  { name: name('maintenance'), args: ['maintain'] },
  { name: name('maintenance-item'), args: ['maintain', 'show', 'licenses', 'a'] },
  {
    name: name('maintenance-item'),
    args: ['maintain', 'dismiss', 'licenses', 'b', '--reason', 'It is not used'],
  },
  { name: name('plan-start'), args: ['maintain', 'start', 'licenses', 'a'] },
  { name: name('maintenance'), args: ['maintain', 'licenses'] },
  {
    name: 'wholeloop/config@2',
    args: [
      ...['config', 'bind', 'signals.errors', 'command'],
      `echo '${JSON.stringify(['E-1', 'E-2', 'E-3'].map((id) => ({ id, title: `Failure ${id}`, count: 2, people: 1, firstSeen: '2027-01-11', lastSeen: '2027-01-12', location: 'src/a.js:1', url: 'https://example.com/', labels: ['web'], details: 'at a.js', ...(id === 'E-3' ? { task: '7' } : {}) })))}'`,
      '--user',
    ],
  },
  { name: 'wholeloop/config@2', args: ['config', 'set', 'signals.errors.when', 'count >= 1'] },
  { name: name('signals'), args: ['signals'] },
  { name: name('signal-explained'), args: ['signals', '--explain', 'E-1'] },
  { name: name('signal'), args: ['signals', 'show', 'errors', 'E-1'] },
  {
    name: name('signal'),
    args: ['signals', 'dismiss', 'errors', 'E-2', '--reason', 'It is a known limit'],
  },
  { name: name('plan-start'), args: ['signals', 'start', 'errors', 'E-1'] },
  { name: name('signals'), args: ['signals', 'errors'] },
  {
    name: name('build-unreproduced'),
    args: ['build', 'unreproduced', 'fix-errors-e-1', '--tried', 'Ran it', '--missing', 'A title'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const run = findRun(store, repo, 'fix-errors-e-1')
      appendEvent(store, run?.id ?? '', repo, {
        ...{ type: 'build.started', branch: 'wl/fix', base: 'main', limit: 3 },
      })
    },
  },
  { name: name('signals'), args: ['signals', 'errors'] },
  { name: name('policy'), args: ['policy', 'grant', '--maintain', 'licenses=1'] },
  { name: 'wholeloop/status@3', args: ['status'] },
  { name: name('goal-start'), args: ['goal', 'start', goal, 'A light page'] },
  {
    name: name('goal-check'),
    args: ['goal', 'check', goal],
    async before({ repo, env }) {
      for (const [metric, value] of [
        ['page-weight', '412 KB'],
        ['page-errors', '0'],
      ] as const)
        await run(
          ['config', 'bind', `metric.${metric}`, 'command', `echo ${value}`],
          memoryIo(repo, { ...env }),
        )
      writeDoc(repo, goal, 'goal.md', goalText())
    },
  },
  { name: name('goal-approve'), decides: 'goal/command 2', args: ['goal', 'approve', goal] },
  { name: name('goal'), args: ['goal', goal] },
  { name: name('goals'), args: ['goal'] },
  { name: name('tour'), args: ['tour'] },
  {
    name: name('policy-rehearsal'),
    args: ['policy', 'rehearse', '--until', 'planned', '--points', 'spec'],
    // The factory cannot work without worktrees, which this repository turned off, and the trial says so.
    code: 1,
  },
  {
    name: name('goal-allow'),
    decides: 'goal/command 4',
    args: ['goal', goal, '--allow', 'smaller-page'],
    before({ repo, env }) {
      const store = env.WHOLELOOP_HOME ?? ''
      const link = { run: findGoal(store, repo, goal)?.id ?? '', slug: goal }
      const id = newRunId('smaller-page')
      const start = {
        ...{ idea: 'A smaller page', issue: null, workType: 'feat' as const },
      }
      appendEvent(store, id, repo, {
        ...{ type: 'plan.started', slug: 'smaller-page', goalOf: link, ...start },
      } as Parameters<typeof appendEvent>[3])
      appendEvent(store, id, repo, {
        ...{ type: 'build.started', branch: 'main', base: 'main', limit: 3 },
      })
      appendEvent(store, id, repo, {
        type: 'goal.unmeasured',
        unmeasured: { goal: link, kind: 'measure changed', detail: 'goal.md' },
      })
      writeDoc(repo, goal, 'goal.md', goalText({ gain: 'Smallest gain: 1' }))
    },
  },
  { name: 'wholeloop/status@3', args: ['status'] },
  { name: name('clean-folders'), args: ['clean'] },
  { name: name('error'), args: ['build', 'start', 'absent-slug'], code: 3 },
  {
    name: name('repo-moved'),
    args: ['repo', 'moved', '<old-path>'],
    // Last, because every other case runs where the repository was.
    before(fixture) {
      const to = join(tempDir(), 'moved')
      renameSync(fixture.repo, to)
      fixture.repo = to
    },
  },
]

beforeAll(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  const origin = `http://localhost:${address.port}`
  const repo = tempRepo({
    ...IN_CHECKOUT,
    'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node --test' } }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
    '.opencode/skills/reader-notes/SKILL.md':
      '---\nname: reader-notes\ndescription: Prepare a reader update.\n---\nWrite the draft.\n',
  })
  const remote = join(tempDir('wl-json-remote-'), 'origin.git')
  mkdirSync(remote)
  gitRun(remote, 'git', ['init', '--quiet', '--bare', '--initial-branch=main'])
  gitRun(repo, 'git', ['remote', 'add', 'origin', remote])
  const gh = fakeGh()
  const env = isolatedClientEnv()
  env.WHOLELOOP_HOME = tempDir()
  env.PATH = `${gh.bin}${delimiter}${env.PATH}`
  // The clients of this machine do not decide what the setup finds.
  writeExecutable(join(gh.bin, client), '#!/bin/sh\nexit 0\n')
  // Answers come from the person's terminal, even when the gate runs inside a client.
  writeFileSync(join(gh.bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n', { mode: 0o755 })
  env.FAKE_GH_VIEW = JSON.stringify(open)
  env.FAKE_GH_PREVIEW = join(tempDir(), 'preview.json')
  writeFileSync(
    env.FAKE_GH_PREVIEW,
    JSON.stringify({
      deployments: [{ id: 1 }],
      statuses: {
        1: [{ id: 1, state: 'success', environment_url: `http://127.0.0.1:${address.port}` }],
      },
    }),
  )
  const fixture = { repo, origin, env }
  for (const test of cases) {
    await test.before?.(fixture)
    const io = memoryIo(fixture.repo, { ...env })
    const args = test.args.map((arg) =>
      arg === '<site>' ? origin : arg === '<old-path>' ? repo : arg,
    )
    if (test.decides) await refusedElsewhere(test.decides, [...args, '--json'], io)
    const code = await run([...args, '--json'], io)
    expect(code, `wl ${args.join(' ')}: ${[...io.stderr, ...io.stdout].join('\n')}`).toBe(
      test.code ?? 0,
    )
    outputs.push({ code, stdout: io.stdout, stderr: io.stderr })
  }
})

afterAll(() => server.close())

it.each(cases.map((test, index) => ({ ...test, index })))(
  'wl $args emits $name',
  ({ name, index, code = 0 }) => {
    const result = outputs[index]
    expect(result).toBeDefined()
    if (!result) return
    expect(result.code, [...result.stderr, ...result.stdout].join('\n')).toBe(code)
    expect(result.stdout).toHaveLength(1)
    const json = JSON.parse(result.stdout.join(''))
    expect(json.schema).toBe(name)
    const file = new URL(`../../schemas/${name.slice('wholeloop/'.length)}.json`, import.meta.url)
    const schema = JSON.parse(readFileSync(file, 'utf8')) as Schema
    expect(matches(schema, json), JSON.stringify(json, null, 2)).toBe(true)
    expect(matches(schema, { ...json, _undeclared: true })).toBe(false)
  },
)

/** A failure, and what only a reader that wl started prints. The help of a person has neither. */
const NOT_SAID = ['error@1', 'discover-finding@1', 'discover-read@1', 'case-said@1']

it('prints what the help and the reference say that each command prints', () => {
  const said = Object.entries(COMMANDS).flatMap(([command, { forms }]) =>
    forms.flatMap(({ schemas = [] }) => schemas.map((schema) => `${command} wholeloop/${schema}`)),
  )
  const others = cases
    .filter(({ name }) => !NOT_SAID.includes(name.slice('wholeloop/'.length)))
    .map(({ args, name }) => `${args[0]} ${name}`)
    .filter((one) => !said.includes(one))
  expect(others).toEqual([])
})

it('covers every command and public output schema', () => {
  expect([...new Set(cases.map(({ args }) => args[0]))].sort()).toEqual(
    Object.keys(COMMANDS).sort(),
  )
  expect([...new Set(cases.map(({ name }) => name))].sort()).toEqual(
    Object.keys(outputSchemas).sort(),
  )
})
