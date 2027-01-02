// GitLab names the rule that stops a merge request, and wl asks for the merge of one exact commit (#646).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { hostFor } from '../../src/hosts/index.js'
import { MERGE, merging } from '../factory/merge-fixture.js'
import { memoryIo } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

const origin = 'https://gitlab.invalid/group/subgroup/fixture.git'
const url = 'https://gitlab.invalid/group/subgroup/fixture/-/merge_requests/7'

function gitlab() {
  const bin = tempDir()
  writeExecutable(join(bin, 'glab'), readFileSync('test/fixtures/glab.mjs', 'utf8'))
  const [log, record, observed] = ['glab.log', 'mr.json', 'observed.json'].map((name) =>
    join(bin, name),
  ) as [string, string, string]
  const env = { GLAB_LOG: log, GLAB_RECORD: record, GLAB_OBSERVED: observed }
  const calls = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { args: string[]; body: Record<string, unknown> | null })
  return {
    bin,
    env,
    record,
    calls,
    answer: (given: object) => writeFileSync(observed, JSON.stringify(given)),
  }
}

it('reads the ways of merging and the rule that is missing', () => {
  const f = gitlab()
  const repo = tempRepo()
  git(repo, 'git', ['remote', 'add', 'origin', origin])
  const env = memoryIo(repo, {
    ...process.env,
    ...f.env,
    PATH: `${f.bin}${delimiter}${process.env.PATH}`,
  }).env
  const host = hostFor(repo, env, url)
  const mr = {
    iid: 7,
    state: 'opened',
    title: 'Trim',
    sha: 'abc',
    target_branch: 'main',
    draft: false,
  }
  writeFileSync(f.record, JSON.stringify(mr))
  for (const [project, expected] of [
    [{}, { methods: ['squash', 'merge'], usual: 'merge', queue: false, checks: [] }],
    [
      { merge_method: 'ff', squash_option: 'never' },
      { methods: ['rebase'], usual: 'rebase' },
    ],
    [{ squash_option: 'always' }, { methods: ['squash'], usual: 'squash' }],
    [
      { merge_trains_enabled: true, only_allow_merge_if_pipeline_succeeds: true },
      { queue: true, checks: ['the pipeline'] },
    ],
  ] as const) {
    f.answer({ merging: { project } })
    expect(host.mergeRules('main')).toMatchObject(expected)
  }
  for (const [status, gate, rule] of [
    ['mergeable', 'clear'],
    ['ci_still_running', 'waiting'],
    ['conflict', 'conflict'],
    ['need_rebase', 'behind'],
    ['not_approved', 'blocked', 'it needs an approval, which can be of a code owner'],
    ['something_new', 'blocked', 'a rule of the project blocks it: something_new'],
  ] as const) {
    f.answer({ merging: { status } })
    const standing = host.mergeStanding(url)
    expect(standing, status).toMatchObject({ gate, state: 'OPEN', head: 'abc', base: 'main' })
    expect(standing.rule, status).toBe(rule)
  }
  host.mergeChange({ url, head: 'abc', method: 'squash', queue: true })
  expect(f.calls().at(-1)?.body).toEqual({ sha: 'abc', squash: true })
  expect(host.mergeStanding(url).queued).toBe(true)
  expect(() => host.mergeChange({ url, head: 'old', method: 'merge', queue: false })).toThrow()
})

it('merges a change on GitLab with nobody there', async () => {
  const f = await merging()
  const lab = gitlab()
  Object.assign(f.env, lab.env)
  f.env.PATH = `${lab.bin}${delimiter}${f.env.PATH}`
  const local = f.git('remote', 'get-url', 'origin')
  f.git('config', `url.${local}.insteadOf`, origin)
  f.git('remote', 'set-url', 'origin', origin)
  lab.answer({
    pipeline: { id: 19 },
    jobs: [{ id: 1, name: 'tests', stage: 'test', status: 'success', allow_failure: false }],
    merging: { status: 'mergeable', project: { squash_option: 'always' } },
  })
  await f.scripted('config', 'set', 'queue-authors', 'maintainer', '--user')
  await f.scripted(
    ...[
      'policy',
      'grant',
      '--without-walls',
      '--review',
      'angles',
      '--runs',
      '4',
      '--hours',
      '1,2',
    ],
    ...['--paths', 'titles.js,titles.test.js', ...MERGE],
  )
  // Somebody who can only look gets the project without its settings.
  const unread = (project: object) =>
    lab.answer({
      pipeline: { id: 19 },
      jobs: [{ id: 1, name: 'tests', stage: 'test', status: 'success', allow_failure: false }],
      merging: { status: 'mergeable', project: { squash_option: 'always', ...project } },
    })
  await f.pass()
  unread({ unread: true })
  const { factory } = await f.pass()
  expect(factory.notes.join('\n')).toContain('The rules of the project could not be read')
  await expect(
    f.scripted('policy', 'grant', '--without-walls', '--review', 'angles', '--runs', '4', ...MERGE),
  ).rejects.toThrow('The rules of the project could not be read')
  unread({})
  await f.pass()
  // The project requires no pipeline, so the same list has to be there twice.
  expect(f.run().policyMerge).toBeUndefined()
  await f.pass()
  await f.pass()
  const { policyMerge: merge, commit } = f.run()
  expect(merge).toMatchObject({ url, method: 'squash', head: commit, pipeline: 'passed' })
  expect(f.onMain('titles.js')).toContain('replace')
  const sent = lab.calls().filter(({ args }) => args[1]?.endsWith('/merge_requests/7/merge'))
  expect(sent.map(({ body }) => body)).toEqual([{ sha: commit, squash: true }])
  const notes = lab.calls().filter(({ args, body }) => args[1]?.endsWith('/notes') && body)
  expect(notes.at(-1)?.body?.body).toContain('Merged into main by the policy')
})
