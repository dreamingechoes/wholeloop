// Every smoke run owns its own checkout, bare origin and records, so merge can be scripted locally.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { runTurn } from '../../src/shared/headless.js'
import { findRun } from '../../src/state/runs.js'
import { LOGIN, writeExecutable } from './executable.js'
import type { StepModels } from './factory.js'
import { firstPush, pushMain } from './origin.js'
import { asPerson } from './person.js'
import type { SmokeClient } from './run.js'

export const SLUG = 'collapse-repeated-spaces-in-titles'

interface PullRequest {
  body: string
  head: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  headRefOid: string
  baseRefOid: string
  isDraft: boolean
  number: number
  url: string
  baseRefName: string
}

export function prepareFixture(
  repo: string,
  work: string,
  client: SmokeClient,
  model?: string,
  compiledCli?: string,
  models?: StepModels,
  /** A folder that this function prepared before with the same arguments, to copy it. */
  prepared?: { folder: string; from: string },
) {
  const project = join(work, 'project')
  const store = join(work, 'store')
  const projects = join(work, 'projects')
  const bin = join(work, 'bin')
  // The gate already built the exact CLI once. A live smoke still builds its own copy.
  const cli = compiledCli ?? join(work, 'wl.mjs')
  const origin = join(work, 'origin.git')
  const pr = join(work, 'pull-request.json')
  const gitConfig = join(work, 'gitconfig')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    WHOLELOOP_HOME: store,
    // The layout a new user gets, whatever this terminal is set to.
    WHOLELOOP_WORKSPACE: 'user',
    WHOLELOOP_PROJECTS: projects,
    WHOLELOOP_LAST_READ_MS: '0',
    // The gate runs the same small check only once. A live smoke has no such folder.
    PATH: [bin, process.env.WHOLELOOP_TEST_COMMANDS, dirname(process.execPath), process.env.PATH]
      .filter(Boolean)
      .join(delimiter),
    GIT_AUTHOR_NAME: 'Wholeloop Smoke',
    GIT_AUTHOR_EMAIL: 'smoke@example.invalid',
    GIT_COMMITTER_NAME: 'Wholeloop Smoke',
    GIT_COMMITTER_EMAIL: 'smoke@example.invalid',
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '0',
    WL_SMOKE_PR: pr,
  }
  for (const adapter of Object.values(ADAPTERS))
    for (const name of adapter.environment.sessionVariables) delete env[name]
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_CONFIG_PARAMETERS',
    'GH_REPO',
    'GH_HOST',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_ENTERPRISE_TOKEN',
    'GITHUB_ENTERPRISE_TOKEN',
  ])
    delete env[name]

  const sh = (command: string, args: string[]) =>
    execFileSync(command, args, { cwd: project, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  // The script takes the decisions of the person, whatever started it.
  const wl = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args], {
      ...{ cwd: project, env: asPerson(env), encoding: 'utf8', stdio: 'pipe' },
    }).trim()
  const git = (...args: string[]) => sh('git', args)

  if (prepared) {
    // Sets what the client reads from the environment. The files it writes come from the copy.
    configureClient(client, project, work, env, model, models)
    copyPrepared(prepared, work)
  } else {
    cpSync(join(repo, 'measure', 'fixture'), project, { recursive: true })
    mkdirSync(bin)
    mkdirSync(projects)
    // These repositories live for one run, and every push would start Git's maintenance twice.
    writeFileSync(
      gitConfig,
      '[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n[receive]\n\tautogc = false\n',
    )
    if (!compiledCli)
      execFileSync(process.execPath, ['scripts/build.mjs', '--outfile', cli], { cwd: repo })
    writeExecutable(join(bin, 'ps'), LOGIN)
    writeExecutable(
      join(bin, 'wl'),
      `#!/usr/bin/env node
const { appendFileSync, realpathSync } = require('node:fs')
const { dirname, join, relative, isAbsolute, sep } = require('node:path')
const work = dirname(dirname(process.argv[1]))
const cwd = realpathSync(process.cwd())
const outside = ['project', 'projects'].every((folder) => {
  const path = relative(realpathSync(join(work, folder)), cwd)
  return isAbsolute(path) || path === '..' || path.startsWith('..' + sep)
})
if (outside) {
  process.stderr.write('Smoke commands must stay in the fixture checkout or its build checkouts.\\n')
  process.exit(3)
}
// Loading the CLI in this process avoids starting a second Node for every native command.
// Keep the native transcript, including the refusal text and the actual CLI exit code.
const args = process.argv.slice(2)
const log = process.env.WL_SMOKE_COMMAND_LOG
const stdout = [], stderr = []
if (log) {
  for (const [stream, chunks] of [[process.stdout, stdout], [process.stderr, stderr]]) {
    const write = stream.write.bind(stream)
    stream.write = (chunk, ...options) => {
      chunks.push(chunk.toString())
      return write(chunk, ...options)
    }
  }
  process.on('exit', (code) => {
    const lines = (stderr.join('') || stdout.join('')).trim().split(/\\r?\\n/)
    const message = [...new Set([...lines.slice(0, 3), ...lines.filter(line => line.startsWith('Next:'))])].join('\\n')
    appendFileSync(log, JSON.stringify({ args, code, message }) + '\\n')
  })
}
process.argv[1] = ${JSON.stringify(cli)}
// The gate starts one build of this command hundreds of times.
if (${Boolean(compiledCli)} && process.env.WHOLELOOP_TEST_REPO_SEEDS)
  require('node:module').enableCompileCache(join(process.env.WHOLELOOP_TEST_REPO_SEEDS, 'compiled'))
import(require('node:url').pathToFileURL(process.argv[1]).href).catch((error) => {
  process.stderr.write(String(error) + '\\n')
  process.exitCode = 4
})
`,
    )
    writeExecutable(
      join(bin, 'gh-slow'),
      `#!/bin/sh\nexec "${process.execPath}" "${join(repo, 'measure/smoke/gh-command.mjs')}" "$@"\n`,
    )
    writeExecutable(
      join(bin, 'gh'),
      readFileSync(join(repo, 'measure/smoke/gh-fast.sh'), 'utf8').replace(
        '__PORT__',
        process.env.WHOLELOOP_TEST_HOST_PORT ?? '__PORT__',
      ),
    )

    git('init', '--quiet', '--template=', '--initial-branch=main')
    configureClient(client, project, work, env, model, models)
    // Only the isolated OpenCode configuration may receive the folder. For Claude Code the entry
    // would go to the person's real settings, so the fixture's own project settings hold it.
    execFileSync(
      process.execPath,
      [cli, 'install', client, '--scope', client === 'opencode' ? 'user' : 'project'],
      {
        cwd: project,
        env: client === 'opencode' ? env : { ...env, WHOLELOOP_WORKSPACE: 'repository' },
        stdio: 'pipe',
      },
    )
    // Factory tests exercise queue and policy. The native smoke still detects the package script, and
    // runs each new test without the change.
    // The task list is served over HTTP, so a spec can check it against the running change (#411).
    mkdirSync(join(project, '.wholeloop'), { recursive: true })
    writeFileSync(
      join(project, '.wholeloop', 'config.json'),
      JSON.stringify({
        ...(compiledCli
          ? {
              checks: [{ name: 'test', command: 'node titles.test.js' }],
              'test-sensitivity': 'off',
            }
          : {}),
        'app-start': 'node server.js',
        'app-ready': '/health',
      }),
    )
    git('add', '-A')
    git('commit', '--quiet', '-m', 'chore: prepare the smoke fixture')
    firstPush(project, origin)
  }
  const repoRoot = realpathSync(project)

  return {
    project,
    cli,
    env,
    store,
    clientStore:
      client === 'opencode' && !model ? 'isolated fixture database' : "person's configured store",
    wl,
    async scripted(...args: string[]) {
      return wl(...args)
    },
    async command(args: string[]) {
      const [node, minutes] = [process.execPath, 30 * 60 * 1000]
      const result = await runTurn(node, [cli, ...args], project, asPerson(env), minutes)
      return { output: result.output, code: result.code ?? 4 }
    },
    head: () => git('rev-parse', 'main'),
    pullRequests(): PullRequest[] {
      const records = `${pr}.items`
      return readdirSync(records).map((name) =>
        JSON.parse(readFileSync(join(records, name), 'utf8')),
      )
    },
    git,

    saveSetup() {
      git('add', '-A')
      git('commit', '--quiet', '-m', 'chore: configure the initiative smoke fixture')
      pushMain(project, origin)
    },
    status(slug = SLUG) {
      // The script needs the recorded phase, without repeating the conflict probes in wl status.
      return findRun(store, repoRoot, slug)
    },
    pullRequest() {
      return JSON.parse(readFileSync(pr, 'utf8')) as PullRequest
    },
    merge() {
      const request = JSON.parse(readFileSync(pr, 'utf8')) as PullRequest
      if (request.state !== 'OPEN') throw new Error('The fixture pull request is not open.')
      const head = git('rev-parse', request.head)
      // The scripted reviewer approves the recorded tree. Only this bare origin receives a push.
      git('switch', '--quiet', 'main')
      git('merge', '--quiet', '--ff-only', head)
      git('push', '--quiet', 'origin', `${head}:refs/heads/main`)
      writeFileSync(
        pr,
        JSON.stringify({
          ...request,
          state: 'MERGED',
          isDraft: false,
          mergedAt: new Date().toISOString(),
          mergeCommit: { oid: head },
          headRefOid: head,
        }),
      )
    },
  }
}

