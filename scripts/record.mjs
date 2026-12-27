// Records the pictures that move in the documentation, from the wl that was just built (#717):
// npm run record -- <tour|setup|view>. Nobody writes what they show, so they are made again when wl changes.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { recordPage } from './record-page.mjs'
import { terminalSvg } from './recording.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const COLUMNS = 72

const RECORDINGS = {
  tour: {
    title: 'wl tour',
    says: 'One invented change goes from its idea to its result. The model says that it is done, wl runs the tests and refuses the commit, and the change is corrected, reviewed, proposed and measured.',
    command: 'wl tour',
    types: Array(3).fill(['[Enter]', '\r']),
    lines: 20,
    seconds: 27,
  },
  setup: {
    title: 'wl setup',
    says: 'wl says what is ready in a repository, asks what the repository does not say, and shows everything that it will write before it writes it.',
    command: 'wl setup',
    types: [...Array(4).fill(['> ', '\r']), ['change an answer:', 'y\r'], ['[Y/n]', 'y\r']],
    lines: 20,
    seconds: 27,
  },
}

/** A person at their terminal, in a folder where nothing of this computer can be read or written. */
function place(folder) {
  const bin = join(folder, 'bin')
  const home = join(folder, 'home')
  const project = join(folder, 'dates')
  for (const path of [bin, home, project]) mkdirSync(path)
  const script = (name, text) =>
    writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 })
  for (const name of ['node', 'npm'])
    symlinkSync(join(dirname(process.execPath), name), join(bin, name))
  script('wl', `exec node "${join(root, 'dist', 'wl.mjs')}" "$@"`)
  script('claude', 'echo "2.1.0 (Claude Code)"')
  script('gh', 'exit 0')
  // The end of the tour opens a page, and nobody is there to see it.
  for (const name of ['open', 'xdg-open']) script(name, 'exit 0')
  // Whoever records is not always at a terminal of their own, and wl only asks there.
  script('ps', 'case "$*" in *comm=*) printf "1 login\\n" ;; *) exec /bin/ps "$@" ;; esac')
  const env = {
    HOME: home,
    PATH: [bin, '/usr/bin', '/bin'].join(':'),
    TMPDIR: folder,
    TERM: 'xterm-256color',
    LANG: 'en_US.UTF-8',
    WHOLELOOP_PROJECTS: join(home, '.wholeloop', 'projects'),
    WHOLELOOP_HOME: join(home, '.local', 'share', 'wholeloop'),
    GIT_CONFIG_NOSYSTEM: '1',
  }
  const git = (...args) => execFileSync('git', args, { cwd: project, env })
  writeFileSync(
    join(project, 'package.json'),
    `${JSON.stringify({ name: 'dates', scripts: { test: 'node --test' } }, null, 2)}\n`,
  )
  writeFileSync(
    join(project, 'dates.test.js'),
    "require('node:test')('a date has its year', () => {})\n",
  )
  git('init', '--quiet', '--initial-branch=main')
  git('remote', 'add', 'origin', 'https://github.com/example/dates.git')
  git('config', 'user.name', 'Ada')
  git('config', 'user.email', 'ada@example.invalid')
  git('add', '--all')
  git('commit', '--quiet', '--message', 'chore: start')
  /** The folder of this recording says nothing to a reader, and a name of 64 letters does not fit. */
  const short = (text) =>
    text
      // What the terminal says when its input ends.
      .replaceAll('^D\b\b', '')
      .replaceAll(home, '~')
      .replaceAll(project, '~/code/dates')
      .replace(/\b([0-9a-f]{8})[0-9a-f]{56}\b/g, '$1…')
  return { env, project, short }
}

/** Node has no terminal to give. script comes with macOS and with Linux, and each one takes its command in its way. */
function session({ command, types }, { env, project }) {
  const line = `stty cols ${COLUMNS} rows 50; ${command}`
  const args =
    process.platform === 'darwin'
      ? ['-q', '/dev/null', 'sh', '-c', line]
      : ['-qec', line, '/dev/null']
  return new Promise((resolve, reject) => {
    const child = spawn('sh', ['-c', 'cat | script "$@"', 'sh', ...args], {
      cwd: project,
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
      timeout: 60_000,
    })
    const pieces = [{ at: 0, text: `$ ${command}\r\n` }]
    const left = [...types]
    const started = performance.now()
    child.stdout.setEncoding('utf8').on('data', (text) => {
      pieces.push({ at: performance.now() - started, text })
      // The terminal shows the last keys before its input ends, so that they are not lost.
      if (!left.length) child.stdin.end()
      const [after, keys] = left[0] ?? []
      if (!after || !text.trimEnd().endsWith(after.trimEnd())) return
      left.shift()
      setTimeout(() => child.stdin.write(keys), 50)
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code
        ? reject(
            new Error(`${command} ended with ${code}.\n${pieces.map(({ text }) => text).join('')}`),
          )
        : resolve(pieces),
    )
  })
}

async function record(name, folder) {
  if (name === 'view') return recordPage(root, folder)
  const { title, says, lines, seconds, ...how } = RECORDINGS[name]
  const where = place(folder)
  const pieces = (await session(how, where)).map(({ at, text }) => ({
    at,
    text: where.short(text),
  }))
  return terminalSvg({ title, says, pieces, columns: COLUMNS, lines, seconds })
}

const [name = ''] = process.argv.slice(2)
if (name !== 'view' && !Object.hasOwn(RECORDINGS, name))
  throw new Error('Name one of them: npm run record -- <tour|setup|view>')
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-record-')))
try {
  const image = await record(name, folder)
  const file = join(root, 'docs', 'images', `${name}.svg`)
  writeFileSync(file, image)
  console.log(`Recorded ${file} (${Math.round(Buffer.byteLength(image) / 1000)} kB)`)
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
}
