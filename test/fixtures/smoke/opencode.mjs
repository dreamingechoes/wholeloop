#!/usr/bin/env node
// Stand-in for a headless client, with native user records for the two scripted decisions.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

if (process.argv.includes('--version')) {
  console.log('opencode fixture')
  process.exit(0)
}
const slug = 'collapse-repeated-spaces-in-titles'
const sessionID = process.env.WL_SMOKE_FLAG ? 'ses_fixture_initiative' : 'ses_fixture_smoke'
const prompt = process.argv.at(-1)
const cwd = process.cwd()
if (process.env.PWD !== cwd || process.env.INIT_CWD !== cwd)
  throw new Error('The launch must replace the inherited shell directory.')
if (process.env.WL_SMOKE_TEST_OUTSIDE && prompt?.startsWith('@wl-plan')) {
  const misplaced = spawnSync('wl', ['config', 'set', 'chain', 'off'], {
    cwd: process.env.WL_SMOKE_TEST_OUTSIDE,
    env: process.env,
    encoding: 'utf8',
  })
  if (misplaced.status !== 3 || !misplaced.stderr.includes('fixture checkout'))
    throw new Error('A smoke command ran outside its checkout.')
}

const db = new DatabaseSync(process.env.OPENCODE_DB)
const model = process.argv[process.argv.indexOf('--model') + 1]
if (process.env.WL_SMOKE_EXPECT_MODEL && model !== process.env.WL_SMOKE_EXPECT_MODEL)
  throw new Error('Expected the selected model.')
db.exec(`
CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT);
CREATE TABLE IF NOT EXISTS session_message (
  id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT
);
`)
db.prepare('INSERT OR IGNORE INTO session_v2 VALUES (?, NULL, ?)').run(sessionID, cwd)
const seq =
  Number(
    db
      .prepare("SELECT count(*) AS n FROM session_message WHERE type = 'user' AND session_id = ?")
      .get(sessionID).n,
  ) + 1
if (seq > 1 && !process.argv.includes(sessionID)) throw new Error('Expected the previous session.')
db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
  `${sessionID}-message-${seq}`,
  sessionID,
  'user',
  seq * 2,
  Date.now(),
  JSON.stringify({ text: prompt }),
)
// The adapter can only use a native session once it contains usage from a completed turn.
db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
  `${sessionID}-reply-${seq}`,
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

const initiative = 'improve-task-titles'
const first = 'tidy-title-spaces'
const last = 'add-title-label'

function planSlice(slice, type, goal, test) {
  const plan = JSON.parse(
    wl('plan', 'start', slice, '--type', type, '--in', initiative, goal, '--json'),
  )
  writeFileSync(
    plan.spec,
    `# ${goal}\n\n## Goal\n${goal}\n\n## Acceptance criteria\n- [ ] ${goal} — checked by test "${test}"\n\n## Checks\nnpm test\n`,
  )
  wl('plan', 'check', slice)
}

function buildSlice(slice, message, edit) {
  if (!prompt.startsWith(`I approve the spec for ${slice}`))
    throw new Error('Expected slice approval.')
  wl('plan', 'approve', slice)
  const build = JSON.parse(wl('build', 'start', slice, '--json'))
  edit(build.worktree ? resolve(cwd, build.worktree) : cwd)
  wl('check', '--for', slice)
  wl('build', 'finish', slice)
  wl('build', 'commit', slice, '--message', message, '--why', 'Exercise the approved slice.')
  wl('pr', slice)
}

function editSpaces(worktree) {
  writeFileSync(
    join(worktree, 'titles.js'),
    'module.exports = (value) => value.trim().replace(/ +/g, " ")\n',
  )
  const test = join(worktree, 'titles.test.js')
  writeFileSync(
    test,
    `${readFileSync(test, 'utf8')}\ntest('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))\n`,
  )
}

function editLabel(worktree) {
  writeFileSync(
    join(worktree, 'title-label.js'),
    'module.exports = (title, enabled) => enabled ? ["Task:", title].join(" ") : title\n',
  )
  const test = join(worktree, 'titles.test.js')
  writeFileSync(
    test,
    `${readFileSync(test, 'utf8')}\ntest('adds a label when enabled', () => { const label = require('./title-label'); assert.equal(label('a', true), 'Task: a'); assert.equal(label('a', false), 'a') })\n`,
  )
}

