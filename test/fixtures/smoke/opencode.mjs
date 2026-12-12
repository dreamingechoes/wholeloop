#!/usr/bin/env node
// Stand-in for a headless client, with native user records for the two scripted decisions.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

if (process.argv.includes('--version')) {
  console.log('opencode fixture')
  process.exit(0)
}
const slug = 'collapse-repeated-spaces-in-titles'
const sessionID = 'ses_fixture_smoke'
const prompt = process.argv.at(-1)
const cwd = process.cwd()
const db = new DatabaseSync(process.env.OPENCODE_DB)
db.exec(`
CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE IF NOT EXISTS session_message (
  id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT
);
`)
db.prepare('INSERT OR IGNORE INTO session_v2 VALUES (?, NULL, ?)').run(sessionID, cwd)
const seq =
  Number(db.prepare("SELECT count(*) AS n FROM session_message WHERE type = 'user'").get().n) + 1
if (seq > 1 && !process.argv.includes(sessionID)) throw new Error('Expected the previous session.')
db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
  `message-${seq}`,
  sessionID,
  'user',
  seq * 2,
  Date.now(),
  JSON.stringify({ text: prompt }),
)
// The adapter can only use a native session once it contains usage from a completed turn.
db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
  `reply-${seq}`,
  sessionID,
  'assistant',
  seq * 2 + 1,
  Date.now(),
  JSON.stringify({ tokens: { input: 5, output: 4 }, content: [{ type: 'text', text: 'Ready.' }] }),
)
db.close()
const env = { ...process.env, OPENCODE_SESSION_ID: sessionID }
const tool = (command, state) =>
  console.log(
    JSON.stringify({
      type: 'tool_use',
      sessionID,
      part: { tool: 'bash', state: { ...state, input: { command } } },
    }),
  )
const wl = (...args) => {
  const output = execFileSync('wl', args, { env, encoding: 'utf8' })
  tool(`wl ${args.join(' ')}`, { status: 'completed' })
  return output
}

if (seq === 1) {
  tool('git status', { status: 'error', error: 'Permission denied' })
  const plan = JSON.parse(wl('plan', 'start', slug, '--type', 'fix', 'Collapse spaces', '--json'))
  writeFileSync(
    plan.spec,
    `# Collapse spaces\n\n## Goal\nTask titles have no repeated spaces.\n\n## Acceptance criteria\n- [ ] Repeated spaces collapse — checked by test "collapses repeated spaces"\n\n## Checks\nnpm test\n`,
  )
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
  writeFileSync(
    process.env.WL_SMOKE_TEST_TRACE,
    JSON.stringify({ project: cwd, store: env.WHOLELOOP_HOME, remote }),
  )
} else if (seq === 2) {
  if (!prompt.startsWith('I approve the spec'))
    throw new Error('Expected a scripted spec approval.')
  wl('plan', 'approve', slug)
  const build = JSON.parse(wl('build', 'start', slug, '--json'))
  const worktree = build.worktree ? join(cwd, build.worktree) : cwd
  writeFileSync(
    join(worktree, 'titles.js'),
    'module.exports = (value) => value.trim().replace(/ +/g, " ")\n',
  )
  const test = join(worktree, 'titles.test.js')
  writeFileSync(
    test,
    `${readFileSync(test, 'utf8')}\ntest('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))\n`,
  )
  wl('check', '--for', slug)
  wl('build', 'finish', slug)
} else if (seq === 3) {
  if (!prompt.startsWith('I approve the build'))
    throw new Error('Expected a scripted result approval.')
  wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
  wl('pr', slug)
} else if (seq === 4) {
  if (!prompt.startsWith('I merged')) throw new Error('Expected a scripted merge.')
  wl('release', slug)
} else if (seq === 5) {
  if (!prompt.includes('observation window has elapsed'))
    throw new Error('Expected the scripted observation window to close.')
  wl('learn', slug, '--no-wait')
} else if (seq === 6) {
  if (!prompt.startsWith('I decide keep')) throw new Error('Expected a scripted learn decision.')
  wl('learn', slug, '--no-wait', '--decision', 'keep', '--note', 'The check passed')
} else throw new Error('Unexpected extra turn.')
