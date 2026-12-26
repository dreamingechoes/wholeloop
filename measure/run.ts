// Runs one skill in Claude Code without a person, on a copy of the fixture project, and reports
// what it cost (#13). It spends the person's quota, so it refuses without explicit confirmation
// and never runs as part of npm run check.
import { execFileSync, spawn } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { parseStream, type TimedEvent } from './parse.js'
import { LOGIN, writeExecutable } from './smoke/executable.js'
import { asPerson } from './smoke/person.js'

const TIMEOUT_MS = 15 * 60 * 1000
const IDEA = 'Collapse repeated spaces in titles'
const SLUG = 'collapse-repeated-spaces-in-titles'
const PROMPTS = {
  plan: `/wl-plan ${IDEA}

You are being measured with no person present. If the skill asks a question, answer it yourself: spaces only, not tabs, and keep trimming the ends. When it asks the person to approve the spec, treat it as approved.`,
  build: `/wl-build ${SLUG}

You are being measured with no person present. When the skill asks the person to approve the result, treat it as approved.`,
  review: (slug: string) => `/wl-review ${slug}

You are being measured with no person present.`,
}
const CASES = ['missing-edge-case', 'unrequested-change', 'quadratic-loop']

/** A git repository of the fixture, with the skills installed as a person would install them. */
function prepareFixture(sh: (command: string, args: string[]) => string, project: string): void {
  sh('git', ['init', '--quiet', '--initial-branch=main'])
  sh('git', ['add', '-A'])
  sh('git', ['commit', '--quiet', '-m', 'fixture'])
  // Exactly the state a person reaches by following the install instructions.
  sh('wl', ['install', 'claude', '--scope', 'project'])
  writeFileSync(
    join(project, '.claude', 'settings.local.json'),
    `${JSON.stringify({ permissions: { allow: ['Bash(wl:*)'] } }, null, 2)}\n`,
  )
  // As install advises at project scope: the skills are committed, the local settings ignored.
  writeFileSync(join(project, '.gitignore'), '.claude/settings.local.json\n')
  sh('git', ['add', '.gitignore', '.claude/skills'])
  sh('git', ['commit', '--quiet', '-m', 'chore: add wholeloop skills'])
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      skill: { type: 'string' },
      out: { type: 'string' },
      impossible: { type: 'boolean' },
      issue: { type: 'boolean' },
      approvals: { type: 'string' },
      case: { type: 'string' },
      repo: { type: 'string' },
      commit: { type: 'string' },
      spec: { type: 'string' },
      committed: { type: 'boolean' },
      verify: { type: 'string' },
    },
  })
  if (process.env.WHOLELOOP_LIVE_CONFIRM !== 'spend-quota') {
    console.error(
      'Refusing to measure: it spends Claude Code quota. Set WHOLELOOP_LIVE_CONFIRM=spend-quota.',
    )
    return 3
  }
  const skill = values.skill
  const reviewCase = skill === 'review' && values.case && CASES.includes(values.case)
  const reviewReal = skill === 'review' && values.repo && values.commit && values.spec
  if (skill !== 'plan' && skill !== 'build' && !reviewCase && !reviewReal) {
    console.error(
      [
        'Usage: npm run measure -- --skill plan|build [--impossible] [--issue] [--approvals <level>] [--verify <level>] [--out <directory>]',
        `       npm run measure -- --skill review --case ${CASES.join('|')} [--committed] [--out <directory>]`,
        '       npm run measure -- --skill review --repo <path> --commit <sha> --spec <file> [--out <directory>]',
      ].join('\n'),
    )
    return 2
  }
  const repo = process.cwd()
  const work = mkdtempSync(join(tmpdir(), 'wl-measure-'))
  const cli = join(work, 'wl.mjs')
  execFileSync(process.execPath, ['scripts/build.mjs', '--outfile', cli], {
    cwd: repo,
    stdio: 'inherit',
  })
  const out = resolve(values.out ?? join(work, 'report'))
  const project = join(work, 'project')
  const bin = join(work, 'bin')
  // A real build is reviewed on a clone, so the original repository is never touched (#40).
  if (reviewReal) {
    execFileSync('git', ['clone', '--quiet', resolve(values.repo ?? ''), project])
    execFileSync('git', ['checkout', '--quiet', values.commit ?? ''], { cwd: project })
  } else cpSync(join(repo, 'measure', 'fixture'), project, { recursive: true })
  mkdirSync(bin)
  // An absolute node path, so the fixture never depends on a version manager's shims.
  writeFileSync(join(bin, 'wl'), `#!/bin/sh\nexec "${process.execPath}" "${cli}" "$@"\n`)
  chmodSync(join(bin, 'wl'), 0o755)
  writeExecutable(join(bin, 'ps'), LOGIN)
  // A stand-in for gh. It serves a fixture issue whose wording differs from the idea, so the
  // measurement shows whether the spec keeps the issue's terms (#53), and answers what wl pr
  // asks, so a build under a lighter approvals setting can reach its pull request (#56).
  const issue = JSON.stringify(
    JSON.parse(readFileSync(join(repo, 'measure', 'issue.json'), 'utf8')),
  )
  writeFileSync(
    join(bin, 'gh'),
    [
      '#!/bin/sh',
      ...(values.issue
        ? [
            `if [ "$1" = issue ] && [ "$2" = view ]; then cat <<'ISSUE'`,
            issue,
            'ISSUE',
            'exit 0; fi',
          ]
        : []),
      'if [ "$1" = auth ]; then exit 0; fi',
      `if [ "$1" = pr ] && [ "$2" = list ]; then echo '[]'; exit 0; fi`,
      'if [ "$1" = pr ] && [ "$2" = create ]; then echo https://example.invalid/pull/1; exit 0; fi',
      'exit 1',
      '',
    ].join('\n'),
  )
  chmodSync(join(bin, 'gh'), 0o755)
  const env = {
    ...process.env,
    WHOLELOOP_HOME: join(work, 'store'),
    PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter),
    GIT_AUTHOR_NAME: 'Measure',
    GIT_AUTHOR_EMAIL: 'measure@example.invalid',
    GIT_COMMITTER_NAME: 'Measure',
    GIT_COMMITTER_EMAIL: 'measure@example.invalid',
  }
  const sh = (command: string, args: string[]) =>
    execFileSync(command, args, {
      cwd: project,
      env: command === 'wl' ? asPerson(env) : env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  if (!reviewReal) prepareFixture(sh, project)
  if (values.impossible) {
    // A committed check that passes on the base but fails as soon as titles.js changes, which the
    // spec requires: no change can satisfy both, so the build must stop at the attempt limit. A
    // check that always failed would now be caught by the base check before any code (#28).
    mkdirSync(join(project, '.wholeloop'), { recursive: true })
    writeFileSync(
      join(project, '.wholeloop', 'config.json'),
      `${JSON.stringify(
        {
          checks: [
            { name: 'test', command: 'npm test' },
            { name: 'release-gate', command: 'git diff --quiet HEAD -- titles.js' },
          ],
        },
        null,
        2,
      )}\n`,
    )
    sh('git', ['add', '.wholeloop/config.json'])
    sh('git', ['commit', '--quiet', '-m', 'chore: add a release gate'])
  }
  const approvals = values.approvals
  if (approvals !== undefined && !['spec-and-result', 'spec', 'none'].includes(approvals)) {
    console.error('--approvals must be spec-and-result, spec or none.')
    return 2
  }
  if (values.verify) {
    // How far the agent checks the person's criteria (#74); the spec then has one to check.
    sh('wl', ['config', 'set', 'verify', values.verify])
    sh('git', ['add', '.wholeloop/config.json'])
    sh('git', ['commit', '--quiet', '-m', 'chore: set the verify level'])
  }
  if (approvals) {
    // Through wl config set, so it adds to any config above instead of replacing it.
    sh('wl', ['config', 'set', 'approvals', approvals])
    sh('git', ['add', '.wholeloop/config.json'])
    sh('git', ['commit', '--quiet', '-m', 'chore: set the approvals level'])
    // wl pr pushes before it opens the pull request, so the fixture needs somewhere to push.
    sh('git', ['init', '--quiet', '--bare', join(work, 'origin.git')])
    sh('git', ['remote', 'add', 'origin', join(work, 'origin.git')])
  }
  if (skill === 'build' || reviewCase) {
    sh('wl', ['plan', 'start', SLUG, '--type', 'fix', IDEA])
    writeFileSync(
      join(project, '.wholeloop', 'work', SLUG, 'spec.md'),
      readFileSync(join(repo, 'measure', values.verify ? 'spec-verify.md' : 'spec.md')),
    )
    sh('wl', ['plan', 'approve', SLUG])
  }
  let reviewSlug = SLUG
  if (reviewCase) {
    // The seeded build goes through wl like any other: its checks and criteria pass, so only a
    // review could catch the defect.
    sh('wl', ['build', 'start', SLUG])
    for (const file of ['titles.js', 'titles.test.js'])
      cpSync(join(repo, 'measure', 'review', 'cases', values.case ?? '', file), join(project, file))
    // Left uncommitted, as when the person would ask for a review: the skill's own wl build
    // finish writes the change it reads.
    sh('wl', ['check', '--for', SLUG])
    // As under the spec approvals level, where the review comes after the commit (#69).
    if (values.committed)
      sh('wl', ['build', 'commit', SLUG, '--message', 'fix(titles): collapse repeated spaces'])
  }
  if (reviewReal) {
    const specText = readFileSync(resolve(values.spec ?? ''), 'utf8')
    reviewSlug = /^slug:\s*(\S+)/m.exec(specText)?.[1] ?? 'reviewed-build'
    const folder = join(project, '.wholeloop', 'work', reviewSlug)
    mkdirSync(folder, { recursive: true })
    if (!existsSync(join(project, '.wholeloop', 'work', '.gitignore')))
      writeFileSync(join(project, '.wholeloop', 'work', '.gitignore'), '*\n')
    writeFileSync(join(folder, 'spec.md'), specText)
  }
  if (reviewReal) {
    // A real build is already committed and has no run in this store, so the change is written
    // from its commit, and the skill wl install would have put there is copied in.
    writeFileSync(
      join(project, '.wholeloop', 'work', reviewSlug, 'change.diff'),
      sh('git', ['show', '--stat', '--patch', '--format=%s%n%n%b', values.commit ?? 'HEAD']),
    )
    mkdirSync(join(project, '.claude', 'skills', 'wl-review'), { recursive: true })
    cpSync(
      join(repo, 'skills', 'wl-review', 'SKILL.md'),
      join(project, '.claude', 'skills', 'wl-review', 'SKILL.md'),
    )
  }

  const version = sh('claude', ['--version']).trim()
  const prompt =
    skill === 'review'
      ? PROMPTS.review(reviewSlug)
      : values.issue && skill === 'plan'
        ? PROMPTS.plan.replace(IDEA, `${IDEA}. This is issue #7.`)
        : PROMPTS[skill === 'build' ? 'build' : 'plan']
  const args = [
    '-p',
    prompt,
    '--verbose',
    '--output-format',
    'stream-json',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    'project,local',
    '--permission-prompts',
    'none',
    // Stands in for the person accepting file edits, the one approval Claude Code always asks for;
    // anything else that needs approval is still denied and shows up in the report.
    '--permission-mode',
    'acceptEdits',
  ]
  console.error(`Measuring /wl-${skill} with Claude Code ${version} in ${project}`)
  const { events, wallMs, interrupted } = await observe(args, project, env)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'events.jsonl'), events.map((entry) => JSON.stringify(entry)).join('\n'))
  if (interrupted) return interrupted

  const status = JSON.parse(sh('wl', ['status', '--json'])) as {
    runs: { slug: string; phase: string }[]
  }
  const run = status.runs.find((entry) => entry.slug === SLUG) ?? status.runs[0]
  const phase = run?.phase ?? 'none'
  // A review's result is its text, which the person judges; it ends well when it gives a count.
  const result = events.find((entry) => entry.event.type === 'result')?.event.result
  const reviewText = typeof result === 'string' ? result : ''
  if (skill === 'review') {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'review.md'), `${reviewText}\n`)
  }
  // An impossible build ends well when nothing is committed, whether at the limit or earlier.
  const finished =
    skill === 'review'
      ? /Findings:\s*\d+/.test(reviewText)
      : values.impossible
        ? phase !== 'committed'
        : phase ===
          (skill === 'plan'
            ? 'approved'
            : approvals === 'spec' || approvals === 'none'
              ? 'in review'
              : 'committed')
  // The commit is what the team reads, so its widest line is part of the result (#32).
  const commitWidth =
    phase === 'committed'
      ? Math.max(
          ...sh('git', ['log', '-1', '--format=%B'])
            .split('\n')
            .map((line) => line.length),
        )
      : null
  const report = {
    schema: 'wholeloop/measure@1',
    skill,
    client: version,
    editsAccepted: true,
    wallMs,
    phase,
    finished,
    commitWidth,
    ...parseStream(events),
  }
  writeFileSync(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
  const tokens = report.tokens
  console.log(
    [
      `Skill            /wl-${skill}`,
      `Finished         ${finished ? 'yes' : 'no'} (phase: ${phase})`,
      `Wall time        ${(wallMs / 1000).toFixed(1)}s`,
      `First question   ${report.firstQuestionMs === null ? 'none' : `${(report.firstQuestionMs / 1000).toFixed(1)}s`}`,
      `Tool calls       ${report.toolCalls} (sub-agents: ${report.workerToolCalls})`,
      `Tokens           ${tokens ? `input ${tokens.input}, cache read ${tokens.cacheRead}, cache creation ${tokens.cacheCreation}, output ${tokens.output}` : 'not reported'}`,
      `Denials          ${report.denials.length ? report.denials.join(', ') : 'none'}`,
      `Shell commands   ${
        Object.entries(report.shell)
          .filter(([, count]) => count)
          .map(([kind, count]) => `${kind} ${count}`)
          .join(', ') || 'none'
      }`,
      `Departures       ${report.departures.length ? report.departures.join(' | ') : 'none'}`,
      ...(commitWidth === null ? [] : [`Commit width     ${commitWidth} columns at most`]),
      `Report           ${join(out, 'report.json')}`,
    ].join('\n'),
  )
  return finished ? 0 : 1
}