/** Copies a prepared folder, and names the new one in the three files that hold its address. */
function copyPrepared({ folder, from }: { folder: string; from: string }, work: string) {
  cpSync(folder, work, { recursive: true, verbatimSymlinks: true })
  for (const name of [
    'project/.git/config',
    'opencode.json',
    'opencode-config/skills/.wholeloop-install.json',
  ]) {
    const file = join(work, name)
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(from, realpathSync(work)))
  }
}

/**
 * A model on the person's own hardware is only known through the provider they declared for it.
 * The isolated configuration gets its address and models, and nothing that could be a credential.
 */
function declaredProviders(models: (string | undefined)[]) {
  const wanted = new Set(models.flatMap((model) => model?.split('/')[0] ?? []))
  if (!wanted.size) return {}
  const providers: Record<string, unknown> = {}
  try {
    const folder = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
    const file = join(folder, 'opencode', 'opencode.json')
    const { provider = {} } = JSON.parse(readFileSync(file, 'utf8'))
    for (const id of wanted) {
      const { npm, name, options, models: known } = provider[id] ?? {}
      if (known)
        providers[id] = { npm, name, options: { baseURL: options?.baseURL }, models: known }
    }
  } catch {
    // Without a readable configuration, the client only offers the providers it ships.
  }
  return Object.keys(providers).length ? { provider: providers } : {}
}

