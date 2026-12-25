// A repository with merged changes that wl did not build, on either host (#591).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { DAY_MS } from '../../src/learn/checkpoints.js'
import { outcomePath } from '../../src/outcome/document.js'
import { findRun } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { fakeGh } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

export const SLUG = 'faster-search'
export const PURPOSE = 'People find an order at the first attempt.'
export const PULL = 'https://github.com/example/fixture/pull/7'
const GITLAB = 'https://gitlab.invalid/group/subgroup/fixture'
export const MERGE_REQUEST = `${GITLAB}/-/merge_requests/7`

export const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString()

export const METRICS = `
## Measurement plan
Checkpoints: D+7, D+30

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| found | adoption | unverified — not read in time | up 20% | metric.found | one week | after seven days |
`
export const ROLLOUT = `
## Rollout
Flag: flag.search

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |
`
export const outcome = (success: string, more = '') =>
  `---\nslug: ${SLUG}\n---\n# Faster search\n\n## Goal\n${PURPOSE}\n\n## Success\n${success}\n${more}`

export function project(
  options: {
    host?: 'github' | 'gitlab'
    age?: number
    bindings?: Record<string, unknown>
    checks?: { name: string; command: string }[]
    files?: Record<string, string>
  } = {},
) {
  const { host = 'github', age = 10 } = options
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      checks: options.checks ?? [],
      bindings: options.bindings,
    }),
    ...options.files,
    'search.js': 'one\n',
  })
  const temp = tempDir()
  const remote = join(temp, 'origin.git')
  mkdirSync(remote)
  sh(remote, 'git', ['init', '--quiet', '--template=', '--bare', '--initial-branch=main'])
  writeFileSync(join(repo, 'search.js'), 'two\n')
  sh(repo, 'git', ['commit', '--quiet', '-am', 'feat(search): look in every field'])
  const commit = sh(repo, 'git', ['rev-parse', 'HEAD'])
  const origin = host === 'gitlab' ? `${GITLAB}.git` : remote
  sh(repo, 'git', ['remote', 'add', 'origin', origin])
  if (host === 'gitlab') sh(repo, 'git', ['config', `url.${remote}.insteadOf`, origin])
  sh(repo, 'git', ['push', '--quiet', 'origin', 'main'])
  const store = tempDir()
  const gh = fakeGh()
  const bin = tempDir()
  writeExecutable(join(bin, 'glab'), readFileSync('test/fixtures/glab.mjs', 'utf8'))
  const record = join(bin, 'mr.json')
  const at = daysAgo(age)
  const change = (state = 'MERGED', more: object = {}) => {
    const merged = state === 'MERGED'
    writeFileSync(
      record,
      JSON.stringify({
        ...{ iid: 7, web_url: MERGE_REQUEST, title: 'Look in every field', draft: false },
        ...{ state: state === 'OPEN' ? 'opened' : state.toLowerCase(), sha: commit },
        ...{ description: 'Orders were hard to find.', source_branch: 'search' },
        ...{ target_branch: 'main', merged_at: merged ? at : null },
        merge_commit_sha: merged ? commit : null,
      }),
    )
    return JSON.stringify({
      ...{ number: 7, url: PULL, title: 'Look in every field', body: 'Orders were hard to find.' },
      ...{ state, headRefOid: commit, headRefName: 'search', baseRefName: 'main', isDraft: false },
      ...{ baseRefOid: commit, mergedAt: merged ? at : null, author: { login: 'ada' } },
      mergeCommit: merged ? { oid: commit } : null,
      ...more,
    })
  }
  const files = { FOUND: join(temp, 'found'), EXPOSURE: join(temp, 'exposure') }
  writeFileSync(files.EXPOSURE, '0%\n')
  const env: NodeJS.ProcessEnv = {
    ...isolatedClientEnv(),
    ...files,
    WHOLELOOP_HOME: store,
    FAKE_GH_REPO: 'https://github.com/example/fixture',
    FAKE_GH_VIEW: change(),
    GLAB_LOG: join(bin, 'glab.log'),
    GLAB_RECORD: record,
  }
  env.PATH = `${bin}${delimiter}${gh.bin}${delimiter}${env.PATH}`
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const ok = async (...args: string[]) => {
    const result = await wl(...args)
    if (result.code) throw new Error(`wl ${args.join(' ')}: ${result.err || result.out}`)
    return result.out
  }
  const state = (slug = SLUG) => findRun(store, repo, slug)
  return {
    ...{ repo, remote, store, temp, commit, at, env, files, gh, wl, ok, state },
    /** What the host says about the change from now on. */
    says: (view: string, more?: object) => {
      env.FAKE_GH_VIEW = change(view, more)
    },
    write: (text: string, slug = SLUG) => writeFileSync(outcomePath(repo, slug), text),
    events: (slug = SLUG) => readRun(store, state(slug)?.id ?? ''),
    kept: (name: string, slug = SLUG) => readRunFile(store, state(slug)?.id ?? '', name),
  }
}
