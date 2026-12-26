// The page of a change is worth what a reader can check of it (#686): in another clone, without the
// records of whoever made it, and without running anything that the page brings.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { HEADLESS } from '../../src/shared/headless.js'
import { parseProof, proofPage } from '../../src/view/proof/file.js'
import { readProof } from '../../src/view/proof/read.js'
import type { Proof } from '../../src/view/proof/report.js'
import { run as sh, tempDir } from '../helpers/temp.js'
import {
  type Change,
  CRITERIA,
  changed,
  finished,
  RUN,
  recordChange,
  SLUG,
  terminal,
} from './proof-fixture.js'

const CHECKS = `const list = require('./products.js')
const ok = list([1, 1]).length === 1
console.log(ok ? 'ok 1 - counts a repeated product once' : 'not ok 1 - counts a repeated product once')
console.log('ok 2 - an empty order is 0')
process.exit(ok ? 0 : 1)
`
const config = (...checks: string[]) =>
  JSON.stringify({
    checks: checks.map((command, index) => ({ name: `test${index || ''}`, command })),
  })

let change: Change
let proof: Proof
beforeEach(() => {
  change = changed({
    '.wholeloop/config.json': config('node checks.js'),
    'checks.js': CHECKS,
    'other.js': '// other\n',
  })
  recordChange(change, finished(change))
  const { store } = change
  proof = readProof(RUN, { store, env: { HOME: store }, now: Date.now() })
})
const git = (...args: string[]) => sh(change.repo, 'git', args)
const commit = (path: string, text: string, subject: string) => {
  writeFileSync(join(change.repo, path), text)
  git('add', '-A')
  git('commit', '--quiet', '-m', subject)
}
const branch = `fix/${SLUG}`
const squash = (subject = 'fix: count each product once (#7)', meanwhile = () => {}) => {
  git('merge', '--quiet', '--squash', branch)
  meanwhile()
  git('add', '-A')
  git('commit', '--quiet', '-m', subject)
}

