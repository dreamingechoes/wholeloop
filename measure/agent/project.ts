// A project of its own for one client, with the real wl and Docker, and a script for its model.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { runTurn } from '../../src/shared/headless.js'
import { listRuns } from '../../src/state/runs.js'
import { LOGIN, writeExecutable } from '../smoke/executable.js'
import { firstPush } from '../smoke/origin.js'
import { asPerson } from '../smoke/person.js'
import { type Script, type Step, standIn } from '../tool/model.js'

const NAMES = {
  claude: { shell: 'Bash', read: 'Read', write: 'Write', path: 'file_path' },
  opencode: { shell: 'shell', read: 'read', write: 'write', path: 'path' },
}
export type Client = keyof typeof NAMES | 'codex'
/** On macOS the machine answers for Docker at its own address, and on Linux at the one of the bridge. */
const ADDRESS = process.platform === 'darwin' ? '127.0.0.1' : '172.17.0.1'

/** What a model writes to change a file and to run a command with this client. */
export function hands(client: Client, work: () => string) {
  const shell = (command: string): Step =>
    client === 'codex'
      ? { name: 'exec_command', input: { cmd: command } }
      : { name: NAMES[client].shell, input: { command, description: 'A step of the run' } }
  const write = (path: string, content: string): Step[] => {
    if (client === 'codex') return [shell(`cat > ${path} <<'END'\n${content}END`)]
    const names = NAMES[client]
    const file = join(work(), path)
    // Both clients want a file read before it is replaced.
    return [
      { name: names.read, input: { [names.path]: file } },
      { name: names.write, input: { [names.path]: file, content } },
    ]
  }
  const read = (file: string): Step =>
    client === 'codex'
      ? shell(`cat ${file}`)
      : { name: NAMES[client].read, input: { [NAMES[client].path]: file } }
  return { shell, write, read }
}

type Run = ReturnType<typeof listRuns>[number]
export type Tools = ReturnType<typeof hands>
/** What the model does in this moment of the run, one step after another. */
export type Plan = (run: Run, tools: Tools, request: string) => (Step | undefined)[]

