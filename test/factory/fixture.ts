// All factory tests share the same isolated native client and tracker fixture.
import { cpSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { publishSeed, tempDir } from '../helpers/temp.js'

/** Preparing a project installs the skills and commits. One case of each run does it for the rest. */
function preparedProject() {
  const work = tempDir()
  const shared = process.env.WHOLELOOP_TEST_REPO_SEEDS
  const seed = shared && join(shared, 'factory-project')
  const prepare = (prepared?: { folder: string; from: string }) =>
    prepareFixture(
      process.cwd(),
      work,
      'opencode',
      undefined,
      join(process.cwd(), 'dist', 'wl.mjs'),
      undefined,
      prepared,
    )
  if (seed && existsSync(seed))
    return prepare({
      folder: join(seed, 'work'),
      from: readFileSync(join(seed, 'from'), 'utf8'),
    })
  const project = prepare()
  if (seed)
    publishSeed(seed, (candidate) => {
      cpSync(work, join(candidate, 'work'), { recursive: true, verbatimSymlinks: true })
      writeFileSync(join(candidate, 'from'), work)
    })
  return project
}

export function fixture() {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  // The scripted person answers in a fixture terminal, even when the gate runs inside a client.
  writeExecutable(join(bin, 'ps'), LOGIN)
  const project = preparedProject()
  const log = join(bin, 'turns')
  project.env.PATH = `${bin}${delimiter}${project.env.PATH}`
  project.env.WHOLELOOP_TEST_RUN_LOG = log
  project.env.WHOLELOOP_TEST_CLI = project.cli
  // The actual native turn still runs the compiled CLI. Dispatch the controller in-process
  // so its repeated setup and resume calls avoid extra Node startup in the gate.
  return {
    ...project,
    log,
    async scripted(...args: string[]) {
      const io = memoryIo(project.project, project.env)
      const code = await run(args, io)
      if (code !== 0) throw new Error(io.stderr.join('\n') || io.stdout.join('\n'))
      return io.stdout.join('\n').trim()
    },
    async command(args: string[]) {
      const io = memoryIo(project.project, project.env)
      // The factory works as a service does, with nobody to ask.
      if (args[0] === 'factory') delete io.confirm
      const code = await run(args, io)
      return { code, output: io.stdout.join('\n') }
    },
  }
}

/** Only what the fixture needs, so a client installed on this machine is not found. */
export function isolatePath(f: { env: NodeJS.ProcessEnv }) {
  const bin = tempDir()
  symlinkSync(process.execPath, join(bin, 'node'))
  const own = (f.env.PATH ?? '').split(delimiter).slice(0, 2)
  f.env.PATH = [...own, bin, '/usr/bin', '/bin'].join(delimiter)
}
