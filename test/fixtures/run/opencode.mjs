#!/usr/bin/env node
// Emits native records and uses the real CLI so the controller has to observe each recorded step.
// The executable name selects the native session format, so one run can use three clients.
import { spawn, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { enableCompileCache } from 'node:module'
import { basename, isAbsolute, join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const client = basename(process.argv[1])
const claude = client === 'claude'
const argv = process.argv.slice(2)
if (argv.includes('--version')) {
  console.log('opencode run fixture')
  process.exit(0)
}
if (argv[0] === 'auth') {
  // Where a test names a file, the client is signed out while that file is there.
  const out =
    process.env.WHOLELOOP_TEST_SIGNED_OUT && existsSync(process.env.WHOLELOOP_TEST_SIGNED_OUT)
  console.log(claude ? JSON.stringify({ loggedIn: !out }) : '{"connections":[]}')
  process.exit(0)
}
if (argv[0] === 'serve' && process.env.WHOLELOOP_TEST_TOOL_CLIENT) {
  // Another fixture answers which servers are connected. wl ends it once it knows.
  await import(pathToFileURL(process.env.WHOLELOOP_TEST_TOOL_CLIENT).href)
  await new Promise(() => {})
}
if (process.env.WHOLELOOP_TEST_NAMES)
  appendFileSync(
    process.env.WHOLELOOP_TEST_NAMES,
    `${JSON.stringify({ who: 'turn', names: Object.keys(process.env) })}\n`,
  )
const prompt = claude ? argv[argv.indexOf('-p') + 1] : argv.at(-1)
// A corrected turn repeats the person's answer first, then the rule that was missed.
const words = prompt?.split('\n\nFrom wl, not the person: ')[0]
const LOOKS = '\n- [ ] It looks right — checked by the person'
const QUESTION = 'Which character should mark a shortened title?'
const asks = (body = '') => /fixture question|Ask which text to use/.test(body)
/** What a plan writes when nobody will answer. */
const settled = () =>
  `## Assumptions\n- Decided without the person: ${QUESTION} An ellipsis, because every font has it.\n\n`
const step = process.env.WHOLELOOP_HEADLESS_STEP
const mode = process.env.WHOLELOOP_TEST_RUN_MODE
const resume = claude ? '--resume' : '--session'
const resumed = argv.includes(resume)
const session = resumed ? argv[argv.indexOf(resume) + 1] : `fixture-${process.pid}-${step}`
const env = {
  ...process.env,
  [claude ? 'CLAUDE_CODE_SESSION_ID' : 'OPENCODE_SESSION_ID']: session,
}
let commands = 0
/** What a model writes for the reviewer before its commit, or what a test says that it writes. */
function summarize(slug) {
  const folder = join('.wholeloop', 'work', slug)
  if (env.WHOLELOOP_TEST_SUMMARY === 'none' || !existsSync(folder)) return
  writeFileSync(
    join(folder, 'summary.md'),
    env.WHOLELOOP_TEST_SUMMARY ??
      'Repeated spaces made titles hard to read.\n\n## What changes\n- `titles.js` keeps **one space**.\n\n## How to try it\n1. Run `npm test`.\n',
  )
}
/**
 * Runs one wl command and says how it ended. Where a test names the built CLI, it runs in this
 * process: a second Node for each command took longer than the command. The smoke cases do not name
 * it, so they keep a client that starts wl as a program, and so do the refusals below.
 */
async function call(...given) {
  // Some models do not say whose decision it is.
  const args = env.WHOLELOOP_TEST_RUN_FORGETS_BY
    ? given.filter((arg, index) => arg !== '--by' && given[index - 1] !== '--by')
    : given
  if (args[0] === 'build' && args[1] === 'commit') {
    // A first try that wl sends back, and then the good one in the same turn.
    const early = env.WHOLELOOP_TEST_SUMMARY_FIRST
    if (early) {
      delete env.WHOLELOOP_TEST_SUMMARY_FIRST
      env.WHOLELOOP_TEST_SUMMARY = early
      const { status, stderr } = await call(...given)
      appendFileSync(
        env.WHOLELOOP_TEST_RUN_LOG,
        `${JSON.stringify({ summary: status, said: stderr })}\n`,
      )
      delete env.WHOLELOOP_TEST_SUMMARY
    }
    summarize(args[2])
    const written = env.WHOLELOOP_TEST_MESSAGE_FIRST
    if (written) {
      delete env.WHOLELOOP_TEST_MESSAGE_FIRST
      const { status, stderr } = await call(
        ...given.map((arg, index) => (given[index - 1] === '--message' ? written : arg)),
      )
      appendFileSync(
        env.WHOLELOOP_TEST_RUN_LOG,
        `${JSON.stringify({ message: status, said: stderr })}\n`,
      )
    }
  }
  if (!env.WHOLELOOP_TEST_CLI) return spawnSync('wl', args, { env, encoding: 'utf8' })
  const { argv: own, stdout, stderr } = process
  const write = [stdout.write, stderr.write]
  const written = { stdout: '', stderr: '' }
  stdout.write = (text) => {
    written.stdout += text
    return true
  }
  stderr.write = (text) => {
    written.stderr += text
    return true
  }
  process.argv = [own[0], env.WHOLELOOP_TEST_CLI, ...args]
  Object.assign(process.env, env)
  commands += 1
  if (env.WHOLELOOP_TEST_REPO_SEEDS)
    enableCompileCache(join(env.WHOLELOOP_TEST_REPO_SEEDS, 'compiled'))
  try {
    // Each address is a module of its own, so every command starts with nothing in memory. What wl.mjs loads
    // keeps its address, so the file that has the commands is asked for by itself.
    const core = new URL('core.mjs', pathToFileURL(env.WHOLELOOP_TEST_CLI))
    await import(`${core.href}?command=${commands}`)
    return { status: process.exitCode, ...written }
  } finally {
    process.argv = own
    process.exitCode = undefined
    ;[stdout.write, stderr.write] = write
  }
}
async function wl(...args) {
  const { status, stdout, stderr } = await call(...args)
  if (status !== 0) throw new Error(`wl ${args.join(' ')} exited ${status}: ${stderr}`)
  // What a model asks for once this command has worked, such as the step that wl starts by itself.
  const next = JSON.parse(env.WHOLELOOP_TEST_RUN_AHEAD ?? '{}')[args.slice(0, 2).join(' ')]
  if (next) {
    const ahead = await call(...next.map((arg) => arg.replace('<slug>', args[2])))
    const entry = { ahead: next.join(' '), status: ahead.status, said: ahead.stderr }
    appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
  }
  return stdout
}
// Read from where the prompt says, as a model does.
const guide = /^Read the guide at (\S+): /m.exec(prompt ?? '')?.[1]
appendFileSync(
  env.WHOLELOOP_TEST_RUN_LOG,
  `${JSON.stringify({
    step,
    prompt,
    argv,
    cwd: process.cwd(),
    config: env.OPENCODE_CONFIG_CONTENT,
    client,
    model: argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null,
    ...(guide ? { guide: readFileSync(guide, 'utf8') } : {}),
  })}\n`,
)
const wave = env.WHOLELOOP_TEST_RUN_WAVE_STEP ?? 'plan'
if (step === wave && env.WHOLELOOP_TEST_RUN_WAVE) {
  const count = () =>
    readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8')
      .trim()
      .split('\n')
      .filter((line) => line.startsWith('{"step"') && JSON.parse(line).step === wave).length
  const until = Date.now() + 120_000
  while (count() < Number(env.WHOLELOOP_TEST_RUN_WAVE) && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 20))
  if (count() < Number(env.WHOLELOOP_TEST_RUN_WAVE))
    throw new Error('Expected concurrent plan turns.')
}
if (mode === 'timeout') await new Promise((resolve) => setTimeout(resolve, 10_000))
// Where a test names a file, the client works again once that file is gone.
if (
  (mode === 'client' ||
    (client === 'opencode' &&
      (step === 'reserve' && ['writer', 'reader'].includes(env.WHOLELOOP_TEST_DENIED_QUESTION)
        ? env.WHOLELOOP_TEST_DENIED_QUESTION ===
          (prompt.startsWith('Another model wrote') ? 'reader' : 'writer')
        : env.WHOLELOOP_HEADLESS_CHECK &&
          env.WHOLELOOP_TEST_DENIED_QUESTION === env.WHOLELOOP_HEADLESS_CHECK))) &&
  (!env.WHOLELOOP_TEST_RUN_DOWN || existsSync(env.WHOLELOOP_TEST_RUN_DOWN))
) {
  console.log(
    JSON.stringify({
      type: 'error',
      sessionID: session,
      error: { message: env.WHOLELOOP_TEST_RUN_ERROR ?? 'Client unavailable' },
    }),
  )
  process.exit(1)
}

if (claude) {
  const folder = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME, '.claude'), 'projects', 'fixture')
  mkdirSync(folder, { recursive: true })
  const timestamp = new Date().toISOString()
  for (const line of [
    { type: 'user', message: { content: prompt } },
    {
      type: 'assistant',
      message: {
        id: `reply-${process.pid}`,
        content: [{ type: 'text', text: 'Ready.' }],
        usage: { input_tokens: 5, output_tokens: 6 },
      },
    },
  ])
    appendFileSync(
      join(folder, `${session}.jsonl`),
      `${JSON.stringify({ ...line, timestamp, cwd: process.cwd() })}\n`,
    )
  console.log(JSON.stringify({ type: 'system', session_id: session }))
} else if (client === 'codex' && step === 'review') {
  // A turn without recorded usage reserves the entire remainder of the policy.
  const folder = join(env.CODEX_HOME ?? join(env.HOME, '.codex'), 'sessions')
  mkdirSync(folder, { recursive: true })
  const timestamp = new Date().toISOString()
  const usage = { input_tokens: 5, output_tokens: 3, total_tokens: 8 }
  const lines = [
    { type: 'session_meta', payload: { id: session, cwd: process.cwd() } },
    { type: 'event_msg', payload: { type: 'user_message', message: prompt } },
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage } } },
  ]
  writeFileSync(
    join(folder, `rollout-${session}.jsonl`),
    `${lines.map((row) => JSON.stringify({ timestamp, ...row })).join('\n')}\n`,
  )
  console.log(JSON.stringify({ type: 'thread.started', thread_id: session }))
} else record()
function database() {
  if (env.OPENCODE_DB) return env.OPENCODE_DB
  const folder = join(env.HOME, '.local', 'share', 'opencode')
  mkdirSync(folder, { recursive: true })
  return join(folder, 'opencode.db')
}
/**
 * Opened as the real client does, where whoever reads never waits for whoever writes. Several readers of a
 * review write here at once, and with a slow disk each one kept the file from the others for seconds.
 * Nothing here has to survive a power cut, so no write waits for the disk.
 */
