#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
// The fixture accepts only a disposable GitLab project and logs every request including its body.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'

const endpoint = 'projects/group%2Fsubgroup%2Ffixture/'
const url = 'https://gitlab.invalid/group/subgroup/fixture/-/merge_requests/7'
const args = process.argv.slice(2)
const body = args.includes('--input') ? JSON.parse(readFileSync(0, 'utf8')) : null
appendFileSync(process.env.GLAB_LOG, `${JSON.stringify({ args, body })}\n`)
if (args[0] === 'auth') process.exit(process.env.GLAB_AUTH === 'fail' ? 1 : 0)
if (
  args[0] === 'mr' &&
  args[1] === 'close' &&
  args[2] === '7' &&
  args[4] === 'https://gitlab.invalid/group/subgroup/fixture'
) {
  const file = process.env.GLAB_RECORD
  writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), state: 'closed' }),
  )
  process.exit(0)
}
if (
  args[0] !== 'api' ||
  args[args.indexOf('--hostname') + 1] !== 'gitlab.invalid' ||
  !`${args[1]}/`.startsWith(endpoint)
)
  process.exit(2)
const path = args[1].slice(endpoint.length)
const file = process.env.GLAB_RECORD
const mr = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
const update = (data) => {
  writeFileSync(file, JSON.stringify(data))
  console.log(JSON.stringify(data))
}
// What the host answers about the merge request: its pipeline, jobs, notes and members.
const observed = process.env.GLAB_OBSERVED
const answers = observed && existsSync(observed) ? JSON.parse(readFileSync(observed, 'utf8')) : {}
const git = (...values) => execFileSync('git', values, { encoding: 'utf8' }).trim()
const head = (branch) => {
  try {
    return git('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)
  } catch {
    return git('rev-parse', 'HEAD')
  }
}
const merging = answers.merging ?? {}
if (path === 'issues/42') {
  console.log(
    JSON.stringify({
      iid: 42,
      title: 'Collapse title spaces',
      description: 'Keep words readable.',
      labels: ['fix'],
      web_url: 'https://gitlab.invalid/group/subgroup/fixture/-/issues/42',
    }),
  )
} else if (path.startsWith('merge_requests?')) {
  if (mr && mr.state === 'opened') console.log(JSON.stringify(mr))
} else if (path === 'merge_requests' && body) {
  update({
    iid: 7,
    web_url: url,
    state: 'opened',
    title: body.title,
    description: body.description,
    source_branch: body.source_branch,
    target_branch: body.target_branch,
    sha: head(body.source_branch),
    merged_at: null,
    merge_commit_sha: null,
    draft: body.title.startsWith('Draft:'),
  })
} else if (path === 'merge_requests/7') {
  if (body)
    update({
      ...mr,
      sha: head(mr.source_branch),
      ...body,
      draft: (body.title ?? mr.title).startsWith('Draft:'),
    })
  else
    console.log(
      JSON.stringify({
        ...mr,
        ...(merging.status ? { detailed_merge_status: merging.status } : {}),
        ...(answers.pipeline
          ? { head_pipeline: { ...answers.pipeline, sha: answers.pipeline.sha ?? mr.sha } }
          : {}),
      }),
    )
} else if (path === '') {
  const { unread, ...project } = merging.project ?? {}
  console.log(
    JSON.stringify({
      ...(unread ? {} : { only_allow_merge_if_pipeline_succeeds: false }),
      ...project,
    }),
  )
} else if (path === 'merge_requests/7/merge' && body) {
  if (body.sha !== mr.sha) {
    console.error('glab: SHA does not match HEAD of source branch (HTTP 409)')
    process.exit(1)
  }
  const target = git('ls-remote', 'origin', `refs/heads/${mr.target_branch}`).split(/\s/)[0]
  const commit = git(
    ...['commit-tree', `${mr.sha}^{tree}`, '-p', target],
    ...(body.squash ? [] : ['-p', mr.sha]),
    ...['-m', mr.title],
  )
  git('push', '--quiet', 'origin', `${commit}:refs/heads/${mr.target_branch}`)
  update({
    ...{ ...mr, state: 'merged', merged_at: new Date().toISOString() },
    [body.squash ? 'squash_commit_sha' : 'merge_commit_sha']: commit,
  })
} else if (path === 'merge_trains/merge_requests/7') {
  if (body) update({ ...mr, train: 'idle' })
  else if (mr.train) console.log(JSON.stringify({ status: mr.train }))
  else process.exit(1)
} else if (path.startsWith('repository/commits/')) {
  console.log(JSON.stringify({ parent_ids: answers.parents ?? [] }))
} else if (/^pipelines\/\d+\/jobs/.test(path)) {
  for (const job of answers.jobs ?? []) console.log(JSON.stringify(job))
} else if (/^jobs\/\d+\/trace$/.test(path)) {
  process.stdout.write(answers.trace ?? '')
} else if (path.startsWith('merge_requests/7/notes?')) {
  for (const note of answers.notes ?? []) console.log(JSON.stringify(note))
} else if (path.startsWith('members/all?query=')) {
  const name = decodeURIComponent(path.split('query=')[1].split('&')[0])
  for (const member of answers.members ?? [])
    if (member.username.includes(name)) console.log(JSON.stringify(member))
} else if (path === 'merge_requests/7/notes' && body) {
  console.log(JSON.stringify({ id: 1, body: body.body }))
} else if (path.startsWith('pipelines?sha=')) {
  if (process.env.GLAB_PIPELINE !== 'absent')
    console.log(
      JSON.stringify({
        id: 19,
        sha: process.env.GLAB_SHA ?? path.split('=')[1],
        status: process.env.GLAB_PIPELINE ?? 'success',
      }),
    )
} else process.exit(2)
