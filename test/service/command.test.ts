// The service is installed, shown and removed with a home of its own. A small program stands for the
// one of each system and remembers what it was asked, and the shell of this machine is the real one.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { factoryService, startFactory } from '../../src/service/command.js'
import { definitionText, isFor, programIn, serviceNames } from '../../src/service/definition.js'
import { account } from '../../src/shared/account.js'
import { CliError } from '../../src/shared/errors.js'
import { ownProcess } from '../../src/shared/processes.js'
import { withLocationEnv } from '../../src/state/location.js'
import { type FactoryService, readHold, readService, saveService } from '../../src/state/service.js'
import { VERSION } from '../../src/version.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SECRET = 'a-value-that-stays-here'
/** Keeps what is loaded in a file beside it, and writes down each request. */
const SYSTEM = `#!/usr/bin/env node
import { appendFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
const words = process.argv.slice(2).filter((word) => word !== '--user')
const here = dirname(process.argv[1])
const loaded = join(here, 'loaded')
appendFileSync(join(here, 'asked'), words.join(' ') + '\\n')
const [verb] = words
if (['bootstrap', 'enable'].includes(verb)) writeFileSync(loaded, '')
if (['bootout', 'disable'].includes(verb)) rmSync(loaded, { force: true })
if (verb === 'show') console.log('MainPID=0\\nExecMainStatus=127\\nUnitFileState=' + (existsSync(loaded) ? 'enabled' : 'disabled'))
if (verb === 'show-user') console.log('Linger=no')
if (['print', 'cat'].includes(verb) && !existsSync(loaded)) process.exit(113)
if (verb === 'print') console.log('\\tlast exit code = 127')
`

function fixture(client: string) {
  const root = tempRepo()
  const home = tempDir()
  const bin = tempDir()
  const store = join(home, 'store')
  for (const name of ['launchctl', 'systemctl', 'loginctl'])
    writeExecutable(join(bin, name), SYSTEM)
  writeExecutable(join(bin, 'claude'), client)
  const wl = join(process.cwd(), 'dist', 'wl.mjs')
  writeExecutable(join(bin, 'wl'), `#!/bin/sh\nexec ${process.execPath} ${wl} "$@"\n`)
  // What a person has in the files of their shell, with something that prints at its start.
  const profile = `echo Welcome\nexport PATH="${bin}:${dirname(process.execPath)}:$PATH"\nexport WHOLELOOP_HOME="${store}"\n`
  const files = ['.zshrc', '.bash_profile', '.profile']
  const profiles = (text: string) => {
    for (const name of files) writeFileSync(join(home, name), text)
  }
  profiles(profile)
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    WHOLELOOP_HOME: store,
    SERVICE_API_KEY: SECRET,
  }
  const invoke = async (platform: NodeJS.Platform, ...args: string[]) => {
    const io = { ...memoryIo(root, env), program: join(bin, 'wl') }
    const [sub, ...rest] = args
    const code = await withLocationEnv(env, () =>
      sub === 'start'
        ? startFactory(rest, io, root, store, platform)
        : factoryService(args, io, root, store, platform),
    )
    return { code, text: io.stdout.join('\n') }
  }
  const asked = () =>
    existsSync(join(bin, 'asked')) ? readFileSync(join(bin, 'asked'), 'utf8').split('\n') : []
  return { root, home, bin, store, env, invoke, asked, profiles, profile }
}

const SIGNED_IN = '#!/bin/sh\necho \'{"loggedIn": true, "email": "someone@example.com"}\'\n'