if (env.WL_SMOKE_FLAG) {
  if (seq === 1) {
    wl('plan', 'start', initiative, '--type', 'initiative', '--prd', 'smoke-plan.md')
    wl('plan', 'check', initiative)
    writeFileSync(
      `${env.WL_SMOKE_TEST_TRACE}.initiative`,
      JSON.stringify({ project: cwd, store: env.WHOLELOOP_HOME }),
    )
  } else if (seq === 2) {
    wl('plan', 'approve', initiative)
    planSlice(first, 'fix', 'Collapse repeated spaces.', 'collapses repeated spaces')
  } else if (seq === 3) buildSlice(first, 'fix(titles): collapse spaces', editSpaces)
  else if (seq === 4) {
    wl('release', first)
    planSlice(last, 'feat', 'Add a label when enabled.', 'adds a label when enabled')
  } else if (seq === 5) buildSlice(last, 'feat(titles): add an optional label', editLabel)
  else if (seq === 6) {
    wl('release', last)
    wl('learn', last)
    wl('rollout', initiative)
  } else if (seq === 7) {
    wl(
      'confirm',
      initiative,
      '0% exit: the person confirms the titles are legible',
      '--note',
      'The titles are legible.',
    )
    wl(
      'confirm',
      initiative,
      '0% rollback: the person sees a broken title layout',
      '--not',
      '--note',
      'The title layout is intact.',
    )
    wl('learn', initiative, '--metric', 'bounce', '--value', '89%')
    wl('rollout', initiative)
    wl('rollout', initiative, '--decision', 'widen', '--note', 'The fixture is ready.')
  } else if (seq === 8) {
    wl('rollout', initiative, '--applied')
    wl('learn', initiative)
  } else if (seq === 9) {
    wl('learn', initiative, '--metric', 'bounce', '--value', '89%')
    wl('learn', initiative, '--decision', 'keep', '--note', 'The guardrails passed.')
  } else throw new Error('Unexpected extra turn.')
} else if (seq === 1) {
  tool('git status', { status: 'error', error: 'Permission denied' })
  const plan = JSON.parse(wl('plan', 'start', slug, '--type', 'fix', 'Collapse spaces', '--json'))
  writeFileSync(
    plan.spec,
    `# Collapse spaces\n\n## Goal\nTask titles have no repeated spaces.\n\n## Acceptance criteria\n- [ ] Repeated spaces collapse — checked by test "collapses repeated spaces"\n\n## Checks\nnpm test\n\n## Success\n- [ ] The titles endpoint responds — checked by command "curl -fsS ${env.WL_SMOKE_SITE}/titles"\n`,
  )
  wl('plan', 'check', slug)
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
  writeFileSync(
    process.env.WL_SMOKE_TEST_TRACE,
    JSON.stringify({ project: cwd, store: env.WHOLELOOP_HOME, remote, database: env.OPENCODE_DB }),
  )
} else if (seq === 2) {
  if (!prompt.startsWith('I approve the spec'))
    throw new Error('Expected a scripted spec approval.')
  wl('plan', 'approve', slug)
  const build = JSON.parse(wl('build', 'start', slug, '--json'))
  const worktree = build.worktree ? resolve(cwd, build.worktree) : cwd
  editSpaces(worktree)
  wl('check', '--for', slug)
  wl('build', 'finish', slug)
} else if (seq === 3) {
  if (!prompt.startsWith('I approve the build'))
    throw new Error('Expected a scripted result approval.')
  wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
  wl('pr', slug)
} else if (seq === 4) {
  const refusal = spawnSync('wl', ['rollout', slug], { env, encoding: 'utf8' })
  if (refusal.status !== 3) throw new Error('Expected rollout to be refused.')
  tool(`wl rollout ${slug}`, { status: 'completed' })
  wl('learn', slug, '--rehearse')
} else if (seq === 5) {
  if (!prompt.startsWith('I merged')) throw new Error('Expected a scripted merge.')
  wl('release', slug)
} else if (seq === 6) {
  if (!prompt.includes('observation window has elapsed'))
    throw new Error('Expected the scripted observation window to close.')
  wl('learn', slug, '--no-wait')
} else if (seq === 7) {
  if (!prompt.startsWith('I decide keep')) throw new Error('Expected a scripted learn decision.')
  wl('learn', slug, '--no-wait', '--decision', 'keep', '--note', 'The check passed')
} else throw new Error('Unexpected extra turn.')
