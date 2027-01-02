// Exercise the installed tarball from a separate fixture. Bundled assets must still ship even
// when the CLI can install embedded copies of them, so an incomplete files list fails explicitly.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pack } from './pack.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'wl-package-'))
const install = join(work, 'installed')
const fixture = join(work, 'fixture')
const home = join(work, 'home')
const bin = join(install, 'node_modules', '.bin')
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const run = (command, args, cwd, env = process.env) =>
  execFileSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

try {
  const expected = run(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      'skills/',
      'adapters/',
      'schemas/',
      'recipes/',
      'conventions/',
      'CHANGELOG.md',
    ],
    root,
  )
    .split('\0')
    .filter(Boolean)
  expected.push('dist/wl.mjs', 'dist/core.mjs')
  const manifest = new Map(expected.map((name) => [name, digest(join(root, name))]))
  for (const dir of [install, fixture, home]) mkdirSync(dir)
  const env = {
    ...process.env,
    HOME: home,
    WHOLELOOP_HOME: join(home, 'store'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    OPENCODE_CONFIG_DIR: join(home, 'opencode'),
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    npm_config_cache: join(home, 'npm-cache'),
    npm_config_userconfig: join(home, 'npmrc'),
    npm_config_globalconfig: join(home, 'global-npmrc'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '0',
    PATH: [
      bin,
      dirname(process.execPath),
      ...String(process.env.PATH ?? '')
        .split(delimiter)
        .filter((entry) => relative(root, resolve(entry)).startsWith('..')),
    ].join(delimiter),
  }
  for (const name of [
    'NODE_PATH',
    'NPM_CONFIG_CACHE',
    'NPM_CONFIG_USERCONFIG',
    'NPM_CONFIG_GLOBALCONFIG',
    'NPM_TOKEN',
    'NODE_AUTH_TOKEN',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_CONFIG_PARAMETERS',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_ENTERPRISE_TOKEN',
    'GITHUB_ENTERPRISE_TOKEN',
    'GH_REPO',
    'GH_HOST',
    'CLAUDE_CODE_SESSION_ID',
    'CODEX_THREAD_ID',
    'OPENCODE_SESSION_ID',
    'OPENCODE_CONFIG',
    'OPENCODE_CONFIG_CONTENT',
    'OPENCODE_DB',
  ])
    delete env[name]
  for (const file of [
    env.GIT_CONFIG_GLOBAL,
    env.npm_config_userconfig,
    env.npm_config_globalconfig,
  ])
    writeFileSync(file, '')
  // The publication gives the file that it is about, which can come from npm (#787).
  const packed = process.argv[2] ? resolve(process.argv[2]) : pack(root, work, { env }).file
  run(
    'npm',
    [
      'install',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--package-lock=false',
      '--prefix',
      install,
      packed,
    ],
    install,
    env,
  )
  const packaged = join(install, 'node_modules', 'wholeloop')
  for (const [name, hash] of manifest) {
    const file = join(packaged, name)
    if (!existsSync(file) || digest(file) !== hash)
      throw new Error(`Packed package is missing or changed: ${name}`)
  }
  // No tracker, login or native session may be discovered in this fixture.
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  writeFileSync(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n', { mode: 0o755 })
  run('git', ['init', '--quiet', '--template='], fixture, env)
  const wl = (...args) => run(join(bin, 'wl'), args, fixture, env)
  console.log(wl('--version'))
  console.log(wl('--help'))
  for (const client of ['claude', 'codex', 'opencode']) {
    const { settings, rule } = JSON.parse(wl('install', client, '--json'))
    mkdirSync(dirname(settings), { recursive: true })
    const content =
      client === 'codex'
        ? rule
        : JSON.stringify(
            client === 'claude'
              ? { permissions: { allow: [rule] } }
              : {
                  permissions: [
                    { action: 'shell', resource: '*', effect: 'ask' },
                    JSON.parse(rule),
                  ],
                },
          )
    writeFileSync(settings, `${content}\n`)
    // The file was replaced, so the access to the person's folder has to be written again.
    wl('install', client)
    // Without a client, doctor also asks the repository for its checks and its origin.
    console.log(wl('doctor', client))
  }
  const [, page] = wl('view', '--no-open').split('Page: ')
  if (!readFileSync(fileURLToPath(page), 'utf8').includes('id="data">{"readAt"'))
    throw new Error('The packed page of wl view has no data.')
  console.log(`PACK PASS (${manifest.size} installed assets verified)`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
