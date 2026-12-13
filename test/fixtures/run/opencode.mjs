#!/usr/bin/env node
// Emits native records and uses the real CLI so the controller has to observe each recorded step.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const argv = process.argv.slice(2)
if (argv.includes('--version')) {
  console.log('opencode run fixture')
  process.exit(0)
}
const prompt = argv.at(-1)
const step = process.env.WHOLELOOP_HEADLESS_STEP
const mode = process.env.WL_TEST_RUN_MODE
const resumed = argv.includes('--session')
const session = resumed ? argv[argv.indexOf('--session') + 1] : `fixture-${process.pid}-${step}`
const env = { ...process.env, OPENCODE_SESSION_ID: session }
appendFileSync(
  env.WL_TEST_RUN_LOG,
  JSON.stringify({ step, prompt, argv, cwd: process.cwd() }) + '\n',
)
if (mode === 'timeout') await new Promise((resolve) => setTimeout(resolve, 10_000))
if (mode === 'client') {
  console.log(
    JSON.stringify({ type: 'error', sessionID: session, error: { message: 'Client unavailable' } }),
  )
  process.exit(1)
}
if (mode === 'permission') {
  console.log(
    JSON.stringify({
      type: 'tool_use',
      sessionID: session,
      part: {
        tool: 'bash',
        state: { status: 'error', error: 'Permission denied', input: { command: 'git status' } },
      },
    }),
  )
  await new Promise((resolve) => setTimeout(resolve, 750))
  appendFileSync(env.WL_TEST_RUN_LOG, 'The fixture continued after a permission refusal.\n')
  process.exit(0)
}

const db = new DatabaseSync(env.OPENCODE_DB)
db.exec(`
CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE IF NOT EXISTS session_message (
  id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT
);
`)
db.prepare('INSERT OR IGNORE INTO session_v2 VALUES (?, NULL, ?)').run(session, process.cwd())
const seq = Number(
  db.prepare('SELECT count(*) AS n FROM session_message WHERE session_id = ?').get(session).n,
)
for (const [index, [type, data]] of [
  ['user', { text: prompt }],
  ['assistant', { tokens: { input: 5, output: 4 }, content: [{ type: 'text', text: 'Ready.' }] }],
].entries())
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
    `${session}-${seq + index}`,
    session,
    type,
    seq + index,
    Date.now(),
    JSON.stringify(data),
  )
db.close()
console.log(JSON.stringify({ type: 'step_finish', sessionID: session }))
if (mode === 'idle') process.exit(0)
const wl = (...args) => execFileSync('wl', args, { env, encoding: 'utf8' })
const { runs } = JSON.parse(wl('status', '--json'))
const run = runs.find((row) => row.headless && !row.headless.stop)
const slug = run.slug
if (mode === 'refusal') {
  const denied = spawnSync('wl', ['release', slug], { env, encoding: 'utf8' })
  if (denied.status !== 3) throw new Error('Expected the out-of-step call to be refused.')
  const retry = spawnSync('wl', ['plan', 'check', slug], { env, encoding: 'utf8' })
  if (retry.status !== 3) throw new Error('The caller retried after refusal.')
} else if (step === 'plan' && !resumed) {
  writeFileSync(join(process.cwd(), '.wholeloop', 'work', slug, 'spec.md'), env.WL_TEST_RUN_SPEC)
  wl('plan', 'check', slug)
} else if (step === 'plan' && resumed) {
  if (prompt !== 'I approve the spec as written.')
    throw new Error('Expected the person’s exact reply.')
  wl('plan', 'approve', slug)
} else if (step === 'build') {
  if (resumed) {
    if (prompt !== 'I approve the checked result.')
      throw new Error('Expected the person’s exact result approval.')
    wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
    process.exit(0)
  }
  writeFileSync('titles.js', "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n")
  const criterion =
    slug === 'collapse-repeated-spaces-in-titles' ? 'collapses repeated spaces' : 'collapses spaces'
  writeFileSync(
    'titles.test.js',
    "const { test } = require('node:test')\n" +
      "const assert = require('node:assert/strict')\n" +
      "const titles = require('./titles.js')\n" +
      `test('${criterion}', () => assert.equal(titles('a  b'), 'a b'))\n`,
  )
  wl('check', '--for', slug)
  if (run.approvals === 'spec-and-result') process.exit(0)
  wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
} else if (step === 'pull request') {
  wl('pr', slug, '--no-wait')
}
