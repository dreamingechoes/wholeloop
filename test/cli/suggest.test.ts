// A mistyped name gets the one that was meant, and nothing more happens (#509).

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli/commands.js'
import { run } from '../../src/cli/run.js'
import { usageOf } from '../../src/shared/command.js'
import { closest, formsOf } from '../../src/shared/suggest.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

describe('the closest name', () => {
  const names = ['status', 'start', 'approve', 'drop', 'pr', 'model', 'models']
  it.each([
    ['a missing letter', 'aprove', ['approve']],
    ['an extra one', 'statuss', ['status']],
    ['another one', 'atart', ['start']],
    ['two swapped', 'satrt', ['start']],
    ['capitals', 'Status', ['status']],
    ['two equally close', 'modes', ['model', 'models']],
    ['far from everything', 'frobnicate', []],
    ['a short word', 'xy', []],
    ['an empty word', '', []],
  ])('%s', (_name, word, expected) => {
    expect(closest(word, names)).toEqual(expected)
  })

  it('gives none when more than two are equally close', () => {
    expect(closest('bat', ['cat', 'hat', 'rat'])).toEqual([])
  })
})

it('knows which commands take a form, and which take something else there', () => {
  const forms = (name: string) => formsOf(usageOf(COMMANDS[name] ?? { forms: [] }))
  expect(forms('plan')).toEqual(['start', 'check', 'review', 'reserve', 'approve', 'publish'])
  expect(forms('policy')).toEqual(expect.arrayContaining(['grant', 'show', 'revoke', 'extend']))
  for (const name of ['status', 'run', 'rollout', 'learn', 'clean', 'pr'])
    expect(forms(name), name).toEqual([])
})

function place() {
  const repo = tempRepo({ 'a.txt': 'a\n' })
  const store = tempDir()
  const call = async (args: string[], cwd = repo) => {
    const io = memoryIo(cwd, {
      ...isolatedClientEnv(),
      WHOLELOOP_HOME: store,
      WHOLELOOP_WORKSPACE: 'repository',
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { repo, store, call }
}

describe('a name that wl does not know', () => {
  // Each kind: a missing letter, an extra one, two swapped, two equally close and one far away.
  const table: [string, number, [string[], string][]][] = [
    [
      'command',
      2,
      [
        [['staus'], 'Unknown command "staus". Did you mean status?\nNext: run wl status, or'],
        [['reviiew'], 'Did you mean review?'],
        [['biuld'], 'Did you mean build?'],
        [['lean'], 'Did you mean clean or learn?\nNext: run wl clean or wl learn, or wl --help'],
        [['frobnicate'], 'Unknown command "frobnicate".\nNext: run wl --help'],
      ],
    ],
    [
      'form',
      2,
      [
        [['plan', 'aprove', 'x'], 'Unknown form "aprove" of wl plan. Did you mean approve?'],
        [['build', 'finishh', 'x'], 'Did you mean finish?'],
        [['frame', 'satrt', 'x'], 'Did you mean start?'],
        [['policy', 'revokw'], 'Did you mean revoke?'],
        [['plan', 'archive'], 'Choose start, check, review, reserve, approve or publish.'],
      ],
    ],
    [
      'option',
      2,
      [
        [['status', '--jsn'], 'Unknown option --jsn. Did you mean --json?\nNext: run it as wl'],
        [['log', '--sincee=x'], 'Did you mean --since?'],
        [['status', '--lal'], 'Did you mean --all?'],
        [['status', '--hepl'], 'Did you mean --help?'],
        [['status', '--everything'], "Unknown option '--everything'"],
      ],
    ],
    [
      'setting',
      3,
      [
        [
          ['config', 'set', 'aprovals', 'none'],
          'Unknown setting aprovals. Did you mean approvals?\nNext: run it again with the right name.',
        ],
        [['config', 'set', 'chainn', 'on'], 'Did you mean chain?'],
        [['config', 'set', 'brnach', 'x'], 'Did you mean branch?'],
        [['config', 'set', 'colour', 'on'], 'The settings are approvals, branch,'],
      ],
    ],
    [
      'integration point',
      2,
      [
        [
          ['config', 'bind', 'metrc.signup-rate', 'command', 'true'],
          'Unknown integration point metrc.signup-rate. Did you mean metric.signup-rate?',
        ],
        [['config', 'bind', 'prd.importt', 'command', 'true'], 'Did you mean prd.import?'],
        [['config', 'bind', 'tasks.qeuue', 'command', 'true'], 'Did you mean tasks.queue?'],
        [['config', 'bind', 'weather', 'command', 'true'], 'Use an integration point such as'],
      ],
    ],
  ]
  it.each(table)('%s', async (_kind, code, cases) => {
    const { repo, store, call } = place()
    for (const [args, expected] of cases) {
      const answer = await call(args)
      expect(answer.code, args.join(' ')).toBe(code)
      expect(answer.err).toContain(expected)
      expect(answer.out).toBe('')
    }
    expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
    expect(existsSync(join(store, 'runs'))).toBe(false)
  })

  it('leaves a name that is right, and wrong for another reason, with its own message', async () => {
    const { call } = place()
    expect((await call(['plan', 'approve'])).err).toContain('Name one spec.')
    expect((await call(['config', 'bind', 'metric.Bad Name', 'command', 'true'])).err).toContain(
      'Use an integration point such as',
    )
  })

  it('prints one error object with --json', async () => {
    const { call } = place()
    const { code, out, err } = await call(['staus', '--json'])
    expect({ code, err, ...JSON.parse(out) }).toEqual({
      err: '',
      schema: 'wholeloop/error@1',
      code: 2,
      message: 'Unknown command "staus". Did you mean status?',
      next: 'run wl status, or wl --help to see every command.',
    })
  })
})

it('names only work of this repository, and of the kind that was asked for', async () => {
  const { repo, store, call } = place()
  const other = tempRepo({ 'b.txt': 'b\n' })
  await call(['plan', 'start', 'tidy-titles', 'Tidy the titles'])
  await call(['discover', 'start', 'title-length', 'How long are the titles?'])
  await call(['plan', 'start', 'export-notes', 'Export the notes'], other)
  const recorded = () => readdirSync(join(store, 'runs')).sort()
  const before = recorded()
  for (const args of [
    ['plan', 'approve', 'tidy-title'],
    ['build', 'start', 'tidy-title'],
    ['status', 'tidy-title'],
    ['log', 'tidy-title'],
    ['drop', 'tidy-title', 'not needed'],
    ['pr', 'tidy-title'],
  ]) {
    const answer = await call(args)
    expect(answer.code, args.join(' ')).toBe(3)
    expect(answer.err).toMatch(
      /^No (work|plan) named tidy-title here\. Did you mean tidy-titles\?\nNext: run it again with the right name\./,
    )
  }
  expect((await call(['discover', 'check', 'title-lenght'])).err).toContain('mean title-length?')
  // Each of these is close to something that is not here, or that is not a plan.
  for (const slug of ['export-note', 'title-lengths'])
    expect((await call(['plan', 'approve', slug])).err).toBe(
      `No plan named ${slug} here.\nNext: wl plan start ${slug} "<idea>"`,
    )
  expect(recorded()).toEqual(before)
  expect(JSON.parse((await call(['status', '--json'])).out).runs).toHaveLength(2)
  expect(existsSync(join(repo, '.wholeloop/work/tidy-title'))).toBe(false)
})
