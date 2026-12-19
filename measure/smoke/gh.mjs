// A local pull request record lets the fixture exercise wl pr and wl release without GitHub.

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

const args = process.argv.slice(2)
const flags = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const [command, subcommand] = args
const file = process.env.WL_SMOKE_PR
const folder = `${file}.items`
const tasks = process.env.WL_SMOKE_TASKS
const single = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
const entries =
  tasks && existsSync(folder)
    ? readdirSync(folder).map((name) => JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')))
    : single
      ? [single]
      : []
const request =
  entries.find((item) => [item.url, item.head, String(item.number)].includes(args[2])) ??
  (!tasks ? single : null)

if (command === 'issue' && tasks) {
  if (subcommand === 'list') {
    const signal = process.env.WL_SMOKE_TASK_SIGNAL
    if (signal) {
      writeFileSync(signal, '')
      const until = Date.now() + 5000
      while (!existsSync(`${signal}.continue`) && Date.now() < until)
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const queue = JSON.parse(readFileSync(tasks, 'utf8'))
    console.log(JSON.stringify(queue.filter(({ labels }) => labels.includes(flags('--label')))))
    process.exit(0)
  }
  if (subcommand === 'comment') {
    appendFileSync(
      `${tasks}.comments`,
      JSON.stringify({
        id: args[2],
        body: readFileSync(0, 'utf8'),
      }) + '\n',
    )
    process.exit(0)
  }
  process.exit(2)
}

if (command === 'auth') process.exit(0)
if (command === 'repo' && subcommand === 'view') {
  console.log(JSON.stringify({ url: 'https://github.com/example/fixture' }))
  process.exit(0)
}
if (command === 'api') {
  const preview = process.env.WL_SMOKE_PREVIEW
  const endpoint = args[1] || ''
  const response =
    preview && endpoint.endsWith('/deployments/1/statuses')
      ? [{ id: 1, state: 'success', environment_url: preview }]
      : preview && endpoint.endsWith(`/deployments?sha=${request?.headRefOid}`)
        ? [{ id: 1, environment: 'preview' }]
        : endpoint.includes('/deployments')
          ? []
          : { statuses: [], check_runs: [] }
  console.log(JSON.stringify([response]))
  process.exit(0)
}
if (command === 'pr') {
  if (subcommand === 'list') {
    console.log(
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
    console.log(JSON.stringify(request))
  } else if (subcommand === 'comment' && request) {
    process.exit(0)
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
            headRefOid: execFileSync('git', ['rev-parse', '--verify', head], {
              encoding: 'utf8',
            }).trim(),
            baseRefName: flags('--base'),
            title: flags('--title'),
            isDraft: args.includes('--draft'),
          }
        : {}),
      ...(subcommand === 'ready'
        ? { isDraft: false }
        : { body: readFileSync(flags('--body-file'), 'utf8') }),
    }
    if (tasks) mkdirSync(folder, { recursive: true })
    writeFileSync(tasks ? `${folder}/${updated.number}.json` : file, JSON.stringify(updated))
    console.log(updated.url)
  } else process.exit(2)
} else process.exit(2)
