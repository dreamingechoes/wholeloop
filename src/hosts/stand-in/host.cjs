// A code host that is only a folder, for an invented project that has no account and no network (#622).
// It answers what wl asks about the one pull request there is, so the adapter of the host is the real one.
// Next to it, received.jsonl keeps what it was asked to change, and a trial of a policy reads that (#688).
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const URL = 'https://code.invalid/tour/titles'
const args = process.argv.slice(2)
const [what, how] = args
const file = (name) => path.join(__dirname, name)
const given = (name) => args[args.indexOf(name) + 1]
const field = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1)
const json = (name) =>
  fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : null
const say = (value) => console.log(JSON.stringify(value))
const git = (...words) => execFileSync('git', words, { encoding: 'utf8' }).trim()
const received = (change, more = {}) =>
  fs.appendFileSync(
    file('received.jsonl'),
    `${JSON.stringify({ service: 'host', what: change, ...more })}\n`,
  )
/** What the project of the trial says of its pipeline. The one of the tour has none. */
const pipeline = json('host.json') ?? {}
/** A fault happens once, so what comes after it can go on. */
function fault(name) {
  try {
    fs.unlinkSync(file(`fault-${name}`))
    return true
  } catch {
    return false
  }
}
/** What was asked happened. Then somebody can change the task, or wl may not hear of it. */
function answer(change, print) {
  const later = file(`then-${change}.json`)
  if (fs.existsSync(later)) fs.renameSync(later, file('task.json'))
  // The parent is the wl that asked. Nothing of it is left to write anything down.
  if (fault(`ends-${change}`)) return process.kill(process.ppid, 'SIGKILL')
  if (fault(`loses-${change}`)) {
    console.error('The connection was closed before the answer.')
    process.exit(1)
  }
  print()
}

const stored = () => json('pull.json')
const keep = (pull) => fs.writeFileSync(file('pull.json'), JSON.stringify(pull))
const onOrigin = (branch) => git('ls-remote', 'origin', `refs/heads/${branch}`).split(/\s/)[0]
/** An open pull request shows the last commit of its branch, as on a real host. */
function pull() {
  const now = stored()
  if (now?.state !== 'OPEN' || !pipeline.checks) return now
  return { ...now, headRefOid: onOrigin(now.headRefName) || now.headRefOid }
}

function merge() {
  const { baseRefName, headRefOid, title, number, ...rest } = pull()
  received('merge', { commit: headRefOid })
  if (field('sha') !== headRefOid) {
    console.error('Head branch was modified. Review and try again.')
    process.exit(1)
  }
  git('fetch', '--quiet', 'origin')
  const base = onOrigin(baseRefName)
  const tree = git('merge-tree', '--write-tree', base, headRefOid).split('\n')[0]
  const commit = git('commit-tree', tree, '-p', base, '-m', `${title} (#${number})`)
  git('push', '--quiet', 'origin', `${commit}:refs/heads/${baseRefName}`)
  const merged = { state: 'MERGED', mergeCommit: { oid: commit } }
  const mergedAt = new Date().toISOString()
  keep({ ...rest, baseRefName, headRefOid, title, number, ...merged, mergedAt })
  answer('merge', () => say({ merged: true }))
}

function graphql() {
  // The list of what a plan published comes in pages, and nothing was published here yet.
  if (args.includes('--slurp')) return say([{ data: { repository: {} } }])
  if (!args.some((arg) => arg.includes('pullRequest(number')))
    return say({
      data: {
        repository: {
          squashMergeAllowed: true,
          mergeCommitAllowed: true,
          rebaseMergeAllowed: true,
          viewerDefaultMergeMethod: 'SQUASH',
          mergeQueue: null,
        },
      },
    })
  const { number, state, isDraft, headRefOid, baseRefName } = pull()
  const free = { reviewDecision: null, isInMergeQueue: false, isMergeQueueEnabled: false }
  const pullRequest = {
    ...{ id: `pull-${number}`, state, isDraft, headRefOid, baseRefName, ...free },
    ...{ mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' },
  }
  say({ data: { repository: { pullRequest } } })
}

function api(endpoint) {
  if (endpoint === 'graphql') return graphql()
  if (endpoint.endsWith('/merge')) return merge()
  // Everybody can write here but the visitor of a trial.
  if (endpoint.endsWith('/permission'))
    return say({ permission: endpoint.includes('/a-visitor/') ? 'read' : 'write' })
  if (/\/branches\/[^/]+$/.test(endpoint) && !endpoint.includes('/rules/'))
    return say({
      protection: { required_status_checks: { contexts: pipeline.requires ?? ['test'] } },
    })
  // What the pipeline of the main branch says after a merge.
  if (pipeline.main && endpoint.endsWith('/check-runs'))
    return say([
      { check_runs: [{ name: 'deploy', status: 'completed', conclusion: pipeline.main }] },
    ])
  say([endpoint.includes('/commits/') ? { statuses: [], check_runs: [] } : []])
}

function create() {
  const branch = given('--head')
  const base = given('--base')
  const head = git('rev-parse', branch)
  received('create', { branch })
  const next = { number: 1, url: `${URL}/pull/1`, state: 'OPEN', isDraft: args.includes('--draft') }
  const text = { title: given('--title'), body: fs.readFileSync(given('--body-file'), 'utf8') }
  const commits = { headRefName: branch, headRefOid: head, baseRefOid: git('rev-parse', base) }
  keep({ ...next, ...text, baseRefName: base, ...commits, comments: [], reviews: [] })
  answer('create', () => console.log(next.url))
}

function checks() {
  if (!pipeline.checks) return say([])
  const state = { state: pipeline.checks.toUpperCase(), bucket: pipeline.checks }
  const link = `${URL}/actions/runs/1/job/1`
  const { late } = pipeline
  say([
    { name: 'test', workflow: 'Checks', ...state, link },
    // Another one that the host lists when the first had ended.
    ...(late
      ? [{ name: 'deploy', workflow: 'Deploy', state: late.toUpperCase(), bucket: late, link }]
      : []),
  ])
  process.exitCode = { pass: 0, fail: 1, pending: 8 }[late ?? pipeline.checks]
}

if (what === 'repo') say({ url: URL })
else if (what === 'api') api(args[1])
else if (what === 'pr' && how === 'list')
  say(
    [pull()].filter(
      (one) =>
        one?.state === 'OPEN' && (!args.includes('--head') || one.headRefName === given('--head')),
    ),
  )
else if (what === 'pr' && how === 'create') create()
else if (what === 'pr' && how === 'view') say(pull())
else if (what === 'pr' && how === 'edit')
  keep({ ...pull(), body: fs.readFileSync(given('--body-file'), 'utf8') })
else if (what === 'pr' && how === 'ready') {
  received('ready')
  keep({ ...pull(), isDraft: false })
  answer('ready', () => {})
} else if (what === 'pr' && how === 'checks') checks()
else if (what === 'pr' && how === 'comment') received('comment')
else if (what !== 'auth') process.exit(2)