function configureClient(
  client: SmokeClient,
  project: string,
  work: string,
  env: NodeJS.ProcessEnv,
  model?: string,
  models?: StepModels,
) {
  if (client === 'claude') {
    mkdirSync(join(project, '.claude'), { recursive: true })
    writeFileSync(
      join(project, '.claude', 'settings.json'),
      JSON.stringify({
        permissions: {
          allow: ['Bash(wl:*)'],
          deny: ['WebFetch', 'WebSearch'],
          additionalDirectories: [realpathSync(join(work, 'projects'))],
        },
      }),
    )
    return
  }
  const configRoot = realpathSync(work)
  const config = join(configRoot, 'opencode.json')
  env.OPENCODE_CONFIG = config
  env.OPENCODE_CONFIG_DIR = join(configRoot, 'opencode-config')
  env.XDG_CONFIG_HOME = join(configRoot, 'config')
  // This client keeps provider login and session history in the same database.
  if (!model) env.OPENCODE_DB = join(work, 'opencode.db')
  delete env.OPENCODE_CONFIG_CONTENT
  writeFileSync(
    config,
    JSON.stringify({
      ...declaredProviders([model, models?.build, models?.review]),
      permissions: [
        { action: 'shell', resource: '*', effect: 'deny' },
        { action: 'shell', resource: 'wl *', effect: 'allow' },
        ...['external_directory', 'webfetch', 'websearch', 'subagent'].map((action) => ({
          action,
          resource: '*',
          effect: 'deny',
        })),
        // The supervised plan reads references installed under the isolated client config.
        // The native directory check uses canonical paths, including on macOS temporary folders.
        {
          action: 'external_directory',
          resource: join(configRoot, 'opencode-config', 'skills', '*'),
          effect: 'allow',
        },
      ],
    }),
  )
}
