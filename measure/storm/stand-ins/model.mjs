// Plays the model of a storm (#797). It does what each turn asks for with the real commands of wl, unless the
// fault of its task is to fail, to say nothing, to spend too much or to see the factory end.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { at, endFactory, fault, read, taskIn, wait, write } from './files.mjs'

const env = process.env
const step = env.WHOLELOOP_HEADLESS_STEP
const [given, prompt = ''] = process.argv.slice(2)
if (given === '--version') {
  console.log('1.0.0')
  process.exit(0)
}
const session = given === 'new' ? `${step}-${process.pid}` : given
const say = (entry) => console.log(JSON.stringify({ session, ...entry }))
let calls = 0
function wl(...args) {
  calls += 1
  const id = `${process.pid}-${calls}`
  say({ opens: id })
  const own = { ...env, STORM_MODEL_SESSION: session }
  const { status, stderr } = spawnSync('wl', args, { env: own, encoding: 'utf8' })
  say({ closes: id })
  if (status === 0) return
  appendFileSync(at('model.log'), `${step}: wl ${args.join(' ')} ended with ${status}. ${stderr}\n`)
  process.exit(0)
}
function answers(output) {
  const now = new Date().toISOString()
  const usage = { input: 1, cacheRead: 0, cacheWrite: 0, output }
  for (const line of [
    { at: now, role: 'other' },
    {
      at: now,
      role: 'agent',
      message: `${session}-${process.pid}-${output}`,
      model: 'script',
      usage,
    },
  ])
    appendFileSync(at(`session-${session}.jsonl`), `${JSON.stringify(line)}\n`)
}
/** Longer than any storm, so only wl can end it. */
const NEVER = 10 * 60_000

say({})
answers(10)
if (step === 'angle') {
  wl('review', 'finish', env.WHOLELOOP_HEADLESS)
  process.exit(0)
}
if (step === 'review') {
  wl('review', 'finish', /review-[\w-]+/.exec(prompt)?.[0] ?? '')
  process.exit(0)
}

const events = join(env.WHOLELOOP_HOME, 'runs', env.WHOLELOOP_HEADLESS, 'events.jsonl')
const started = readFileSync(events, 'utf8')
  .split('\n')
  .filter((line) => line.includes('"plan.started"'))
const { slug } = JSON.parse(started[0])
const task = taskIn(slug)

if (fault(`fails-${step}-${task}`)) process.exit(1)
if (fault(`silent-${step}-${task}`)) await wait(NEVER)
if (fault(`spends-${step}-${task}`)) {
  answers(read('board.json').answer)
  await wait(NEVER)
}
if (fault(`ends-${step}-${task}`)) {
  // What a turn used is only known once wl has written down which conversation it is.
  while (!readFileSync(events, 'utf8').includes(`"${session}"`)) await wait(25)
  endFactory()
  await wait(NEVER)
}
if (step === 'build') {
  const change = (given) =>
    write(
      'tasks.json',
      read('tasks.json').map((one) => (one.id === String(task) ? { ...one, ...given(one) } : one)),
    )
  if (fault(`closed-${task}`)) change(() => ({ state: 'closed' }))
  if (fault(`changed-${task}`))
    change(({ body }) => ({ body: `${body}- [ ] It also adds three numbers\n` }))
  // Whoever runs the storm takes the policy away, and the turn goes on once that is done.
  if (fault(`policy-${task}`)) {
    write('policy-ends.json', true)
    while (existsSync(at('policy-ends.json'))) await wait(25)
  }
}

const by = prompt.includes('--by policy') ? ['--by', 'policy'] : []
/** wl reviews by itself after a turn that says so, and the approval or the commit is in another one. */
const later = prompt.includes('The review of wl comes next')
const work = join('.wholeloop', 'work', slug)
const name = `sum-${task}`
if (step === 'plan') {
  if (!prompt.includes('The review let this text through')) {
    const criteria = read('tasks.json')
      .find(({ id }) => id === String(task))
      .body.split('## Acceptance criteria\n')[1]
    writeFileSync(
      join(work, 'spec.md'),
      [
        `---\nslug: ${slug}\nstatus: draft\n---\n# Add the sum ${task}\n`,
        `## Goal\nThe project can add ${task} to a number.\n`,
        `## Acceptance criteria\n${criteria}`,
        '## Checks\nnode --test\n',
        '## Open questions\n',
      ].join('\n'),
    )
    wl('plan', 'check', slug)
  }
  if (!later && by.length) wl('plan', 'approve', slug, ...by)
}
if (step === 'build') {
  if (!prompt.includes('go straight to the commit')) {
    writeFileSync(`${name}.js`, `module.exports = (value) => value + ${task}\n`)
    writeFileSync(
      `${name}.test.js`,
      `const { test } = require('node:test')\nconst assert = require('node:assert/strict')\ntest('adds ${task}', () => assert.equal(require('./${name}.js')(1), ${task + 1}))\n`,
    )
    writeFileSync(
      join(work, 'summary.md'),
      `Nothing could add ${task} to a number.\n\n## What changes\n- \`${name}.js\` adds **${task}**.\n\n## How to try it\n1. Run \`node --test\`.\n`,
    )
    wl('check', '--for', slug)
  }
  if (!later) wl('build', 'commit', slug, '--message', `fix(sums): add ${task}`, ...by)
}