it.concurrent.each([
  ['darwin', 'Library/LaunchAgents/dev.wholeloop.factory.', 'bootstrap', 'bootout'],
  ['linux', '.config/systemd/user/wholeloop-factory-', 'enable', 'disable'],
] as const)(
  'installs, shows and removes the service of %s',
  async (platform, start, load, unload) => {
    const f = fixture(SIGNED_IN)
    const install = ['install', '--parallel', '2', '--interval', '5']
    const plan = await f.invoke(platform, ...install)
    expect(plan.text).toContain('This file would be written, for your user only:\n  ~/' + start)
    expect(plan.text).toContain('It runs: wl factory --watch --stay --interval 5 --parallel 2')
    expect(plan.text).toContain(
      'Install it with: wl factory service install --interval 5 --parallel 2 --apply',
    )
    expect(plan.text).toContain('claude is signed in.')
    expect(plan.text).toContain('It waits until there is a policy')
    expect(plan.text.includes('loginctl enable-linger')).toBe(platform === 'linux')
    const file = join(f.home, plan.text.split('\n')[1]?.trim().slice(2) ?? '')
    // Without --apply nothing is written and nothing is asked of the system but how it is.
    expect(existsSync(file)).toBe(false)
    expect(f.asked().some((line) => line.startsWith(load))).toBe(false)
    expect((await f.invoke(platform, 'status')).text).toContain('No factory service is installed')

    // The system starts nothing here, so this stands for the process that it would start.
    f.env.WHOLELOOP_SERVICE_MS = '10000'
    const started = setInterval(() => {
      if (!existsSync(file)) return
      clearInterval(started)
      const at = new Date().toISOString()
      const working = { started: at, since: at, state: 'watching', failures: 0 } as const
      saveService(f.store, f.root, { ...ownProcess(), ...working })
    }, 20)
    const done = JSON.parse((await f.invoke(platform, ...install, '--apply', '--json')).text)
    f.env.WHOLELOOP_SERVICE_MS = '0'
    expect(done).toMatchObject({
      answered: true,
      ...{ schema: 'wholeloop/factory-service@1', done: 'installed', file },
      ...{ installed: true, loaded: true, held: false },
      clients: [{ client: 'claude', state: 'signed in' }],
    })
    const text = readFileSync(file, 'utf8')
    expect(text).toBe(done.content)
    const wl = join(f.bin, 'wl')
    expect(text).toContain(`exec ${wl} factory --watch --stay`)
    for (const kept of [SECRET, f.env.PATH, f.store, 'someone@example.com'])
      expect(text).not.toContain(kept)
    expect(f.asked().filter((line) => line.startsWith(load))).toHaveLength(1)

    const { mtimeMs } = statSync(file)
    expect((await f.invoke(platform, ...install, '--apply')).text).toContain('Already installed')
    expect(statSync(file).mtimeMs).toBe(mtimeMs)
    expect(f.asked().filter((line) => line.startsWith(load))).toHaveLength(1)
    expect((await f.invoke(platform, 'status')).text).toContain(`is installed: ~/${start}`)
    // Other options replace the file, and the system reads it again.
    expect((await f.invoke(platform, 'install')).text).toContain('This file would be changed')
    const silent = await f.invoke(platform, 'install', '--apply')
    expect(silent.code).toBe(1)
    expect(silent.text).toContain('wl has not answered from there')
    expect(silent.text.includes('Files & Folders')).toBe(platform === 'darwin')
    expect(f.asked().filter((line) => line.startsWith(load))).toHaveLength(2)

    saveService(f.store, f.root, {
      ...(readService(f.store, f.root) as FactoryService),
      state: 'ended',
    })
    expect((await f.invoke(platform, 'status')).text).toContain(
      'The last time that the system started it, it ended with 127.',
    )
    const alive = { started: '2026-12-01T10:00:00.000Z', since: '2026-12-01T10:00:00.000Z' }
    const working = { ...ownProcess(), ...alive, state: 'watching', failures: 0 } as const
    saveService(f.store, f.root, { ...working, wl: '0.0.1' })
    expect((await f.invoke(platform, 'status')).text).toContain(', wl 0.0.1). See wl status.')
    expect(JSON.parse((await f.invoke(platform, 'status', '--json')).text).process.wl).toBe('0.0.1')
    saveService(f.store, f.root, working)
    expect((await f.invoke(platform, 'status')).text).toContain('wl that was not recorded')
    saveService(f.store, f.root, { ...working, state: 'ended' })
    // A service that is not running is started by the word of the person.
    expect((await f.invoke(platform, 'start')).text).toContain('The factory goes on.')
    expect(f.asked().some((line) => /^(kickstart|start)/.test(line))).toBe(true)
    expect(readHold(f.store, f.root)).toMatchObject({ held: false })

    expect((await f.invoke(platform, 'remove')).text).toContain('This would end the service')
    expect(existsSync(file)).toBe(true)
    expect((await f.invoke(platform, 'remove', '--apply')).text).toContain('Removed: ~/')
    expect(existsSync(file)).toBe(false)
    expect(f.asked().some((line) => line.startsWith(unload))).toBe(true)
    expect(
      JSON.parse((await f.invoke(platform, 'remove', '--apply', '--json')).text),
    ).toMatchObject({
      ...{ done: 'already', installed: false },
    })
    await expect(f.invoke(platform, 'start')).rejects.toThrow('Nothing keeps a factory alive')
  },
)

