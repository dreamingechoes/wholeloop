// npm run measure:skill [client]: the skill wl-qa in each installed client, for a build of wl and for a pull
// request. The clients, Git and wl are the real ones, each one with a home of its own. The model is a script
// of this process, so it needs no account and spends nothing.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { runTurn } from '../../src/shared/headless.js'
import { findOnPath } from '../../src/shared/path-command.js'
import { type Client, hands } from '../agent/project.js'
import { LOGIN, writeExecutable } from '../smoke/executable.js'
import { firstPush } from '../smoke/origin.js'
import { asPerson } from '../smoke/person.js'
import { type Script, type Step, standIn } from '../tool/model.js'

const CLIENTS: readonly Client[] = ['claude', 'codex', 'opencode']
const SLUG = 'collapse-repeated-spaces-in-titles'
const BRANCH = 'fix/only-two-spaces'
const CRITERION = 'Three spaces in a row become one.'
/** A line of the skill that no other text of the run has. */
const SKILL = 'Show the evidence for the request'
const title = (body: string) => `module.exports = function title(value) {\n  return ${body}\n}\n`
const CASE = `node -e "process.exit(require('./titles.js')('a   b') === 'a b' ? 0 : 1)"`

interface Part {
  part: number
  text: string
}

/** Every text that the client sent, wherever its protocol keeps it. */
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : []
}

/** What a reader answers. It says that a case fails only where the file of the change is wrong. */
function answer(prompt: string, role: string): string {
  const evidence = prompt.split('<evidence>\n')[1]?.split('\n')[0] ?? '{}'
  const { requested } = JSON.parse(evidence)
  if (role === 'split')
    return JSON.stringify({
      criteria: requested.map(({ id, text }: { id: number; text: string }) => ({
        id,
        parts: [text],
      })),
    })
  if (role === 'judge')
    return JSON.stringify({ scope: 'only', reason: 'It asks for three spaces.' })
  if (role === 'tests')
    return JSON.stringify({
      tests: requested.files.map((file: string) => ({
        file,
        mistake: 'Keeping the repeated spaces.',
        evidence: 'titles.test.js compares the title.',
      })),
    })
  return JSON.stringify({
    answers: requested.parts.map(({ part, text }: Part) => ({
      part,
      evidence: 'titles.js:2 replaces the spaces.',
      example: 'Three spaces.',
      ...(text === CRITERION
        ? { status: 'not met', location: 'titles.js:2', command: CASE }
        : { status: 'met' }),
    })),
  })
}