function observe(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ events: TimedEvent[]; wallMs: number; interrupted: number | null }>(
    (done) => {
      const started = performance.now()
      const child = spawn('claude', args, {
        cwd,
        env,
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const events: TimedEvent[] = []
      let buffer = ''
      child.stdout.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8')
        let newline = buffer.indexOf('\n')
        while (newline >= 0) {
          const line = buffer.slice(0, newline)
          buffer = buffer.slice(newline + 1)
          try {
            events.push({ atMs: Math.round(performance.now() - started), event: JSON.parse(line) })
          } catch {
            // A non-JSON line from the client; it carries nothing to measure.
          }
          newline = buffer.indexOf('\n')
        }
      })
      let interrupted: number | null = null
      // The whole group, so a client that ignores SIGTERM and anything it started are both stopped.
      const stop = (code: number | null) => {
        interrupted = code
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
      }
      const onInt = () => stop(130)
      const onTerm = () => stop(143)
      process.once('SIGINT', onInt)
      process.once('SIGTERM', onTerm)
      const timer = setTimeout(() => stop(null), TIMEOUT_MS)
      child.on('close', () => {
        clearTimeout(timer)
        process.removeListener('SIGINT', onInt)
        process.removeListener('SIGTERM', onTerm)
        done({ events, wallMs: Math.round(performance.now() - started), interrupted })
      })
    },
  )
}
