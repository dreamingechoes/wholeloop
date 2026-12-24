import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyShell, parseStream, type TimedEvent } from '../../measure/parse.js'
import { approvalProblems, parseSpec } from '../../src/plan/spec.js'
import { tempDir } from '../helpers/temp.js'

const assistant = (id: string, content: unknown[], parent?: string): Record<string, unknown> => ({
  type: 'assistant',
  ...(parent ? { parent_tool_use_id: parent } : {}),
  message: { id, content },
})
const timed = (...events: Record<string, unknown>[]): TimedEvent[] =>
  events.map((event, index) => ({ atMs: index * 100, event }))

describe('stream parser', () => {
  it('counts every block of a message once, and keeps sub-agent work apart', () => {
    const report = parseStream(
      timed(
        assistant('m1', [{ type: 'text', text: 'Starting.' }]),
        assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]),
        assistant('m1', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]),
        assistant('m2', [{ type: 'text', text: 'Which locale should titles use?' }]),
        assistant(
          'w1',
          [
            { type: 'tool_use', id: 't2', name: 'Read', input: {} },
            { type: 'text', text: 'worker note?' },
          ],
          't1',
        ),
        {
          type: 'result',
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            cache_read_input_tokens: 100,
            cache_creation_input_tokens: 20,
          },
          permission_denials: [{ tool_name: 'Write' }],
        },
      ),
    )
    expect(report).toEqual({
      toolCalls: 1,
      workerToolCalls: 1,
      tools: ['Bash'],
      visibleTextBlocks: 2,
      firstQuestionMs: 300,
      tokens: { input: 10, output: 5, cacheRead: 100, cacheCreation: 20 },
      denials: ['Write'],
      shell: { wl: 0, 'read-only': 0, other: 0, 'writes-file': 0, compound: 0, 'git-write': 0 },
      departures: [],
      resultSeen: true,
      isError: false,
    })
  })

  it.each([
    ['wl check --for collapse-spaces', 'wl'],
    ['wl build commit x --message "fix: a; b && c"', 'wl'],
    ['git status --short', 'read-only'],
    ['ls -la .wholeloop', 'read-only'],
    ['npm test 2>&1', 'other'],
    ['node --test > /dev/null', 'other'],
    [`cat > package.json <<'EOF'\n{"private":true}\nEOF`, 'writes-file'],
    ['echo done >> notes.md', 'writes-file'],
    ['npm test | tee out.log', 'writes-file'],
    ['ls -la .wholeloop; wl --help; wl help config 2>&1 | head -50', 'compound'],
    ['git branch --show-current && git status --short', 'read-only'],
    ['ls; cat package.json; cat titles.js 2>/dev/null', 'read-only'],
    ['npm ci && npm test', 'compound'],
    [
      'git stash push --include-untracked --message "wl finance build in progress" && git switch main',
      'git-write',
    ],
    ['git -c commit.gpgsign=false commit -m "x"', 'git-write'],
    ['git rebase --autostash fix/status-public-fixture', 'git-write'],
    ['sed -n 185,240p lib/mdx.ts', 'read-only'],
    ['sed -n 1,20p lib/mdx.ts; grep -n date README.md', 'read-only'],
    ["sed -i '' 's/a/b/' lib/mdx.ts", 'other'],
    ["sed -n -i '' 's/a/b/p' lib/mdx.ts", 'other'],
  ])('classifies %j as %s', (command, kind) => {
    expect(classifyShell(command)).toBe(kind)
  })

  it('counts shell commands and lists the ones that leave the path', () => {
    const bash = (id: string, command: string) =>
      assistant(id, [{ type: 'tool_use', id, name: 'Bash', input: { command } }])
    const report = parseStream(
      timed(
        bash('a', 'wl build start x'),
        bash('b', "cat > package.json <<'EOF'\n{}\nEOF"),
        bash('c', 'wl check --for x'),
        bash('d', 'git rebase main'),
      ),
    )
    expect(report.shell).toMatchObject({ wl: 2, 'writes-file': 1, 'git-write': 1 })
    expect(report.departures).toEqual(["cat > package.json <<'EOF'\n{}\nEOF", 'git rebase main'])
  })

  it('reports a truncated stream as not finished', () => {
    const report = parseStream(timed(assistant('m1', [{ type: 'text', text: 'Working' }])))
    expect(report.resultSeen).toBe(false)
    expect(report.tokens).toBeNull()
  })
})

describe('npm run measure', () => {
  it('refuses without explicit quota confirmation, before doing anything', () => {
    const temporary = tempDir()
    const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temporary }
    delete env.WHOLELOOP_LIVE_CONFIRM
    const result = spawnSync(
      process.execPath,
      ['scripts/measure.mjs', 'measure/run.ts', '--skill', 'plan'],
      {
        env,
        encoding: 'utf8',
      },
    )
    expect(result.status).toBe(3)
    expect(result.stderr).toContain('WHOLELOOP_LIVE_CONFIRM=spend-quota')
    expect(readdirSync(temporary)).toEqual([])
  })

  it('stops a client that ignores SIGTERM, and everything it started, when interrupted', async () => {
    const bin = tempDir('wl-fake-claude-')
    const pids = join(bin, 'pids')
    const temporary = tempDir()
    writeFileSync(
      join(bin, 'claude'),
      [
        '#!/usr/bin/env node',
        "const fs = require('node:fs')",
        "if (process.argv.includes('--version')) { console.log('0.0.0 (fake)'); process.exit(0) }",
        `fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n')`,
        "process.on('SIGTERM', () => {})",
        'setInterval(() => {}, 1000)',
        '',
      ].join('\n'),
    )
    chmodSync(join(bin, 'claude'), 0o755)
    const child = spawn(
      process.execPath,
      ['scripts/measure.mjs', 'measure/run.ts', '--skill', 'plan', '--out', join(bin, 'out')],
      {
        env: {
          ...process.env,
          WHOLELOOP_LIVE_CONFIRM: 'spend-quota',
          TMPDIR: temporary,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
        },
        stdio: 'ignore',
      },
    )
    const exited = new Promise<number | null>((done) => child.once('exit', (code) => done(code)))
    try {
      const deadline = Date.now() + 30000
      while (!existsSync(pids) && Date.now() < deadline)
        await new Promise((done) => setTimeout(done, 50))
      expect(existsSync(pids)).toBe(true)
      child.kill('SIGTERM')
      expect(await exited).toBe(143)
      const pid = Number(readFileSync(pids, 'utf8').trim())
      expect(() => process.kill(pid, 0)).toThrow()
      // Only the project of the measured session stays, for the person to read.
      expect(readdirSync(temporary)).toEqual([expect.stringMatching(/^wl-measure-\w{6}$/)])
    } finally {
      child.kill('SIGKILL')
    }
  }, 60000)
})

describe('the build scenario', () => {
  it.each(['measure/spec.md', 'measure/spec-verify.md'])(
    'starts from %s, which wl plan approve accepts',
    (file) => {
      expect(approvalProblems(parseSpec(readFileSync(file, 'utf8')))).toEqual([])
    },
  )
})
