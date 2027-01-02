// A local pull request record lets the fixture exercise wl pr and wl release without GitHub. It is a
// function, so the test run can ask one process for every answer instead of starting Node for each.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

/** Who opened a task that says nothing of it: somebody who can write to the repository. */
const MAINTAINER = { login: 'maintainer' }

/** Ends an answer from anywhere inside it, as the end of a process would. */
class Exit {
  constructor(code) {
    this.code = code
  }
}

/** What the host's command prints for these arguments, and its exit code. */
export async function answer(call) {
  const said = { out: '', err: '' }
  const print = (text) => {
    said.out += `${text}\n`
  }
  const complain = (text) => {
    said.err += `${text}\n`
  }
  const exit = (code) => {
    throw new Exit(code)
  }
  try {
    await reply(call, { print, complain, exit })
    return { ...said, code: 0 }
  } catch (error) {
    if (error instanceof Exit) return { ...said, code: error.code }
    throw error
  }
}

async function reply({ args, env, cwd }, { print, complain, exit }) {
  const flags = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  const [command, subcommand] = args
  const file = env.WL_SMOKE_PR
  const folder = `${file}.items`
  const tasks = env.WL_SMOKE_TASKS
  const single = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
  const entries =
    tasks && existsSync(folder)
      ? readdirSync(folder).map((name) => JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')))
      : single
        ? [single]
        : []
  const named =
    command === 'api'
      ? (/\/(?:pulls|issues)\/(\d+)\//.exec(args[1])?.[1] ??
        args.map((arg) => /^(?:number=|id=PR_)(\d+)$/.exec(arg)?.[1]).find(Boolean))
      : args[2]
  const request =
    entries.find((item) => [item.url, item.head, String(item.number)].includes(named)) ??
    (!tasks ? single : null)

  const shared =
    env.WL_SMOKE_FEEDBACK && existsSync(env.WL_SMOKE_FEEDBACK)
      ? JSON.parse(readFileSync(env.WL_SMOKE_FEEDBACK, 'utf8'))
      : null
  // One queue opens several pull requests, so an answer can be for the branch of one of them.
  const feedback = shared && { ...shared, ...shared.pulls?.[request?.head] }
  if (shared?.down) {
    complain('HTTP 502: Bad Gateway')
    exit(1)
  }
  const gitIn = (folder, values) =>
    execFileSync('git', values, {
      cwd: folder,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  const git = (...values) => gitIn(cwd, values)
  /** A host works in its own repository, and never writes in the one of the person. */
  const onHost = (...values) => gitIn(git('remote', 'get-url', 'origin'), values)
  /** A branch can be only on the origin, such as one that wl pushed without a branch here. */
  function createdHead(head) {
    try {
      return git('rev-parse', '--verify', head)
    } catch {
      return git('ls-remote', 'origin', `refs/heads/${head}`).split(/\s/)[0]
    }
  }

  // A fixture required check actually evaluates the published file, independently of local checks.
  function fixtureChecks() {
    if (!feedback || !request) return []
    // Only a pull request has this check, so neither the base nor the local checks can fail it.
    if (feedback.changelog) {
      const changed = git('diff', '--name-only', `${request.baseRefOid}...${request.headRefOid}`)
      const passed = changed.split('\n').includes('CHANGELOG.md')
      return [
        {
          name: 'changelog',
          workflow: 'Fixture CI',
          state: passed ? 'SUCCESS' : 'FAILURE',
          bucket: passed ? 'pass' : 'fail',
          required: !feedback.nothingRequired,
          link: 'https://github.com/example/fixture/actions/runs/1/job/3',
        },
      ]
    }
    if (!feedback.blankTitle)
      return feedback.head === request.headRefOid
        ? (feedback.checks ?? [])
        : (feedback.nextChecks ?? [])
    let passed = false
    try {
      const source = git('show', `${request.headRefOid}:titles.js`)
      passed =
        runInNewContext(
          `${source}\nmodule.exports(' ') === 'Untitled'`,
          { module: { exports: {} } },
          { timeout: 100 },
        ) === true
    } catch {
      /* A non-working fixture change fails its required check. */
    }
    return [
      {
        name: 'blank title',
        workflow: 'Fixture CI',
        state: passed ? 'SUCCESS' : 'FAILURE',
        bucket: passed ? 'pass' : 'fail',
        required: !feedback.nothingRequired,
        link: 'https://github.com/example/fixture/actions/runs/1/job/2',
        description: passed
          ? 'Blank titles use Untitled.'
          : 'Assertion failed: a blank title must return Untitled.',
      },
    ]
  }

  if (command === 'issue' && tasks) {
    if (subcommand === 'list') {
      const signal = env.WL_SMOKE_TASK_SIGNAL
      if (signal) {
        writeFileSync(signal, '')
        const until = Date.now() + 5000
        while (!existsSync(`${signal}.continue`) && Date.now() < until)
          await new Promise((resolve) => setTimeout(resolve, 20))
      }
      const queue = JSON.parse(readFileSync(tasks, 'utf8'))
      print(
        JSON.stringify(
          queue
            .filter(({ labels, state }) => state !== 'CLOSED' && labels.includes(flags('--label')))
            .map((item) => ({ author: MAINTAINER, ...item })),
        ),
      )
      exit(0)
    }
    if (subcommand === 'view') {
      const item = JSON.parse(readFileSync(tasks, 'utf8')).find(
        (item) => String(item.number) === args[2] || item.url === args[2],
      )
      if (!item) exit(1)
      print(
        JSON.stringify({
          ...{ state: 'OPEN', author: MAINTAINER, ...item },
          labels: item.labels.map((name) => ({ name })),
        }),
      )
      exit(0)
    }
    if (subcommand === 'comment') {
      appendFileSync(
        `${tasks}.comments`,
        JSON.stringify({
          id: args[2],
          body: readFileSync(0, 'utf8'),
        }) + '\n',
      )
      exit(0)
    }
    exit(2)
  }

  if (command === 'auth') exit(0)
  if (command === 'repo' && subcommand === 'view') {
    print(JSON.stringify({ url: 'https://github.com/example/fixture' }))
    exit(0)
  }
  if (command === 'run' && subcommand === 'view' && feedback) {
    print(
      feedback.log ??
        'AssertionError: expected a blank title to return Untitled, got an empty string.',
    )
    exit(0)
  }
  /** What a case says about merging: rules, a state of the host, a queue, or how the merge ends. */
  const merging = feedback?.merging ?? {}
  const keep = (item) =>
    writeFileSync(tasks ? `${folder}/${item.number}.json` : file, JSON.stringify(item))
  const remoteHead = (branch) =>
    git('ls-remote', 'origin', `refs/heads/${branch}`).split(/\s/)[0] || null
  function mergedTree(base) {
    try {
      return onHost('merge-tree', '--write-tree', base, request.headRefOid).split('\n')[0]
    } catch {
      return null
    }
  }
  /** The branch of the bare origin moves, as it does on a host, and no checkout of the person does. */
  function mergeRequest(method) {
    const base = remoteHead(request.baseRefName)
    const parents = method === 'merge' ? [base, request.headRefOid] : [base]
    const commit = onHost(
      ...['-c', 'user.name=host', '-c', 'user.email=host@example.invalid'],
      ...['commit-tree', mergedTree(base), ...parents.flatMap((parent) => ['-p', parent])],
      ...['-m', `${request.title} (#${request.number})`],
    )
    onHost('update-ref', `refs/heads/${request.baseRefName}`, commit, base)
    keep({
      ...request,
      ...{ state: 'MERGED', mergeCommit: { oid: commit }, mergedAt: new Date().toISOString() },
    })
  }
  if (command === 'api' && args[1] === 'graphql') {
    const query = args.find((arg) => arg.startsWith('query=')) ?? ''
    const say = (data) => {
      print(JSON.stringify({ data }))
      exit(0)
    }
    if (query.includes('enqueuePullRequest')) {
      keep({ ...request, isInMergeQueue: true })
      say({ enqueuePullRequest: { mergeQueueEntry: { id: 'MQE_1' } } })
    }
    if (query.includes('pullRequest(number'))
      say({
        repository: {
          pullRequest: {
            id: `PR_${request.number}`,
            state: request.state,
            isDraft: request.isDraft,
            headRefOid: merging.head ?? request.headRefOid,
            baseRefName: merging.base ?? request.baseRefName,
            mergeable: mergedTree(remoteHead(request.baseRefName)) ? 'MERGEABLE' : 'CONFLICTING',
            mergeStateStatus: merging.status ?? 'CLEAN',
            reviewDecision: feedback?.reviewDecision ?? null,
            isInMergeQueue: request.isInMergeQueue ?? false,
            isMergeQueueEnabled: Boolean(merging.queue),
          },
        },
      })
    const methods = merging.methods ?? ['squash', 'merge', 'rebase']
    say({
      repository: {
        squashMergeAllowed: methods.includes('squash'),
        mergeCommitAllowed: methods.includes('merge'),
        rebaseMergeAllowed: methods.includes('rebase'),
        viewerDefaultMergeMethod: 'MERGE',
        mergeQueue: merging.queue ? { id: 'MQ_1' } : null,
      },
    })
  }
  if (command === 'api') {
    // The code host has an answer for everything else, and not for the rules of the branch.
    if (merging.unread && /\/branches\//.test(args[1])) {
      complain(`gh: ${merging.unread}`)
      exit(1)
    }
    // The workflows that began on a commit, before they list a check.
    const started = /\/actions\/runs\?head_sha=([0-9a-f]+)$/.exec(args[1])?.[1]
    if (started) {
      const names = feedback?.started?.[started] ?? feedback?.started?.default ?? []
      print(JSON.stringify([{ workflow_runs: names.map((name) => ({ name, status: 'queued' })) }]))
      exit(0)
    }
    if (/\/rules\/branches\//.test(args[1])) {
      print(JSON.stringify([merging.rules ?? []]))
      exit(0)
    }
    if (/\/branches\/[^/]+$/.test(args[1])) {
      const required_status_checks = { contexts: merging.required ?? [] }
      print(JSON.stringify({ protection: { required_status_checks } }))
      exit(0)
    }
    if (/\/pulls\/\d+\/merge$/.test(args[1])) {
      const sent = (name) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1)
      appendFileSync(`${file}.merges`, `${request.number} ${sent('merge_method')} ${sent('sha')}\n`)
      if (merging.refuse || sent('sha') !== request.headRefOid) {
        complain(`gh: ${merging.refuse ?? 'Head branch was modified. Review and try again.'}`)
        exit(1)
      }
      mergeRequest(sent('merge_method'))
      // The merge happened, and its answer was lost on the way.
      if (merging.lost) {
        complain('HTTP 502: Bad Gateway')
        exit(1)
      }
      print(JSON.stringify({ merged: true }))
      exit(0)
    }
    // What the pipeline of a commit says, by commit, or for every one that has no answer of its own.
    const commit = /\/commits\/([0-9a-f]+)\/(check-runs|status)$/.exec(args[1])
    const state = commit && (feedback?.commits?.[commit[1]] ?? feedback?.commits?.default)
    if (state) {
      const run = {
        name: 'main tests',
        status: state === 'pending' ? 'in_progress' : 'completed',
        conclusion: state === 'pending' ? null : state,
      }
      const runs = state === 'none' || commit[2] === 'status' ? [] : [run]
      print(JSON.stringify([{ statuses: [], check_runs: runs }]))
      exit(0)
    }
    if (args[1].includes('/pulls/') && args[1].endsWith('/reviews')) {
      print(JSON.stringify([feedback?.reviews ?? []]))
      exit(0)
    }
    if (args[1].includes('/issues/') && args[1].endsWith('/comments')) {
      const written = `${file}.comments`
      const own =
        merging.shows && existsSync(written)
          ? [{ id: 9, body: readFileSync(written, 'utf8'), created_at: '2026-01-01T00:00:00Z' }]
          : []
      print(JSON.stringify([[...(feedback?.comments ?? []), ...own]]))
      exit(0)
    }
    if (args[1].includes('/pulls/') && args[1].endsWith('/comments')) {
      print(JSON.stringify([feedback?.inline ?? []]))
      exit(0)
    }
    const account = /\/collaborators\/([^/]+)\/permission$/.exec(args[1])?.[1]
    if (account) {
      if (feedback?.writersUnread) exit(1)
      const writes = ['maintainer', ...(feedback?.writers ?? ['reviewer'])].includes(account)
      print(JSON.stringify({ permission: writes ? 'write' : 'read' }))
      exit(0)
    }
    if (feedback?.failsOnBase && args[1].endsWith('/check-runs')) {
      const failed = feedback.failsOnBase.map((name) => ({ name, conclusion: 'failure' }))
      print(JSON.stringify([{ check_runs: failed }]))
      exit(0)
    }
    const preview = env.WL_SMOKE_PREVIEW
    const endpoint = args[1] || ''
    const response =
      preview && endpoint.endsWith('/deployments/1/statuses')
        ? [{ id: 1, state: 'success', environment_url: preview }]
        : preview && endpoint.endsWith(`/deployments?sha=${request?.headRefOid}`)
          ? [{ id: 1, environment: 'preview' }]
          : endpoint.includes('/deployments')
            ? []
            : { statuses: [], check_runs: [] }
    print(JSON.stringify([response]))
    exit(0)
  }
  if (command === 'pr') {
    if (subcommand === 'list') {
      print(
        JSON.stringify(
          entries.filter(
            (item) =>
              item.state === 'OPEN' &&
              (!flags('--base') || item.baseRefName === flags('--base')) &&
              (!flags('--head') || item.head === flags('--head')),
          ),
        ),
      )
    } else if (subcommand === 'view' && request) {
      print(
        JSON.stringify({
          ...request,
          comments: feedback?.comments ?? [],
          reviews: feedback?.reviews ?? [],
          reviewDecision: feedback?.reviewDecision ?? null,
        }),
      )
    } else if (subcommand === 'checks' && request) {
      const selected = fixtureChecks().filter(
        (check) => !args.includes('--required') || check.required,
      )
      print(JSON.stringify(selected))
      exit(
        selected.some((check) => check.bucket === 'fail')
          ? 1
          : selected.some((check) => check.bucket === 'pending')
            ? 8
            : 0,
      )
    } else if (subcommand === 'comment' && request) {
      if (flags('--body-file'))
        appendFileSync(
          `${file}.review-comments`,
          readFileSync(resolve(cwd, flags('--body-file')), 'utf8'),
        )
      else appendFileSync(`${file}.comments`, `${flags('--body')}\n`)
      exit(0)
    } else if (subcommand === 'create' || (request && ['edit', 'ready'].includes(subcommand))) {
      const head = flags('--head')
      const number =
        tasks && head
          ? 1 + Number.parseInt(createHash('sha256').update(head).digest('hex').slice(0, 7), 16)
          : (single?.number ?? 0) + 1
      const updated = {
        ...request,
        ...(subcommand === 'create'
          ? {
              state: 'OPEN',
              number,
              url: `https://github.com/example/fixture/pull/${number}`,
              head,
              headRefOid: createdHead(head),
              baseRefName: flags('--base'),
              baseRefOid: git('rev-parse', flags('--base')),
              headRefName: head,
              title: flags('--title'),
              isDraft: args.includes('--draft'),
            }
          : subcommand === 'edit'
            ? { headRefOid: git('rev-parse', request.head) }
            : {}),
        ...(subcommand === 'ready'
          ? { isDraft: false }
          : { body: readFileSync(resolve(cwd, flags('--body-file')), 'utf8') }),
      }
      if (tasks) mkdirSync(folder, { recursive: true })
      writeFileSync(tasks ? `${folder}/${updated.number}.json` : file, JSON.stringify(updated))
      print(updated.url)
    } else exit(2)
  } else exit(2)
}