/** The session that has the skill, and the readers that wl starts from it, ask the same server. */
function play(client: Client, target: string, seen: { skill: boolean; report: boolean }): Script {
  const { shell, read } = hands(client, () => '')
  return (body, done) => {
    const sent = texts(JSON.parse(body))
    const prompt = sent.find((text) => text.includes('QA role: '))
    const role = prompt && /QA role: ([a-z]+)/.exec(prompt)?.[1]
    if (prompt && role) {
      const copy = /\/[^\s"']+\/reading(?=[\s"'/<]|$)/.exec(sent.join('\n'))?.[0]
      if (!done) return read(client === 'codex' || !copy ? 'titles.js' : join(copy, 'titles.js'))
      return answer(prompt, role)
    }
    // OpenCode gives the model the name of a skill, and the model asks for its text.
    const loads = client === 'opencode' ? 1 : 0
    if (done < loads) return { name: 'skill', input: { id: 'wl-qa' } }
    seen.skill ||= sent.some((text) => text.includes(SKILL))
    if (done === loads) {
      const step = shell(`wl qa run ${target}`)
      return client === 'codex'
        ? { ...step, input: { ...step.input, yield_time_ms: 30_000 } }
        : step
    }
    const shown = sent.at(-1) ?? ''
    const waiting = /session ID (\d+)/.exec(shown)?.[1]
    if (client === 'codex' && waiting && done < 8)
      return {
        name: 'write_stdin',
        input: { session_id: Number(waiting), chars: '', yield_time_ms: 30_000 },
      } satisfies Step
    // The person needs the case as it ran, with its three spaces.
    seen.report ||= sent.some(
      (text) =>
        /^QA passed, round 1/m.test(text) ||
        (/^QA failed, round 1/m.test(text) && text.includes(CASE)),
    )
    return 'The report is above.'
  }
}

/** What a person has after following the lines that wl install prints. */
function allow(client: Client, home: string, port: number) {
  const own = `http://127.0.0.1:${port}`
  const change = (path: string, edit: (settings: Record<string, unknown>) => object) => {
    const file = join(home, path)
    const now = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    writeFileSync(file, JSON.stringify(edit(now)))
  }
  if (client === 'claude') {
    change('.claude/settings.json', (now) => ({
      ...now,
      permissions: { ...(now.permissions as object), allow: ['Bash(wl:*)'] },
    }))
    return
  }
  if (client === 'codex') {
    const file = join(home, '.codex/config.toml')
    const before = existsSync(file) ? readFileSync(file, 'utf8') : ''
    writeFileSync(
      file,
      `model_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${own}/v1"\nwire_api = "responses"\n${before}`,
    )
    mkdirSync(join(home, '.codex/rules'), { recursive: true })
    writeFileSync(
      join(home, '.codex/rules/default.rules'),
      'prefix_rule(pattern = ["wl"], decision = "allow")\n',
    )
    return
  }
  change('.config/opencode/opencode.json', (now) => ({
    ...now,
    permissions: [
      { action: 'shell', resource: '*', effect: 'ask' },
      { action: 'shell', resource: 'wl *', effect: 'allow' },
      ...((now.permissions as object[]) ?? []),
    ],
    provider: {
      local: {
        ...{ npm: '@ai-sdk/openai-compatible', name: 'local' },
        options: { baseURL: `${own}/v1`, apiKey: 'not-a-key' },
        models: { m: { name: 'm', tool_call: true, limit: { context: 1e5, output: 1000 } } },
      },
    },
  }))
}

/** How a person starts a session with the skill, as the documentation of each client says. */
const session = (client: Client, target: string) =>
  client === 'claude'
    ? ['-p', `/wl-qa ${target}`, '--verbose', '--output-format', 'stream-json']
    : client === 'codex'
      ? ['exec', '--json', '--model', 'local', '--sandbox', 'workspace-write', `$wl-qa ${target}`]
      : ['run', '--model', 'local/m', `@wl-qa ${target}`]

async function measure(client: Client): Promise<boolean> {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-skill-')))
  const [project, home, bin] = ['project', 'home', 'bin'].map((name) => join(folder, name)) as [
    string,
    string,
    string,
  ]
  for (const path of [home, bin]) mkdirSync(path)
  cpSync('measure/fixture', project, { recursive: true })
  const seen = { skill: false, report: false }
  let target = ''
  const model = await standIn((body, done) => play(client, target, seen)(body, done))
  const env: NodeJS.ProcessEnv = {
    // Only these, so that no account of the person reaches a client by mistake.
    ...{ HOME: home, LANG: 'C.UTF-8', TMPDIR: process.env.TMPDIR, SHELL: '/bin/sh' },
    PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter),
    ...{ WHOLELOOP_HOME: join(folder, 'store'), WHOLELOOP_PROJECTS: join(folder, 'projects') },
    WL_SMOKE_PR: join(folder, 'pull-request.json'),
    ...(client === 'claude'
      ? { ANTHROPIC_API_KEY: 'not-a-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${model.port}` }
      : {}),
  }
  const run = (name: string, args: string[], cwd = project) =>
    execFileSync(name, args, {
      cwd,
      env: name === 'wl' ? asPerson({ ...env, PATH: `${own}${delimiter}${env.PATH}` }) : env,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim()
  const wl = (...args: string[]) => JSON.parse(run('wl', [...args, '--json']))
  /** A failed report ends with 1, and it is still the report. */
  const saved = (name: string) => {
    try {
      return wl('qa', 'show', name).report
    } catch (error) {
      return JSON.parse((error as { stdout: string }).stdout).report
    }
  }
  const lines: string[] = []
  // The terminal of the person, only for what the script does before the session. Inside it, wl finds
  // the real client above it.
  const own = join(folder, 'person')
  mkdirSync(own)
  writeExecutable(join(own, 'ps'), LOGIN)
  let passed = false
  try {
    const node = process.execPath
    writeExecutable(join(bin, 'wl'), `#!/bin/sh\nexec "${node}" "${resolve('dist/wl.mjs')}" "$@"\n`)
    writeExecutable(
      join(bin, 'gh'),
      `#!/bin/sh\nexec "${node}" "${resolve('measure/smoke/gh-command.mjs')}" "$@"\n`,
    )
    run('git', ['init', '--quiet', '--initial-branch=main'])
    run('git', ['config', 'user.name', 'Measure'])
    run('git', ['config', 'user.email', 'measure@example.invalid'])
    run('wl', ['install', client])
    allow(client, home, model.port)
    run('wl', ['config', 'set', 'run-client', client, '--user'])
    run('wl', [
      ...['config', 'set', 'run-model', client === 'opencode' ? 'local/m' : 'local', '--user'],
    ])
    run('git', ['add', '-A'])
    run('git', ['commit', '--quiet', '-m', 'chore: prepare the project'])
    firstPush(project, join(folder, 'origin.git'))

    // A build that passed its checks and meets its two criteria.
    const plan = wl('plan', 'start', SLUG, '--type', 'fix', 'Collapse repeated spaces in titles')
    writeFileSync(plan.spec, readFileSync('measure/spec.md'))
    wl('plan', 'approve', SLUG)
    const { worktree } = wl('build', 'start', SLUG)
    writeFileSync(join(worktree, 'titles.js'), title(`value.trim().replace(/ +/g, ' ')`))
    writeFileSync(
      join(worktree, 'titles.test.js'),
      `${readFileSync('measure/fixture/titles.test.js', 'utf8')}test('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))\n`,
    )
    wl('check', '--for', SLUG)

    // A pull request of somebody else, which only handles two spaces.
    run('git', ['switch', '--quiet', '-c', BRANCH])
    writeFileSync(join(project, 'titles.js'), title(`value.trim().replace('  ', ' ')`))
    run('git', ['commit', '--quiet', '-am', 'fix: collapse spaces'])
    run('git', ['push', '--quiet', 'origin', BRANCH])
    run('git', ['switch', '--quiet', 'main'])
    const body = `Titles keep repeated spaces.\n\n## Acceptance criteria\n\n- [ ] ${CRITERION}\n`
    const request = join(folder, 'request.md')
    writeFileSync(request, body)
    const url = run('gh', [
      ...['pr', 'create', '--head', BRANCH, '--base', 'main'],
      ...['--title', 'fix: collapse spaces', '--body-file', request],
    ])

    passed = true
    for (const [what, name, expected] of [
      ['a build of wl', SLUG, 'passed'],
      ['a pull request', url.split('/').at(-1) ?? '', 'failed'],
    ] as const) {
      target = name
      seen.skill = false
      seen.report = false
      const from = performance.now()
      const turn = await runTurn(client, session(client, name), project, env, 180_000)
      const seconds = Math.round((performance.now() - from) / 1000)
      let state = 'no report'
      let proof = ''
      try {
        const report = saved(name)
        state = report.state
        proof = report.cases
          .map((item: { outcome: string; exit: number }) => `${item.outcome}, exit ${item.exit}`)
          .join('; ')
      } catch (error) {
        proof = String((error as { stderr?: string }).stderr ?? error).split('\n')[0] ?? ''
      }
      const good = seen.skill && seen.report && state === expected
      passed &&= good
      lines.push(
        `| ${what} | ${seen.skill ? 'yes' : 'no'} | ${state}${proof ? ` (${proof})` : ''} | ${seen.report ? 'yes' : 'no'} | ${seconds}s |`,
      )
      if (!good)
        lines.push('', turn.error ?? '', turn.stderr.slice(-1500), turn.output.slice(-3000), '')
    }
  } catch (error) {
    passed = false
    lines.push(String((error as { stderr?: string }).stderr || error))
  } finally {
    model.close()
  }
  console.log(
    [
      `## ${client} ${execFileSync(client, ['--version'], { encoding: 'utf8' }).trim()}`,
      '',
      '| Target | The model received the skill | Result of wl | The report came back | Time |',
      '| --- | --- | --- | --- | --- |',
      ...lines,
      '',
      passed ? 'PASS' : `FAIL, kept in ${folder}`,
      '',
    ].join('\n'),
  )
  if (passed) rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  return passed
}

export async function main(args: string[]): Promise<number> {
  let failed = false
  for (const client of CLIENTS.filter((name) => !args.length || args.includes(name))) {
    if (!findOnPath(client, process.env)) {
      console.log(`## ${client}\n\nNot measured: it is not installed.\n`)
      continue
    }
    failed = !(await measure(client)) || failed
  }
  return failed ? 1 : 0
}