it.concurrent('keeps the wl that installed it, and says when that one is gone', async () => {
  const f = fixture(SIGNED_IN)
  f.env.WHOLELOOP_SERVICE_MS = '0'
  const first = join(tempDir(), 'wl')
  renameSync(join(f.bin, 'wl'), first)
  // Another wl comes first in the PATH of the shell, and it would say that it was used.
  const used = join(f.home, 'used')
  writeExecutable(join(f.bin, 'wl'), `#!/bin/sh\ntouch ${used}\n`)
  const asked = async (...args: string[]) => {
    const io = { ...memoryIo(f.root, f.env), program: first }
    await withLocationEnv(f.env, () => factoryService(args, io, f.root, f.store, 'darwin'))
    return io.stdout.join('\n')
  }
  // The trial from the login shell already starts it by its path.
  const { file } = JSON.parse(await asked('install', '--apply', '--json'))
  const [, ...words] = [...readFileSync(file, 'utf8').matchAll(/<string>(.*)<\/string>/g)]
    .slice(0, 4)
    .map(([, word = '']) => word.replaceAll('&amp;', '&'))
  const [shell = '', ...args] = words
  const command = args.map((word) => word.replace(/ factory .*$/, ' --version'))
  const started = spawnSync(shell, command, { env: f.env, encoding: 'utf8' })
  expect(started.stdout).toContain(VERSION)
  expect(existsSync(used)).toBe(false)
  expect(JSON.parse(await asked('status', '--json'))).toMatchObject({ program: first })
  expect(await asked('status')).not.toContain('is gone')
  rmSync(first)
  expect(await asked('status')).toContain(`The wl that it starts is gone: ${first}.`)
  expect(JSON.parse(await asked('status', '--json'))).toMatchObject({ program: first, gone: true })
  expect(existsSync(used)).toBe(false)
})

it.concurrent('finds what would only work in this terminal', async () => {
  const f = fixture('#!/bin/sh\necho \'{"loggedIn": false}\'\nexit 1\n')
  expect((await f.invoke('darwin', 'install')).text).toContain(
    'claude has no sign-in there, so its turns would not work.',
  )
  const refused = async (text: string) => {
    f.profiles(text)
    return f.invoke('darwin', 'install', '--apply').then(
      () => '',
      (error: CliError) => `${error.message} ${error.next}`,
    )
  }
  // The files of a shell can end it before it gets to wl.
  expect(await refused('exit 3\n')).toContain('wl did not answer from your login shell')
  expect(await refused(f.profile.replace(f.store, `${f.store}-other`))).toContain('another store')
  expect(existsSync(join(f.home, 'Library', 'LaunchAgents'))).toBe(false)
})

it('knows its own file from the one of another repository with the same name', () => {
  const { shell } = account()
  for (const system of ['launchd', 'systemd'] as const) {
    const [name, longer] = serviceNames(system, "/work/it's 100% $here/Titles & co")
    expect(name).toMatch(/titles-co$/)
    expect(longer).toMatch(/titles-co-[0-9a-f]{6}$/)
    const root = "/work/it's 100% $here/Titles & co"
    for (const program of ['/opt/bin/wl', "/work/it's 100% \\ $here/wl & co"]) {
      const args = ['factory', '--watch']
      const text = definitionText(system, name, { root, shell, program, args })
      expect(programIn(system, text, root)).toBe(program)
    }
    const own = { root, shell, program: 'wl', args: ['factory', '--watch'] }
    const text = definitionText(system, name, own)
    // The file of an earlier version has only the name, and it is still the one of the repository.
    expect(programIn(system, text, root)).toBeNull()
    expect(isFor(system, text, root)).toBe(true)
    expect(isFor(system, text, '/work/Titles & co')).toBe(false)
  }
})

it('refuses where the system has no services of a person', async () => {
  const f = fixture(SIGNED_IN)
  await expect(f.invoke('win32', 'status')).rejects.toThrow(CliError)
})