export async function prepare(
  client: Client,
  image: string,
  cli: string,
  plan: Plan,
  grant: string[] = [],
) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-measure-agent-')))
  const [project, store, bin, home] = ['project', 'store', 'bin', 'home'].map((name) =>
    join(folder, name),
  ) as [string, string, string, string]
  for (const path of [store, bin, home]) mkdirSync(path)
  cpSync('measure/fixture', project, { recursive: true })
  const known = () => listRuns(store, {})[0]
  const tools = hands(client, () => {
    const run = known()
    const place = run?.headless?.current?.step === 'plan' ? run.planningWorktree : run?.worktree
    return resolve(project, place ?? '')
  })
  const script: Script = (request, done) => {
    const run = known()
    return run && plan(run, tools, request)[done]
  }
  const model = await standIn(script, ADDRESS)
  const inside = `http://host.docker.internal:${model.port}`
  const env: NodeJS.ProcessEnv = {
    // Only these, so that no variable of the person reaches a container by mistake.
    ...{ HOME: home, LANG: 'C.UTF-8', TMPDIR: process.env.TMPDIR },
    PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter),
    DOCKER_HOST: execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { encoding: 'utf8' },
    ).trim(),
    ...{ WHOLELOOP_HOME: store, WHOLELOOP_PROJECTS: join(folder, 'projects') },
    WL_SMOKE_PR: join(folder, 'pull-request.json'),
    ...(client === 'claude'
      ? { ANTHROPIC_API_KEY: 'not-a-key', ANTHROPIC_BASE_URL: inside }
      : client === 'codex'
        ? { CODEX_API_KEY: 'not-a-key' }
        : { OPENCODE_API_KEY: 'not-a-key' }),
  }
  const run = (name: string, args: string[]) =>
    execFileSync(name, args, {
      cwd: project,
      env: name === 'wl' ? asPerson(env) : env,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim()
  writeExecutable(join(bin, 'wl'), `#!/bin/sh\nexec "${process.execPath}" "${cli}" "$@"\n`)
  // The person answers from a terminal of their own, wherever this was started.
  writeExecutable(join(bin, 'ps'), LOGIN)
  writeExecutable(
    join(bin, 'gh'),
    `#!/bin/sh\nexec "${process.execPath}" "${resolve('measure/smoke/gh-command.mjs')}" "$@"\n`,
  )
  if (client === 'opencode')
    writeFileSync(
      join(project, 'opencode.json'),
      JSON.stringify({
        provider: {
          local: {
            ...{ npm: '@ai-sdk/openai-compatible', name: 'local' },
            options: { baseURL: `${inside}/v1`, apiKey: 'not-a-key' },
            models: { m: { name: 'm', tool_call: true, limit: { context: 1e5, output: 1000 } } },
          },
        },
      }),
    )
  run('git', ['init', '--quiet', '--initial-branch=main'])
  run('git', ['config', 'user.name', 'Measure'])
  run('git', ['config', 'user.email', 'measure@example.invalid'])
  run(
    'wl',
    ['config', 'apply', 'agent-docker', '--shared'].concat(
      ...[`image=${image}`, `hosts=host.docker.internal:${model.port}`].map((value) => [
        '--value',
        value,
      ]),
    ),
  )
  if (client === 'codex') {
    // It takes the address of a model only from its settings, which the binding can mount.
    const settings = join(folder, 'config.toml')
    writeFileSync(
      settings,
      `model_provider = "local"\n[model_providers.local]\nname = "local"\nbase_url = "${inside}/v1"\nwire_api = "responses"\n`,
    )
    const file = join(project, '.wholeloop', 'config.json')
    const config = JSON.parse(readFileSync(file, 'utf8'))
    const binding = config.bindings['run.agent']
    binding.source = binding.source.replace(
      ' --init ',
      ` --init --mount type=bind,source=${settings},target=/etc/codex/config.toml,readonly `,
    )
    writeFileSync(file, JSON.stringify(config))
  }
  const { source } = JSON.parse(readFileSync('recipes/container-docker/recipe.json', 'utf8'))
    .bindings['run.project']
  run('wl', ['config', 'bind', 'run.project', 'command', source.replaceAll('node:22', image)])
  run('wl', ['config', 'set', 'run-review', 'on'])
  run('wl', ['config', 'set', 'run-client', client])
  run('wl', ['config', 'set', 'run-model', client === 'opencode' ? 'local/m' : 'local'])
  run('git', ['add', '-A'])
  run('git', ['commit', '--quiet', '-m', 'chore: prepare the project'])
  firstPush(project, join(folder, 'origin.git'))
  // It fails here when something gets through, before any turn.
  const granted = run('wl', [
    ...['policy', 'grant', '--isolated', '--until', 'draft', '--points', 'spec,result'],
    ...['--kinds', 'fix', '--preset', 'overnight', ...grant],
  ])

  const chosen = ['--client', client, '--model', client === 'opencode' ? 'local/m' : 'local']
  return {
    ...{ folder, project, store, env, model, known, granted },
    /** The same idea again would go on with the run that it has. */
    first: (idea = 'Collapse repeated spaces in titles') => [
      ...['run', '--idea', idea, '--type', 'fix'],
      ...chosen,
    ],
    wl: (...args: string[]) => runTurn('wl', args, project, asPerson(env), 10 * 60_000),
    /** What of the turns is still in Docker. */
    left: () =>
      [
        run('docker', ['ps', '-aq', '--filter', 'label=wholeloop.run']),
        run('docker', ['network', 'ls', '-q', '--filter', 'label=wholeloop.run']),
      ]
        .join('\n')
        .trim(),
  }
}