/** The page in a clone of somebody else, who has only what is in the main branch. */
function reader(page = proofPage(proof), ...clone: string[]) {
  const place = join(tempDir(), 'clone')
  sh(change.repo, 'git', ['clone', '--quiet', ...clone, `file://${change.repo}`, place])
  const folder = tempDir()
  const file = join(folder, 'proof.html')
  writeFileSync(file, page)
  const wl = terminal({ ...change, repo: place, store: join(folder, 'store') })
  return {
    ...{ place, file, folder, wl },
    async verify(...args: string[]) {
      const { code, out, err } = await wl(['view', '--verify', file, '--json', ...args])
      if (!out.startsWith('{')) throw new Error(`${code} ${err}`)
      return { code, ...JSON.parse(out) }
    },
  }
}
/** Whoever makes its digest again has a page that is whole. */
const sealed = (page: string) => {
  const open = page.replace(/sha256-[\da-f]{64}/, '__DIGEST__')
  return open.replace('__DIGEST__', `sha256-${createHash('sha256').update(open).digest('hex')}`)
}
const redrawn = (page: string) =>
  sealed(page.replace(/(name="wholeloop-page" content=")[\da-f]+/, '$1abc'))
const short = (name: string) => git('rev-parse', name).slice(0, 7)

describe('where the change is', () => {
  it('says that the commit has the files, and that main does not have them yet', async () => {
    const { verify, wl, file, folder } = reader()
    expect(await verify()).toMatchObject({
      ...{ code: 0, speaks: true, text: 'same', files: 'same' },
      merged: { state: 'not there', branch: 'main' },
    })
    const { out } = await wl(['view', '--verify', file])
    expect(out.split('\n')).toEqual([
      `${SLUG}, checked on 2026-12-01.`,
      `  ✓ Commit ${change.commit.slice(0, 7)} has exactly the files that were checked.`,
      '  · Its change is not in main of this clone.',
      '  This says which files were checked. It does not say who wrote the page.',
      `To run its checks again on that commit: wl view --verify ${file} --again`,
    ])
    // Reading a page keeps nothing about it.
    expect(readdirSync(folder)).toEqual(['proof.html'])
  })

  it.each([
    ['a squash', () => squash()],
    ['a merge commit', () => git('merge', '--quiet', '--no-ff', '-m', 'Merge it', branch)],
    ['a rebase', () => git('merge', '--quiet', '--ff-only', branch)],
  ])('finds the same files after %s', async (_, merge) => {
    merge()
    commit('later.js', '// later\n', 'feat: later')
    expect(await reader().verify()).toMatchObject({
      ...{ code: 0, speaks: true, files: 'same' },
      merged: { state: 'same files', branch: 'main', commit: git('rev-parse', 'HEAD~1') },
    })
  })

  it.each([
    ['a squash', () => squash(), 1],
    ['a merge commit', () => git('merge', '--quiet', '--no-ff', '-m', 'Merge it', branch), 1],
    [
      'a rebase',
      () => {
        git('checkout', '--quiet', '-b', 'moved', branch)
        git('rebase', '--quiet', 'main')
        git('checkout', '--quiet', 'main')
        git('merge', '--quiet', '--ff-only', 'moved')
      },
      1,
    ],
  ])('names what came before the change with %s', async (_, merge, count) => {
    commit('other.js', '// more\n', 'feat: something else')
    const before = short('HEAD')
    merge()
    const at = git('rev-parse', 'HEAD')
    commit('products.js', 'module.exports = () => []\n', 'feat: later')
    const { verify, wl, file } = reader()
    expect(await verify()).toMatchObject({
      ...{ code: 0, speaks: true },
      merged: {
        ...{ state: 'same change', commit: at },
        between: { count, commits: [`${before} feat: something else`] },
      },
    })
    expect((await wl(['view', '--verify', file])).out).toContain(
      `  ✓ Its change is in main as it was, in ${at.slice(0, 7)}, with other files around it. Another commit came before it:\n  ·   ${before} feat: something else`,
    )
  })

  it.each([
    [
      'a squash with its number',
      () =>
        squash('Another subject (#7)', () =>
          writeFileSync(join(change.repo, 'products.js'), '// other\n'),
        ),
    ],
    [
      'a squash with its subject',
      () =>
        squash('fix: count each product once', () =>
          writeFileSync(join(change.repo, 'products.js'), '// other\n'),
        ),
    ],
    [
      'a merge commit',
      () => {
        git('merge', '--quiet', '--no-ff', '--no-commit', branch)
        writeFileSync(join(change.repo, 'products.js'), '// other\n')
        git('commit', '--quiet', '-am', 'Merge it')
      },
    ],
  ])('names the files that are something else after %s', async (_, merge) => {
    merge()
    const { verify, wl, file } = reader()
    expect(await verify()).toMatchObject({
      ...{ code: 1, speaks: false, files: 'same' },
      merged: { state: 'different', paths: ['products.js'] },
    })
    const { code, out } = await wl(['view', '--verify', file])
    expect([code, out]).toEqual([
      1,
      expect.stringContaining(
        `✗ main has something else in ${short('main')}: products.js is not as it was in the change.`,
      ),
    ])
  })

  it('cannot know it without the commit, and says how to bring it', async () => {
    commit('other.js', '// more\n', 'feat: something else')
    const { wl, file, verify } = reader(undefined, '--single-branch', '--branch', 'main')
    expect(await verify()).toMatchObject({
      ...{ code: 3, speaks: null, files: 'not here' },
      merged: { state: 'not there' },
    })
    const { code, out } = await wl(['view', '--verify', file])
    expect([code, out]).toEqual([
      3,
      expect.stringContaining(
        `? Commit ${change.commit.slice(0, 7)} is not in this clone. Bring it with git fetch origin ${change.commit}, or with the branch of pull request 7.`,
      ),
    ])
    expect((await wl(['view', '--verify', file, '--again', '--yes'])).err).toContain(
      'its checks cannot run again',
    )
  })

  it.each([
    ['the same files are enough', false, 'same files', 0, true],
    ['the same change is not', true, 'same change', 3, null],
  ] as const)('knows a squash without the commit: %s', async (_, more, state, code, speaks) => {
    if (more) commit('other.js', '// more\n', 'feat: something else')
    squash()
    const { verify } = reader(undefined, '--single-branch', '--branch', 'main')
    expect(await verify()).toMatchObject({ code, speaks, files: 'not here', merged: { state } })
  })
})

describe('a page that says something else', () => {
  it.each([
    ['its text', (page: string) => page.replace('>Proven<', '>Proven twice<')],
    ['its data', (page: string) => page.replace('"state":"not met"', '"state":"proven"')],
  ])('is refused when somebody changed %s', async (_, alter) => {
    const page = proofPage(proof)
    expect(alter(page)).not.toBe(page)
    const { wl, file } = reader(alter(page))
    const { code, out, err } = await wl(['view', '--verify', file])
    expect([code, out, err]).toEqual([3, '', expect.stringContaining('was changed after wl wrote')])
  })

  it('is refused when its text differs and its digest was made again', async () => {
    const forged = sealed(proofPage(proof).replace('>Proven<', '>Proven twice<'))
    expect(parseProof(forged)).toMatchObject({ whole: true, same: false })
    const { wl, file } = reader(forged)
    expect((await wl(['view', '--verify', file])).code).toBe(3)
  })

  it.each([
    ['another tree', () => ({ ...proof, tree: 'a'.repeat(40) })],
    [
      'other content in a file',
      () => ({
        ...proof,
        files: proof.files.map((file, index) =>
          index ? file : { ...file, after: 'b'.repeat(40) },
        ),
      }),
    ],
    [
      'a file that is not there',
      () => ({
        ...proof,
        files: [...proof.files, { ...(proof.files[0] as Proof['files'][number]), path: 'more.js' }],
      }),
    ],
  ])('does not speak of a commit with %s', async (_, forged) => {
    const { verify } = reader(proofPage(forged()))
    expect(await verify('--again')).toMatchObject({ code: 1, speaks: false, files: 'different' })
  })

  it('says it when no check ran on those files, and when another version wrote the page', async () => {
    const page = redrawn(proofPage({ ...proof, checked: false }))
    const { verify, wl, file } = reader(page)
    expect(await verify()).toMatchObject({
      ...{ code: 3, speaks: null, files: 'not checked', text: 'not compared' },
    })
    expect((await wl(['view', '--verify', file])).out).toContain(
      '? Another version of wl wrote this page',
    )
  })

  it.each([
    [['view', '--verify', 'missing.html'], 3, 'There is no file'],
    [['view', '--verify', 'products.js'], 3, 'is not the proof of a change'],
    [['view', '--verify', '.'], 3, 'is not the proof of a change'],
    [['view', '--again'], 2, '--again needs --verify'],
    [['view', SLUG, '--verify', 'a.html'], 2, 'only the file'],
    [['view', '--verify', 'a.html', '--to', 'b.html'], 2, 'only the file'],
  ])('refuses %j', async (args, code, why) => {
    const result = await reader().wl(args)
    expect([result.code, result.err]).toEqual([code, expect.stringContaining(why)])
  })

  it('gives a terminal nothing to obey', async () => {
    const { wl, file } = reader(proofPage({ ...proof, slug: 'a\u001b[2Jb', checked: false }))
    expect((await wl(['view', '--verify', file])).out).not.toContain('\u001b')
  })
})

describe('--again', () => {
  it('shows what the repository runs there, asks first, and compares each criterion', async () => {
    const { wl, file, place } = reader()
    const args = ['view', '--verify', file, '--again']
    const asked = await wl(args)
    expect(asked.code).toBe(3)
    expect(asked.out).toBe(
      `In a copy of commit ${change.commit.slice(0, 7)}, this runs what the repository says there:\n  test: node checks.js`,
    )
    expect(asked.err).toContain('--yes')
    const { code, out } = await wl([...args, '--yes'])
    expect([code, out]).toEqual([0, expect.stringContaining('✓ Check test passed here.')])
    expect(out).toContain(
      `✓ ${CRITERIA.proven}: it holds here, test "counts a repeated product once" passed in test.`,
    )
    expect(out).toContain(
      `? ${CRITERIA.apart}: it cannot be repeated here, because its command is not one of the checks of the repository.`,
    )
    expect(out).toContain(
      `? ${CRITERIA.person}: it cannot be repeated here, because only a person can judge it.`,
    )
    // The copy is gone, and so is what Git knew of it.
    expect(sh(place, 'git', ['worktree', 'list']).split('\n')).toHaveLength(1)
    expect(sh(place, 'git', ['status', '--porcelain'])).toBe('')
  })

  it('names each criterion that gives something else', async () => {
    const said = proof.criteria.map((one) =>
      one.text === CRITERIA.before
        ? { ...one, checks: [{ kind: 'test' as const, name: 'nobody wrote this' }] }
        : one,
    )
    const { verify } = reader(proofPage({ ...proof, criteria: said }))
    const result = await verify('--again', '--yes')
    expect(result).toMatchObject({ code: 1, speaks: false, files: 'same' })
    const { criteria } = result.again as NonNullable<{
      criteria: { text: string; same: unknown }[]
    }>
    expect(criteria.filter(({ same }) => same === false)).toEqual([
      {
        ...{ text: CRITERIA.before, said: 'held before', now: 'does not hold', same: false },
        why: 'no test named "nobody wrote this" ran in the checks',
      },
    ])
  })

  it('runs no command of the page, whatever the page says', async () => {
    const mark = join(tempDir(), 'ran')
    const evil = `touch ${mark}`
    const kinds = ['command', 'app', 'test', 'person'] as const
    const forged = {
      ...proof,
      checks: [{ name: evil, passed: true, location: evil, output: evil }],
      criteria: proof.criteria.map((one, index) => ({
        ...one,
        checks: [{ kind: kinds[index % 4] ?? 'command', name: evil }],
      })),
      request: { name: `$(${evil})`, number: 7 },
    }
    const { verify } = reader(proofPage(forged))
    const { again } = await verify('--again', '--yes')
    expect(existsSync(mark)).toBe(false)
    expect(again.checks).toEqual([{ name: 'test', said: 'nothing', now: 'passed' }])
  })

  it.each([
    ['its setup fails here', { setup: 'exit 3', checks: [{ name: 'test', command: 'true' }] }],
    ['it has no checks', { checks: [] }],
  ])('runs nothing else when %s, and leaves nothing', async (name, settings) => {
    change = changed({ '.wholeloop/config.json': JSON.stringify(settings) })
    recordChange(change, finished(change))
    const { store } = change
    proof = readProof(RUN, { store, env: { HOME: store }, now: Date.now() })
    const { wl, file, place } = reader()
    const { code, err } = await wl(['view', '--verify', file, '--again', '--yes'])
    const why = name.includes('setup')
      ? 'because the setup of that commit failed here: exit 3'
      : 'No checks'
    expect([code, err]).toEqual([3, expect.stringContaining(why)])
    expect(sh(place, 'git', ['worktree', 'list']).split('\n')).toHaveLength(1)
  })

  it('is not for a turn', async () => {
    const { wl, file } = reader()
    expect((await wl(['view', '--verify', file], { [HEADLESS]: RUN })).code).toBe(3)
    expect(readFileSync(file, 'utf8')).toBe(proofPage(proof))
  })
})
