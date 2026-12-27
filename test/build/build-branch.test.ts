import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { specPath } from '../../src/workspace/paths.js'
import { run as sh } from '../helpers/temp.js'

import { addSpecTest, approvedBuild, detectedBuild, fixed, SLUG } from './build-fixture.js'

describe('build branches', () => {
  it('refuses a branch pattern that gives an invalid branch name', async () => {
    const { repo, io } = await approvedBuild()
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        branch: '{type}..{slug}',
        checks: [{ name: 'test', command: 'node --test' }],
      }),
    )
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', 'pattern'])
    const out = io()
    expect(await run(['build', 'start', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `The branch pattern "{type}..{slug}" gives "feat..${SLUG}", which is not a valid branch name.\nNext: ask the person to fix "branch" in .wholeloop/config.json.`,
    )
  })

  it('keeps the recorded branch when the pattern changes mid-build', async () => {
    const { repo, io, state } = await approvedBuild()
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    writeFileSync(
      join(repo, '.wholeloop', 'config.json'),
      JSON.stringify({
        branch: 'other/{slug}',
        checks: [{ name: 'test', command: 'node --test' }],
      }),
    )
    addSpecTest(repo)
    writeFileSync(join(repo, 'titles.js'), fixed)
    expect(await run(['build', 'start', SLUG], io())).toBe(0)
    expect(await run(['check', '--for', SLUG], io())).toBe(0)
    expect(await run(['build', 'finish', SLUG], io())).toBe(0)
    expect(
      await run(['build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces'], io()),
    ).toBe(0)
    expect(sh(repo, 'git', ['branch', '--show-current'])).toBe(`feat/${SLUG}`)
    expect(state()).toMatchObject({ phase: 'committed', branch: `feat/${SLUG}` })
  })
})

describe('a refused wl build start', () => {
  const noScripts = JSON.stringify({ name: 'fixture' })
  const commitAll = (repo: string, message: string) => {
    sh(repo, 'git', ['add', '-A'])
    sh(repo, 'git', ['commit', '-qm', message])
  }
  type Context = Awaited<ReturnType<typeof approvedBuild>>
  const cases: [string, number, (context: Context) => Promise<string[]>][] = [
    [
      'a spec edited after approval',
      3,
      async ({ repo }) => {
        appendFileSync(specPath(repo, SLUG), '\nOne more thought.\n')
        return ['build', 'start', SLUG]
      },
    ],
    ['an invalid limit', 2, async () => ['build', 'start', SLUG, '--limit', '0']],
    [
      'uncommitted changes',
      3,
      async ({ repo }) => {
        writeFileSync(join(repo, 'scratch.txt'), 'x')
        return ['build', 'start', SLUG]
      },
    ],
    [
      'another branch',
      3,
      async ({ repo }) => {
        sh(repo, 'git', ['switch', '-qc', 'elsewhere'])
        return ['build', 'start', SLUG]
      },
    ],
    [
      'no checks to run',
      3,
      async ({ repo }) => {
        writeFileSync(join(repo, 'package.json'), noScripts)
        commitAll(repo, 'drop scripts')
        return ['build', 'start', SLUG]
      },
    ],
    [
      'no checks when resuming with a new limit',
      3,
      async ({ repo, io }) => {
        await run(['build', 'start', SLUG], io())
        writeFileSync(join(repo, 'package.json'), noScripts)
        return ['build', 'start', SLUG, '--limit', '5']
      },
    ],
  ]

  it.each(cases)('on %s changes nothing', async (name, code, arrange) => {
    const context = await (name.startsWith('no checks') ? detectedBuild() : approvedBuild())
    const { repo, store, state } = context
    const args = await arrange(context)
    const events = join(store, 'runs', state()?.id ?? '', 'events.jsonl')
    const before = {
      events: readFileSync(events, 'utf8'),
      branch: sh(repo, 'git', ['branch', '--show-current']),
      branches: sh(repo, 'git', ['branch', '--list']),
      status: sh(repo, 'git', ['status', '--porcelain']),
    }
    const out = context.io()
    expect(await run(args, out)).toBe(code)
    expect(out.stderr.join('')).not.toBe('')
    expect({
      events: readFileSync(events, 'utf8'),
      branch: sh(repo, 'git', ['branch', '--show-current']),
      branches: sh(repo, 'git', ['branch', '--list']),
      status: sh(repo, 'git', ['status', '--porcelain']),
    }).toEqual(before)
  })
})