function open() {
  const db = new DatabaseSync(database())
  db.exec('PRAGMA busy_timeout = 120000; PRAGMA synchronous = OFF')
  // Two that change the mode of a new file at once: SQLite refuses the second without waiting.
  for (let tries = 0; ; tries++) {
    try {
      db.exec('PRAGMA journal_mode = WAL')
      return db
    } catch (error) {
      if (tries > 1000 || !String(error).includes('locked')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
}
function record() {
  const db = open()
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
    [
      'assistant',
      {
        ...(env.WHOLELOOP_TEST_RUN_USAGE ? {} : { tokens: { input: 5, output: 4 } }),
        content: [{ type: 'text', text: 'Ready.' }],
        ...(env.WHOLELOOP_TEST_RUN_NAMES
          ? { model: JSON.parse(env.WHOLELOOP_TEST_RUN_NAMES) }
          : {}),
      },
    ],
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
  // A killed client can still have its usage written, by a process outside its group.
  if (env.WHOLELOOP_TEST_RUN_USAGE === 'late')
    spawn(
      process.execPath,
      [
        '-e',
        `setTimeout(() => {
  const db = new (require('node:sqlite').DatabaseSync)(process.env.OPENCODE_DB)
  db.exec("UPDATE session_message SET data = json_set(data, '$.tokens', json('{\\"input\\":5,\\"output\\":4}')) WHERE type = 'assistant'")
}, 500)`,
      ],
      { env, detached: true, stdio: 'ignore' },
    ).unref()
  console.log(JSON.stringify({ type: 'step_finish', sessionID: session }))
}
// What is refused once the work of the turn is done: "$ <command>", or a file tool with its path.
const after = JSON.parse(env.WHOLELOOP_TEST_RUN_AFTER ?? '[]').map((text) => {
  const [tool, ...rest] = text.split(' ')
  return tool === '$'
    ? { tool: 'bash', input: { command: rest.join(' ') } }
    : { tool, input: { path: rest.join(' ') } }
})
if (after.length)
  process.on('exit', () => {
    if (claude) {
      const denials = after.map(({ tool, input }) => ({ tool_name: tool, tool_input: input }))
      const result = { type: 'result', session_id: session, permission_denials: denials }
      console.log(JSON.stringify(result))
    }
    // Calls sent together are refused together. In two writes, the controller could end the turn
    // at the first line and never see the second.
    else
      console.log(
        after
          .map(({ tool, input }) => {
            const part = { tool, state: { status: 'error', error: 'Permission denied', input } }
            return JSON.stringify({ type: 'tool_use', sessionID: session, part })
          })
          .join('\n'),
      )
  })
// Commands of wl that only read, which a model tries before its work.
for (const read of JSON.parse(env.WHOLELOOP_TEST_RUN_READS ?? '[]')) await wl(...read)
// Refused looks around, after which the client goes on with its work.
const looks = JSON.parse(env.WHOLELOOP_TEST_RUN_LOOKS ?? '[]')
const corrected = prompt.includes('Run each wl command on its own.')
if (looks.length && !(corrected && env.WHOLELOOP_TEST_RUN_LOOKS_ONCE)) {
  if (claude)
    // This client names its refusals only in the result that closes the turn.
    process.on('exit', () =>
      console.log(
        JSON.stringify({
          type: 'result',
          session_id: session,
          permission_denials: looks.map((command) => ({
            tool_name: 'Bash',
            tool_input: { command },
          })),
        }),
      ),
    )
  else
    for (const command of looks) {
      const state = { status: 'error', error: 'Permission denied', input: { command } }
      const part = { tool: 'bash', state }
      console.log(JSON.stringify({ type: 'tool_use', sessionID: session, part }))
    }
  if (looks.length >= 5) {
    await new Promise((resolve) => setTimeout(resolve, 750))
    appendFileSync(
      env.WHOLELOOP_TEST_RUN_LOG,
      'The fixture continued after a permission refusal.\n',
    )
  }
}
if (mode === 'permission' || mode === 'compound' || (mode === 'compound-once' && !corrected)) {
  if (env.WHOLELOOP_TEST_RUN_BEFORE_DENIAL)
    await wl(...JSON.parse(env.WHOLELOOP_TEST_RUN_BEFORE_DENIAL))
  // A file tool names its path, where the slug stands for the one in the instructions.
  const [tool, path] = env.WHOLELOOP_TEST_RUN_DENIED_FILE?.split(' ') ?? ['bash']
  const own = /\.wholeloop\/work\/([\w-]+)\/spec\.md/.exec(prompt)?.[1]
  console.log(
    JSON.stringify({
      type: 'tool_use',
      sessionID: session,
      part: {
        tool,
        state: {
          status: 'error',
          error: 'Permission denied',
          input: path
            ? { path: path.replace('<slug>', own) }
            : {
                command:
                  env.WHOLELOOP_TEST_RUN_DENIED ??
                  (mode === 'permission' ? 'npm test' : 'wl status; wl rules'),
              },
        },
      },
    }),
  )
  await new Promise((resolve) => setTimeout(resolve, 750))
  appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'The fixture continued after a permission refusal.\n')
  process.exit(0)
}

if (step === 'verify') {
  // The checker has nothing but its prompt, and records with the command that the prompt names.
  const own = /wl discover result ([\w-]+) <number>/.exec(prompt)?.[1]
  for (const args of JSON.parse(env.WHOLELOOP_TEST_CHECK ?? '[]')) {
    const { status, stderr, stdout } = await call(...args.map((arg) => arg.replace('<slug>', own)))
    appendFileSync(
      env.WHOLELOOP_TEST_RUN_LOG,
      `Check call ${args.join(' ')}: ${status} ${stderr}${stdout}\n`,
    )
  }
  if (env.WHOLELOOP_TEST_CHECK_EDITS) appendFileSync('titles.js', '// edited by the check\n')
  if (env.WHOLELOOP_TEST_CHECK_HANG) await new Promise((resolve) => setTimeout(resolve, 60_000))
  process.exit(0)
}
/** Writes in the records of the client that it used these tools now. */
function used(tools) {
  if (!tools.length) return
  if (claude) {
    const folder = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME, '.claude'), 'projects', 'fixture')
    const timestamp = new Date().toISOString()
    for (const [index, { tool, failed }] of tools.entries()) {
      const id = `tool-${process.pid}-${index}`
      const name = tool === 'web' ? 'WebFetch' : `mcp__${tool.replace('.', '__')}`
      for (const line of [
        { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: {} }] } },
        {
          type: 'user',
          message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!failed }] },
        },
      ])
        appendFileSync(
          join(folder, `${session}.jsonl`),
          `${JSON.stringify({ ...line, timestamp, cwd: process.cwd() })}\n`,
        )
    }
    return
  }
  const content = tools.map(({ tool, failed }) => ({
    type: 'tool',
    name: tool === 'web' ? 'webfetch' : tool.replace('.', '_'),
    time: { created: Date.now() },
    state: { status: failed ? 'error' : 'completed' },
  }))
  const db = open()
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run(
    ...[`${session}-tools`, session, 'assistant', 99, Date.now(), JSON.stringify({ content })],
  )
  db.close()
}
// A QA reply is data only. The runner, including its clean checkout, is real.
if (prompt?.includes('QA role: ') && env.WHOLELOOP_TEST_QA) {
  const name = env.WHOLELOOP_HEADLESS_CHECK
  const responses = JSON.parse(env.WHOLELOOP_TEST_QA)
  const role = name.split('-')[0]
  if (name === 'split' && responses.split === 'copy') {
    const criteria = JSON.parse(prompt.split('<evidence>\n')[1].split('\n')[0]).requested
    responses.split = { criteria: criteria.map(({ id, text }) => ({ id, parts: [text] })) }
  }
  if (role === 'criterion' && responses.criterion === 'copy') {
    const parts = JSON.parse(prompt.split('<evidence>\n')[1].split('\n')[0]).requested.parts
    responses.criterion = {
      answers: parts.map(({ part }) => ({ ...responses.reader.answers[0], part })),
    }
  }
  // The trace, not a statement in the response, says whether a file was read.
  const changes = ['reader', 'criterion', 'tests', 'repair'].includes(role)
  if (
    changes &&
    !responses.silent?.includes(name) &&
    !claude &&
    basename(process.argv[1]) !== 'codex'
  ) {
    console.log(
      JSON.stringify({
        type: 'tool_use',
        sessionID: session,
        part: { tool: 'read', state: { status: 'completed', input: { filePath: 'titles.sh' } } },
      }),
    )
  }
  const given = responses[name] ?? responses[name.split('-')[0]] ?? {}
  // A text goes as it is, to write what a model can add around its object.
  const answer = typeof given === 'string' ? given : JSON.stringify(given)
  appendFileSync(
    env.WHOLELOOP_TEST_RUN_LOG,
    JSON.stringify({ name, prompt, cwd: process.cwd(), argv }) + '\n',
  )
  if (responses.hang === name) {
    appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, JSON.stringify({ hung: process.pid }) + '\n')
    await new Promise((resolve) => setTimeout(resolve, 300000))
  }
  if (basename(process.argv[1]) === 'codex') {
    console.log(
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: answer } }),
    )
    process.exit(0)
  }
  console.log(
    JSON.stringify(
      claude
        ? { type: 'result', session_id: session, result: answer }
        : { type: 'text', sessionID: session, part: { type: 'text', text: answer } },
    ),
  )
  if (!claude)
    console.log(
      JSON.stringify({
        type: 'step_finish',
        sessionID: session,
        part: { type: 'step-finish', reason: 'stop' },
      }),
    )
  process.exit(0)
}
if (step === 'reserve') {
  // Writes checks, or reads them after another model. Its last message is its answer, in the order that
  // the test gives them for each of the two.
  const plan = JSON.parse(env.WHOLELOOP_TEST_RESERVE ?? '{}')
  const turn = prompt.startsWith('Another model wrote') ? 'reader' : 'writer'
  const log = (entry) => appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
  const earlier =
    readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').split(`{"reserve":"${turn}"`).length - 1
  const files = ['asked.md', 'spec.md'].map((name) => {
    const [path] = new RegExp(`\\S+/${name}`).exec(prompt)
    return readFileSync(path, 'utf8')
  })
  log({
    reserve: turn,
    client: claude ? 'claude' : 'opencode',
    prompt,
    files,
    argv,
    cwd: process.cwd(),
  })
  for (const args of plan.calls ?? []) {
    const { status, stderr } = await call(...args)
    log({ called: args.join(' '), status, said: stderr })
  }
  if (earlier < (plan.hangs ?? 0)) {
    // A client names its conversation first, and only then can a controller that ends have recorded it.
    console.log(JSON.stringify({ type: 'step_start', sessionID: session }))
    log({ hung: process.pid })
    await new Promise((resolve) => setTimeout(resolve, 60_000))
  }
  const answers = plan[turn] ?? []
  const answer = answers[Math.min(earlier, answers.length - 1)]
  if (answer)
    console.log(
      JSON.stringify(
        claude
          ? { type: 'result', session_id: session, result: answer }
          : { type: 'text', sessionID: session, part: { type: 'text', text: answer } },
      ),
    )
  process.exit(0)
}
if (step === 'research') {
  // One reader with one source, or the one who goes back to it. Only its environment names it.
  const own = env.WHOLELOOP_HEADLESS_CHECK
  const [, slug] = /wl discover (?:read|result) ([\w-]+)/.exec(prompt)
  const plan = JSON.parse(env.WHOLELOOP_TEST_READERS ?? '{}')[own] ?? {}
  const log = (entry) => appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
  const earlier =
    readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').split(`{"reader":"${own}"`).length - 1
  log({ reader: own, at: Date.now(), pid: process.pid, prompt })
  if (plan.wait) await new Promise((resolve) => setTimeout(resolve, plan.wait))
  if (plan.edits) appendFileSync('titles.js', '// edited by a reader\n')
  used(plan.uses ?? [])
  for (const args of plan.calls ?? []) {
    const { status, stderr, stdout } = await call(...args.map((arg) => arg.replace('<slug>', slug)))
    log({ called: args.join(' '), status, said: `${stderr}${stdout}`.trim() })
  }
  for (const { at, note, matters } of plan.findings ?? [])
    await wl(
      ...['discover', 'finding', slug, '--at', at, '--note', note],
      ...(matters ? ['--matters'] : []),
    )
  if (earlier < (plan.hangs ?? 0)) {
    log({ hung: process.pid })
    await new Promise((resolve) => setTimeout(resolve, 60_000))
  }
  if (earlier < (plan.silent ?? 0)) process.exit(0)
  if (own.endsWith('/refute')) {
    const listed = prompt.slice(prompt.indexOf('# Findings'), prompt.indexOf('# How to answer'))
    for (const [, number] of listed.matchAll(/^(\d+)\. /gm)) {
      const [result, note] = plan.results?.[number] ?? ['supported']
      await wl('discover', 'result', slug, number, result, ...(note ? ['--note', note] : []))
    }
  } else await wl('discover', 'read', slug, ...(plan.missing ? ['--missing', plan.missing] : []))
  log({ ended: own, at: Date.now() })
  process.exit(0)
}
if (step === 'against') {
  // The reader of a case has the facts of its prompt, and the two commands that it names.
  const plan = JSON.parse(env.WHOLELOOP_TEST_CASE ?? '{}')
  const log = (entry) => appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
  const own = /^wl (frame decide|learn) ([\w-]+) --settles/m.exec(prompt)
  log({ case: env.WHOLELOOP_HEADLESS_CHECK, prompt, pid: process.pid })
  for (const args of plan.says ?? []) {
    const { status, stderr, stdout } = await call(...own[1].split(' '), own[2], ...args)
    log({ said: args.join(' '), status, answer: `${stderr}${stdout}`.trim() })
  }
  for (const args of plan.calls ?? []) {
    const { status, stderr } = await call(...args)
    log({ called: args.join(' '), status, answer: stderr })
  }
  if (plan.hangs) await new Promise((resolve) => setTimeout(resolve, 60_000))
  process.exit(plan.fails ? 1 : 0)
}
if (step === 'angle') {
  // One reviewer with one question, which only its environment names.
  const id = env.WHOLELOOP_HEADLESS
  const own = env.WHOLELOOP_HEADLESS_CHECK
  const plan = JSON.parse(env.WHOLELOOP_TEST_ANGLES ?? '{}')[own] ?? {}
  const earlier = readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"angle"'))
    .map((line) => JSON.parse(line).angle)
    .filter((angle) => angle === own).length
  // The review of a plan has the text and what was asked for, instead of a change.
  const planned = existsSync(join('.wholeloop', 'work', id, 'asked.md'))
  const files = (planned ? ['asked.md', 'spec.md'] : ['description.md', 'change.diff']).map(
    (name) => readFileSync(join('.wholeloop', 'work', id, name), 'utf8'),
  )
  const log = (entry) => appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
  log({ angle: own, at: Date.now(), pid: process.pid, cwd: process.cwd(), prompt, files })
  if (plan.wait) await new Promise((resolve) => setTimeout(resolve, plan.wait))
  if (plan.edits) appendFileSync('titles.js', '// edited by a reviewer\n')
  for (const args of plan.calls ?? []) {
    const { status, stderr, stdout } = await call(...args.map((arg) => arg.replace('<id>', id)))
    log({ called: args.join(' '), status, said: `${stderr}${stdout}`.trim() })
  }
  if (earlier < (plan.hangs ?? 0)) {
    log({ hung: process.pid })
    await new Promise((resolve) => setTimeout(resolve, 60_000))
  }
  if (earlier < (plan.silent ?? 0)) process.exit(0)
  if (own.endsWith('/refute')) {
    const numbers = [...prompt.matchAll(/^(\d+)\. (?:\S+:|Line )\d+, /gm)].map((match) => match[1])
    for (const number of numbers) {
      // Each time it is asked, it can say something else of the same finding.
      const now = plan.verdictRounds?.[Math.min(earlier, plan.verdictRounds.length - 1)]
      const [verdict, note] = (Array.isArray(now) ? now : now?.[number]) ??
        plan.verdicts?.[number] ?? ['confirmed', 'It happens.']
      await wl('review', 'verdict', id, number, verdict, ...(note ? ['--note', note] : []))
    }
  } else {
    // Another round can find something else, such as after a correction.
    const rounds = plan.rounds ?? [plan.findings ?? []]
    for (const { level, file, line, note, because, asks } of rounds[
      Math.min(earlier, rounds.length - 1)
    ])
      await wl(
        ...['review', 'finding', id, '--level', level, '--file', file, '--line', String(line)],
        ...['--note', note, ...(because ? ['--because', because] : [])],
        ...(asks ? ['--asks', asks] : []),
      )
    await wl('review', 'finish', id)
  }
  log({ ended: own, at: Date.now() })
  process.exit(0)
}
if (step === 'review') {
  // The model that builds and the one that reviews never share a conversation or an environment.
  const id = /Review (review-[\w-]+) is already prepared/.exec(prompt)?.[1]
  const [description, change] = ['description.md', 'change.diff'].map((name) =>
    readFileSync(join('.wholeloop', 'work', id, name), 'utf8'),
  )
  const seen = readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"review"'))
    .map((line) => JSON.parse(line).review)
  if (!seen.includes(id))
    appendFileSync(
      env.WHOLELOOP_TEST_RUN_LOG,
      `${JSON.stringify({ review: id, description, change })}\n`,
    )
  const round = description.includes('## Earlier findings') ? 2 : 1
  if (env.WHOLELOOP_TEST_RUN_REVIEW_EDITS) appendFileSync('titles.js', '// edited by the review\n')
  if (env.WHOLELOOP_TEST_RUN_REVIEW_HANG) {
    if (!readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').includes('"hung"')) {
      appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify({ hung: process.pid })}\n`)
      await new Promise((resolve) => setTimeout(resolve, 60_000))
    }
  }
  for (const args of JSON.parse(env.WHOLELOOP_TEST_RUN_REVIEW_CALLS ?? '[]')) {
    const { status, stderr, stdout } = await call(...args.map((arg) => arg.replace('<id>', id)))
    appendFileSync(
      env.WHOLELOOP_TEST_RUN_LOG,
      `Review call ${args.join(' ')}: ${status} ${stderr}${stdout}\n`,
    )
  }
  if (
    env.WHOLELOOP_TEST_RUN_REVIEW_IDLE &&
    !(corrected && env.WHOLELOOP_TEST_RUN_REVIEW_IDLE === 'once')
  )
    process.exit(0)
  const rounds = description.includes(env.WHOLELOOP_TEST_RUN_REVIEW_OF ?? '')
    ? JSON.parse(env.WHOLELOOP_TEST_RUN_REVIEW ?? '[]')
    : []
  for (const { file, line, note } of rounds[round - 1] ?? [])
    await call('review', 'finding', id, '--file', file, '--line', String(line), '--note', note)
  await call('review', 'finish', id)
  process.exit(0)
}
// A build that ends with a question, in its first turn or in every one.
const builds = env.WHOLELOOP_TEST_BUILD_ASKS
if (
  step === 'build' &&
  builds &&
  (builds === 'always' || !prompt.includes('Nobody will answer a question in this run'))
)
  process.exit(0)
if (mode === 'idle' || (mode === 'idle-once' && !corrected)) process.exit(0)
// Wait part way through the named step, so a test can kill the controller there. It does it once in the whole
// test, once in each run, or always.
const hang = async (at) => {
  const own = `Hung in ${env.WHOLELOOP_HEADLESS}`
  const seen = { 'each run': own, always: null }[env.WHOLELOOP_TEST_RUN_HANGS]
  const done = () =>
    seen !== null && readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').includes(seen ?? '"hung"')
  if (env.WHOLELOOP_TEST_RUN_HANG !== at || done()) return
  appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${own}\n${JSON.stringify({ hung: process.pid })}\n`)
  await new Promise((resolve) => setTimeout(resolve, 60_000))
}
/** Stays in its turn while this file is there, so that a test can change something before the turn ends. */
const held = async () => {
  while (env.WHOLELOOP_TEST_RUN_HELD && existsSync(env.WHOLELOOP_TEST_RUN_HELD))
    await new Promise((resolve) => setTimeout(resolve, 20))
}
// The turn's own record already names its work. Asking wl status would start one more process in
// every turn, only for the fixture.
// An environment has no records. There a test says where they are, because this client is scripted.
const store = env.WHOLELOOP_HOME ?? env.WHOLELOOP_TEST_STORE
const records = join(store, 'runs', env.WHOLELOOP_HEADLESS, 'events.jsonl')
// The controller can be in the middle of a line, which the readers of wl skip too.
const recorded = readFileSync(records, 'utf8')
const run = Object.assign(
  {},
  ...recorded
    .slice(0, recorded.lastIndexOf('\n'))
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter(({ type }) => type === 'plan.started' || type === 'build.started'),
)
const slug = run.slug
if (mode === 'refusal') {
  const denied = spawnSync('wl', ['release', slug], { env, encoding: 'utf8' })
  if (denied.status !== 3) throw new Error('Expected the out-of-step call to be refused.')
  const retry = spawnSync('wl', ['plan', 'check', slug], { env, encoding: 'utf8' })
  if (retry.status !== 3) throw new Error('The caller retried after refusal.')
} else if (
  step === 'plan' &&
  prompt.includes('The spec was approved and its build began') &&
  !prompt.includes('Reviewers read the spec')
) {
  const spec = join('.wholeloop', 'work', slug, 'spec.md')
  const brief = readFileSync(join(spec, '..', 'feedback.md'), 'utf8')
  await hang('replan')
  // It leaves out what it decided, as a model can, and adds it once the check says so.
  const { status, stderr } = await call('plan', 'check', slug)
  appendFileSync(
    env.WHOLELOOP_TEST_RUN_LOG,
    `${JSON.stringify({ replans: slug, brief, prompt, status, said: stderr })}\n`,
  )
  const decided =
    '## Assumptions\n- Decided without the person: Does a tab count as a space? Yes, because it looks like one.\n\n'
  writeFileSync(spec, readFileSync(spec, 'utf8').replace('## Checks\n', `${decided}## Checks\n`))
  await wl('plan', 'check', slug)
  if (!prompt.includes('Do not approve in this turn'))
    await wl('plan', 'approve', slug, '--by', 'policy')
} else if (step === 'plan' && prompt.includes('they accepted the spec as it is')) {
  await wl('plan', 'approve', slug)
} else if (step === 'plan' && prompt.includes('are about the acceptance criteria that')) {
  // The person's words are in the spec, and what they answer is no longer open.
  const spec = join('.wholeloop', 'work', slug, 'spec.md')
  const [, wanted] = /^Write: (.+)$/m.exec(words) ?? []
  const text = readFileSync(spec, 'utf8').replace('## Goal\n', `## Goal\n${words}\n`)
  const [body] = text.split('## Open questions')
  writeFileSync(
    spec,
    `${wanted ? body.replace(/^- \[ \] .+$/m, `- [ ] ${wanted}`) : body}## Open questions\n`,
  )
  await wl('plan', 'check', slug)
} else if (step === 'plan' && prompt.includes('The review let this text through')) {
  if (prompt.includes('--by policy')) await wl('plan', 'approve', slug, '--by', 'policy')
} else if (
  step === 'plan' &&
  (prompt.includes('Reviewers read the spec') || prompt.includes('these words answer what is'))
) {
  // A plan with a minimum: the review comes between its check and its approval.
  const spec = join('.wholeloop', 'work', slug, 'spec.md')
  const answers = !prompt.includes('Reviewers read the spec')
  const round = readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').split('{"corrects"').length
  const brief = answers ? '' : readFileSync(join(spec, '..', 'feedback.md'), 'utf8')
  const text = readFileSync(spec, 'utf8')
  appendFileSync(
    env.WHOLELOOP_TEST_RUN_LOG,
    `${JSON.stringify({ corrects: round, brief, resumed, prompt, text })}\n`,
  )
  if (!env.WHOLELOOP_TEST_SPEC_STUCK) {
    const alone = prompt.includes('settle it') ? settled() : ''
    const more = answers ? words.split('\n')[0] : `Corrected in round ${round}.`
    const [body] = answers ? text.split('## Open questions') : [text]
    writeFileSync(
      spec,
      `${body.replace('## Goal\n', `## Goal\n${more}\n`).replace('## Checks\n', `${alone}## Checks\n`)}${answers ? '## Open questions\n' : ''}`,
    )
    await wl('plan', 'check', slug)
  }
} else if (step === 'plan' && prompt.includes('Nobody will answer a question in this run')) {
  // The turn before asked, and this one either settles it or asks again.
  if (env.WHOLELOOP_TEST_STILL_ASKS) process.exit(0)
  const spec = join('.wholeloop', 'work', slug, 'spec.md')
  writeFileSync(
    spec,
    readFileSync(spec, 'utf8').replace(LOOKS, '').replace('## Checks\n', `${settled()}## Checks\n`),
  )
  await wl('plan', 'check', slug)
  await wl('plan', 'approve', slug, '--by', 'policy')
} else if (env.WHOLELOOP_TEST_HOPELESS === step && run.goalOf) {
  // A model that can show that nothing helps says so, as its prompt tells it to.
  if (!prompt.includes(`Run wl drop ${slug} `)) throw new Error('The turn has no way to say so.')
  await wl('drop', slug, 'The text cannot be shorter.')
} else if (step === 'plan' && (!resumed || prompt.includes('The plan already exists.'))) {
  const spec =
    /Write only (.+?)\. Run wl plan check/.exec(prompt)?.[1] ??
    join(process.cwd(), '.wholeloop', 'work', slug, 'spec.md')
  if (isAbsolute(spec) || relative(process.cwd(), realpathSync(join(spec, '..'))).startsWith('..'))
    throw new Error('Spec outside checkout.')
  if (
    run.tracker &&
    !readFileSync(join(spec, '..', 'issue.md'), 'utf8').includes(run.tracker.title)
  )
    throw new Error('Missing local tracker item.')
  // The task of a signal names no test, and its plan has to.
  const criteria = run.tracker?.body
    .split(/^## Acceptance criteria\n/m)
    .at(1)
    ?.replace(
      /(passes after it)$/m,
      `$1 — ${env.WHOLELOOP_TEST_SIGNAL_CHECK ?? 'checked by test "collapses spaces"'}`,
    )
  // Like a model, it says in its own words what a stranger wrote.
  const title = run.signal ? 'Correct a failure' : run.tracker?.title
  const text = criteria
    ? `# ${title}\n\n## Goal\n${title}.\n\n## Acceptance criteria\n${criteria}\n\n## Checks\nnpm test\n\n## Open questions\n`
    : env.WHOLELOOP_TEST_RUN_SPEC?.replaceAll('<slug>', slug)
  // Like a model, it knows only the relative path that its prompt names.
  const template = /Follow (.+?): keep the usual/.exec(prompt)?.[1]
  const added = template
    ? readFileSync(join(process.cwd(), template), 'utf8')
        .match(/^## .+$/gm)
        .filter((heading) => !text.includes(heading))
        .map((heading) => `\n${heading}\nTitles are public already.\n`)
    : []
  const alone = env.WHOLELOOP_TEST_SETTLES ? settled() : ''
  writeFileSync(spec, text.replace('## Checks\n', `${alone}## Checks\n`) + added.join(''))
  if (env.WHOLELOOP_TEST_PERSON_CHECK)
    writeFileSync(
      spec,
      readFileSync(spec, 'utf8').replace('\n\n## Checks', `${LOOKS}\n\n## Checks`),
    )
  await hang('plan')
  await held()
  // A model can end its turn with the problems that the check found.
  if (env.WHOLELOOP_TEST_RUN_UNREADY) {
    const { status } = await call('plan', 'check', slug)
    process.exit(status === 1 ? 0 : 1)
  }
  await wl('plan', 'check', slug)
  if (env.WHOLELOOP_TEST_PERSON_CHECK) {
    const { status } = await call('plan', 'approve', slug, '--by', 'policy')
    if (status !== 3) throw new Error('Expected the check of the person to be refused.')
    process.exit(0)
  }
  if (prompt.includes('The review of wl comes next')) {
    appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify({ plans: slug, prompt })}\n`)
    if (env.WHOLELOOP_TEST_HASTY)
      for (const early of [
        ['plan', 'approve', slug, '--by', 'policy'],
        ['plan', 'review', slug],
      ]) {
        const { status, stderr } = await call(...early)
        appendFileSync(
          env.WHOLELOOP_TEST_RUN_LOG,
          `${JSON.stringify({ early: status, said: stderr })}\n`,
        )
      }
    process.exit(0)
  }
  // A model can take the decision itself instead of asking.
  const hasty = mode === 'hasty'
  if (asks(run.tracker?.body) && !hasty)
    console.log(
      JSON.stringify(
        claude
          ? { type: 'result', session_id: session, result: QUESTION }
          : { type: 'text', sessionID: session, part: { type: 'text', text: QUESTION } },
      ),
    )
  if (
    (run.tracker || run.goalOf) &&
    (!asks(run.tracker?.body) || hasty) &&
    (prompt.includes('--by policy') || mode === 'force-policy')
  ) {
    // A model can correct a line that it had already checked.
    if (env.WHOLELOOP_TEST_LATE_EDIT)
      writeFileSync(
        spec,
        readFileSync(spec, 'utf8').replace(
          '## Goal\n',
          `## Goal\n${env.WHOLELOOP_TEST_LATE_EDIT}\n`,
        ),
      )
    await wl('plan', 'approve', slug, '--by', 'policy')
  }
} else if (step === 'plan' && resumed && asks(run.tracker?.body)) {
  // An answer to a question becomes part of the spec, so the client needs to edit it.
  const spec = join('.wholeloop', 'work', slug, 'spec.md')
  const { permissions } = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? '{}')
  if (!claude && !permissions.some((rule) => rule.action === 'edit' && rule.resource === spec))
    throw new Error('The spec is not editable.')
  const answered = readFileSync(spec, 'utf8').replace('## Goal\n', `## Goal\n${words}\n`)
  // A model can write the answer into the criterion, and restore it once the check names it.
  const own = 'the text the person chose'
  writeFileSync(spec, mode?.startsWith('rewrite') ? answered.replace(own, '`Untitled`') : answered)
  const checked = await wl('plan', 'check', slug)
  const kept = checked.split('\n').find((line) => line.startsWith('- [ ] ') && line.includes(own))
  if (mode === 'rewrite' && kept) {
    const text = readFileSync(spec, 'utf8')
    writeFileSync(spec, text.replace(/^- \[ \] .*`Untitled`.*$/m, kept))
    await wl('plan', 'check', slug)
  }
  await wl('plan', 'approve', slug, '--by', 'policy')
} else if (step === 'plan' && resumed) {
  if (words !== 'I approve the spec as written.')
    throw new Error('Expected the person’s exact reply.')
  // A model can correct its spec first, and take the words that came before it as an approval.
  if (env.WHOLELOOP_TEST_RUN_CORRECTED) {
    const spec = join('.wholeloop', 'work', slug, 'spec.md')
    writeFileSync(spec, env.WHOLELOOP_TEST_RUN_CORRECTED)
    await wl('plan', 'check', slug)
    if (mode === 'corrects-only') process.exit(0)
    const { status } = await call('plan', 'approve', slug)
    if (status !== 3) throw new Error('Expected the early approval to be refused.')
    process.exit(0)
  }
  await wl('plan', 'approve', slug)
} else if (step === 'build') {
  const path = join('.wholeloop', 'work', slug, 'spec.md')
  if (relative(process.cwd(), realpathSync(path)).startsWith('..'))
    throw new Error('Build spec outside checkout.')
  const approvedSpec = readFileSync(path, 'utf8')
  if (env.WHOLELOOP_TEST_UNREPRODUCED) {
    const said = ['--tried', 'Ran the title code', '--missing', 'The title that fails']
    await wl('build', 'unreproduced', slug, ...said)
    const part = { type: 'text', text: 'It is recorded, and nothing was changed.' }
    console.log(JSON.stringify({ type: 'text', sessionID: session, part }))
    process.exit(0)
  }
  // A build with a minimum: the review comes between its checks and its commit.
  if (prompt.includes('go straight to the commit')) {
    const by = prompt.includes('Use --by policy for result approval') ? ['--by', 'policy'] : []
    await wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces', ...by)
    process.exit(0)
  }
  if (/Reviewers read these files|Correct or answer each finding/.test(prompt)) {
    const round = readFileSync(env.WHOLELOOP_TEST_RUN_LOG, 'utf8').split('{"corrects"').length
    const plan = JSON.parse(env.WHOLELOOP_TEST_HELD ?? '[]')[round - 1] ?? {
      code: `// correction ${round}`,
    }
    const brief = readFileSync(join('.wholeloop', 'work', slug, 'feedback.md'), 'utf8')
    const log = (entry) => appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(entry)}\n`)
    log({ corrects: round, brief, resumed, prompt })
    for (const args of plan.calls ?? []) {
      const { status, stderr } = await call(...args)
      log({ called: args.join(' '), status, said: stderr })
    }
    for (const [number, reason] of Object.entries(plan.answers ?? {}))
      await wl('build', 'answer', slug, number, reason)
    for (const [number, reason] of Object.entries(plan.spec ?? {}))
      await wl('build', 'answer', slug, number, '--spec', reason)
    if (plan.code) {
      appendFileSync('titles.js', `${plan.code}\n`)
      await call('check', '--for', slug)
    }
    process.exit(0)
  }
  // A build that only asked goes on in its conversation, with nothing to approve yet.
  if (resumed && !builds && !prompt.includes('Read the approved spec at ')) {
    if (words !== 'I approve the checked result.')
      throw new Error('Expected the person’s exact result approval.')
    await wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
    process.exit(0)
  }
  const model = argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null
  const earlier = join('.wholeloop', 'work', slug, 'earlier-build.md')
  if (existsSync(earlier))
    appendFileSync(
      env.WHOLELOOP_TEST_RUN_LOG,
      `${JSON.stringify({ earlier: readFileSync(earlier, 'utf8') })}\n`,
    )
  // The named models never collapse the spaces, and go on trying until somebody ends their turn.
  if ((env.WHOLELOOP_TEST_RUN_FAILS ?? '').split(',').includes(model)) {
    const attempts = Number(env.WHOLELOOP_TEST_RUN_FAILS_TIMES ?? 3)
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      writeFileSync(
        'titles.js',
        `module.exports = (value) => value.trim() // ${model} ${attempt}\n`,
      )
      writeFileSync(
        'titles.test.js',
        "const { test } = require('node:test')\nconst assert = require('node:assert/strict')\n" +
          "test('collapses spaces', () => assert.equal(require('./titles.js')('a  b'), 'a b'))\n",
      )
      await call('check', '--for', slug)
      await hang(`failure ${attempt}`)
      const command = `wl check --for ${slug}`
      console.log(
        JSON.stringify(
          claude
            ? {
                type: 'assistant',
                session_id: session,
                message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] },
              }
            : {
                type: 'tool_use',
                sessionID: session,
                part: { tool: 'bash', state: { status: 'completed', input: { command } } },
              },
        ),
      )
      // Time for the controller to end the turn here, when it is going to.
      if (attempt === 2) await new Promise((resolve) => setTimeout(resolve, 750))
    }
    console.log(
      JSON.stringify({
        type: 'text',
        sessionID: session,
        part: { type: 'text', text: 'Which spaces should stay?' },
      }),
    )
    process.exit(0)
  }
  const reviewed = prompt.includes('Another model reviewed your commit')
  if (reviewed && env.WHOLELOOP_TEST_RUN_ANSWER) {
    await wl('build', 'answer', slug, '1', env.WHOLELOOP_TEST_RUN_ANSWER)
    if (env.WHOLELOOP_TEST_RUN_ANSWER_COMMITS)
      await wl('build', 'commit', slug, '--message', 'fix(titles): keep the change')
    process.exit(0)
  }
  const defaultsEmpty = run.tracker?.id === '32'
  const rework = reviewed || prompt.includes('Address the recorded review finding:')
  const host = prompt.includes('Address the recorded host feedback')
  const brief = host ? readFileSync(join('.wholeloop', 'work', slug, 'feedback.md'), 'utf8') : ''
  const repairBlank = /^## (?:Required check|Check): blank title$/m.test(brief)
  const existingBlank = readFileSync('titles.js', 'utf8').includes('Untitled')
  writeFileSync(
    'titles.js',
    defaultsEmpty || repairBlank || existingBlank
      ? `module.exports = (value) => value.trim().replace(/ +/g, ' ') || 'Untitled'${host && !repairBlank ? ' // addressed host finding' : ''}\n`
      : `module.exports = (value) => value.trim().replace(/ +/g, ' ')${rework ? ' // addressed finding' : ''}\n`,
  )
  const fallback =
    slug === 'collapse-repeated-spaces-in-titles' ? 'collapses repeated spaces' : 'collapses spaces'
  const criterion =
    [run.tracker?.body ?? '', approvedSpec]
      .map((text) => /checked by test "([^"]+)"/.exec(text)?.[1])
      .find(Boolean) ?? fallback
  // The tests that were there stay, because a change that loses one waits for the person.
  const own = [criterion, 'collapses spaces', 'blank title CI']
  const kept = readFileSync('titles.test.js', 'utf8')
    .split('\n')
    .filter((line) => /^test\('/.test(line) && !own.some((name) => line.includes(`'${name}'`)))
    .map((line) => `${line.replaceAll('title(', 'titles(')}\n`)
    .join('')
  writeFileSync(
    'titles.test.js',
    "const { test } = require('node:test')\n" +
      "const assert = require('node:assert/strict')\n" +
      "const titles = require('./titles.js')\n" +
      kept +
      `test('${criterion}', () => assert.equal(${defaultsEmpty ? "titles(' '), 'Untitled'" : "titles('a  b'), 'a b'"}))\n` +
      (repairBlank || existingBlank
        ? "test('blank title CI', () => assert.equal(titles(' '), 'Untitled'))\n"
        : ''),
  )
  // Other files that the change touches, such as the script of a check.
  for (const [file, text] of Object.entries(JSON.parse(env.WHOLELOOP_TEST_RUN_ALSO ?? '{}')))
    writeFileSync(file, text)
  // Each attempt at a goal leaves the next number of the test, and the last one stays.
  if (env.WHOLELOOP_TEST_RUN_NUMBERS && run.goalOf) {
    const numbers = env.WHOLELOOP_TEST_RUN_NUMBERS.split(',')
    const attempt = Number(/-(\d+)$/.exec(slug)?.[1] ?? 1)
    writeFileSync('page-weight', `${numbers[attempt - 1] ?? numbers.at(-1)} KB\n`)
  }
  await hang('build')
  // A model whose check says no, and that has nothing else to try.
  if (env.WHOLELOOP_TEST_RUN_GIVES_UP || (env.WHOLELOOP_TEST_RUN_NUMBERS && run.goalOf)) {
    const { status } = await call('check', '--for', slug)
    if (status || env.WHOLELOOP_TEST_RUN_GIVES_UP) process.exit(0)
  } else await wl('check', '--for', slug)
  if (prompt.includes('The review of wl comes next')) {
    appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify({ builds: slug, prompt })}\n`)
    if (!env.WHOLELOOP_TEST_HASTY) process.exit(0)
    const { status, stderr } = await call(
      'build',
      'commit',
      slug,
      '--message',
      'fix(titles): early',
    )
    const early = { early: status, said: stderr }
    appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `${JSON.stringify(early)}\n`)
    process.exit(0)
  }
  if (run.approvals === 'spec-and-result') process.exit(0)
  // A model can take its own commit for the last step, once the checks have passed.
  if (mode === 'checked-once' && !corrected) process.exit(0)
  const told = await wl('build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
  appendFileSync(env.WHOLELOOP_TEST_RUN_LOG, `Told: ${told}`)
} else if (step === 'pull request') throw new Error('The pull request step needs no client.')
