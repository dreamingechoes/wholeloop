// Clients are allowed to edit the person's folder with one entry that can be taken back, and a
// headless turn never gets it (#463).
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import type { AdapterContext } from '../../src/install/adapter.js'
import { contents, person } from '../helpers/own-folder.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SETTINGS: Record<string, [name: string, text: string][]> = {
  claude: [
    ['no permissions', '{\n  "model": "opus"\n}\n'],
    ['other permissions', '{\n  "permissions": {\n    "allow": ["Bash(wl:*)"]\n  }\n}\n'],
    ['other folders', '{"permissions":{"additionalDirectories":["../docs"],"deny":[]}}'],
    ['an empty list', '{ "permissions": { "additionalDirectories": [] } }'],
    ['an empty object', '{}'],
  ],
  opencode: [
    ['no permissions', '{\n  // My model.\n  "model": "a/b", /* kept */\n}\n'],
    [
      'a stricter rule',
      '{\n  "permissions": [\n    // Ask first.\n    { "action": "*", "resource": "*", "effect": "ask" },\n  ]\n}\n',
    ],
    ['one line', '{"permissions":[{"action":"shell","resource":"wl *","effect":"allow"}]}'],
  ],
  codex: [
    ['no sandbox table', '# Mine.\nmodel = "a"\n\n[mcp_servers.docs]\ncommand = "docs"\n'],
    ['no final line break', 'model = "a"'],
    [
      'a sandbox table',
      '[sandbox_workspace_write] # mine\nnetwork_access = true\n\n[tui]\ntheme = "a"\n',
    ],
    ['other roots', '[sandbox_workspace_write]\nwritable_roots = ["/data"] # mine\n'],
    ['an empty list', '[sandbox_workspace_write]\nwritable_roots = []\n'],
  ],
}
const UNSAFE: [client: string, name: string, text: string][] = [
  ['claude', 'comments', '{ // Broken for the client too.\n}'],
  [
    'claude',
    'a list of another shape',
    '{ "permissions": { "additionalDirectories": "../docs" } }',
  ],
  ['claude', 'no content', ' '],
  ['opencode', 'an unfinished object', '{ "permissions": ['],
  ['opencode', 'the older permissions', '{ "permission": { "bash": { "wl *": "allow" } } }'],
  ['codex', 'a permission profile', 'default_permissions = "work"\n\n[permissions.work]\n'],
  ['codex', 'an inline table', 'sandbox_workspace_write = { network_access = true }\n'],
  ['codex', 'long strings', 'notes = """\n[sandbox_workspace_write]\n"""\n'],
]

function client(id: string) {
  const who = person()
  const adapter = ADAPTERS[id]
  if (!adapter?.folderAccess) throw new Error(`${id} has no folder access`)
  const repo = tempRepo()
  const context: AdapterContext = { home: who.env.HOME ?? '', env: who.env, root: repo, cwd: repo }
  for (const name of adapter.environment.configVariables)
    if (who.env[name] !== undefined && name.endsWith('CONFIG')) who.env[name] = undefined
  who.env.OPENCODE_CONFIG_CONTENT = undefined
  const file = adapter.folderAccess.files(context)[0] ?? ''
  rmSync(file, { force: true })
  mkdirSync(dirname(file), { recursive: true })
  const allowed = () =>
    adapter.folderAccess?.allows(readFileSync(file, 'utf8'), who.projects, context)
  return { who, adapter, repo, file, allowed, label: adapter.label }
}

describe.each(Object.entries(SETTINGS))('wl install %s', (id, cases) => {
  it.each(cases)('adds one entry to settings with %s, and takes it back', async (_name, text) => {
    const { who, repo, file, allowed } = client(id)
    writeFileSync(file, text)
    chmodSync(file, 0o600)
    const said = await who.wl(repo, 'install', id)
    expect(said).toContain(`Added to ${file}:`)
    const changed = readFileSync(file, 'utf8')
    expect(allowed()).toBe(true)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    // One insertion: what the person wrote is still there, in order, around it.
    const extra = changed.length - text.length
    const at = [...changed].findIndex((char, index) => char !== text[index])
    expect(changed.slice(0, at) + changed.slice(at + extra)).toBe(text)
    expect(await who.wl(repo, 'install', id)).toContain('can already edit')
    expect(readFileSync(file, 'utf8')).toBe(changed)
    expect(await who.wl(repo, 'uninstall', id)).toContain('Removed the access to')
    expect(readFileSync(file, 'utf8')).toBe(text)
  })

  it('creates the settings when there are none, and removes them again', async () => {
    const { who, repo, file, allowed } = client(id)
    await who.wl(repo, 'install', id)
    expect(allowed()).toBe(true)
    await who.wl(repo, 'uninstall', id)
    expect(existsSync(file)).toBe(false)
  })

  it('writes through a link, and keeps an entry that the person edited', async () => {
    const { who, repo, file } = client(id)
    const kept = join(tempDir(), 'settings')
    writeFileSync(kept, SETTINGS[id]?.[0]?.[1] ?? '')
    symlinkSync(kept, file)
    await who.wl(repo, 'install', id)
    const text = readFileSync(kept, 'utf8')
    expect(text).toContain(who.projects)
    writeFileSync(kept, text.replace(who.projects, '/elsewhere'))
    expect(await who.wl(repo, 'uninstall', id)).toContain('Remove it by hand')
    expect(readFileSync(kept, 'utf8')).toContain('/elsewhere')
  })

  it('is asked for by wl doctor and when work starts in the client', async () => {
    const { who, repo, adapter, label } = client(id)
    who.env.WHOLELOOP_WORKSPACE = 'repository'
    await who.wl(repo, 'install', id)
    who.env.WHOLELOOP_WORKSPACE = 'user'
    const doctor = async () => {
      const io = who.io(repo)
      await run(['doctor', '--json'], io)
      return JSON.parse(io.stdout.join('')).findings.find(
        ({ name }: { name: string }) => name === `${id} folder`,
      )
    }
    expect(await doctor()).toMatchObject({
      ok: false,
      detail: expect.stringContaining(`run wl install ${id}`),
    })
    const session = { [adapter.environment.sessionVariables[0] ?? '']: 'fixture' }
    const start = async (slug: string) => {
      const io = who.io(repo, session)
      expect(await run(['plan', 'start', slug, 'An idea'], io)).toBe(0)
      return io.stderr.join('\n')
    }
    expect(await start('first-idea')).toContain(`${label} is not allowed to edit ${who.projects}`)
    await who.wl(repo, 'install', id)
    expect(await start('second-idea')).not.toContain('is not allowed to edit')
    expect(await doctor()).toMatchObject({ ok: true })
  })
})

it.each(UNSAFE)(
  'leaves %s settings with %s alone and prints the lines',
  async (id, _name, text) => {
    const { who, repo, file } = client(id)
    writeFileSync(file, text)
    const said = await who.wl(repo, 'install', id)
    expect(said).toContain('could not be changed safely, so it was left alone')
    expect(said).toContain(who.projects)
    expect(readFileSync(file, 'utf8')).toBe(text)
    await who.wl(repo, 'uninstall', id)
    expect(readFileSync(file, 'utf8')).toBe(text)
  },
)

it('leaves the settings alone while the work stays in the repositories', async () => {
  const { who, repo, file } = client('claude')
  who.env.WHOLELOOP_WORKSPACE = 'repository'
  const before = contents(repo)
  expect(await who.wl(repo, 'install', 'claude')).not.toContain('my projects')
  expect(existsSync(file)).toBe(false)
  expect(contents(repo)).toEqual(before)
})

describe('a headless turn', () => {
  const work = '/projects/blog-1/worktrees/trim-titles'
  const start = (id: string) =>
    ADAPTERS[id]?.headless.start({
      prompt: 'Build it.',
      cwd: work,
      writes: [`${work}/**`],
      reads: [`${work}/.wholeloop/work/trim-titles/spec.md`],
      skills: ['wl-build'],
    })

  it('reads none of the person’s settings in Claude Code', () => {
    const args = start('claude')?.args ?? []
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args.join(' ')).not.toContain('--add-dir')
    expect(args[args.indexOf('--allowedTools') + 1]?.match(/(Edit|Write)\([^)]*\)/g)).toEqual([
      `Edit(/${work}/**)`,
    ])
  })

  // The client was tried with each of these forms: it refuses one slash, a link whose target is
  // not allowed, and a bracket that is not escaped (#471).
  const spec = '.wholeloop/work/trim-titles/spec.md'
  const PLACES: [place: string, folder: string, linked: boolean][] = [
    ['its own folder', 'trim-titles', false],
    ['a folder with a space', 'my projects', false],
    ['a folder reached through a link', 'trim-titles', true],
  ]
  const WRITES: [step: string, writes: string[], rules: string[]][] = [
    ['a plan', [spec], [spec]],
    ['a build of the whole repository', ['**'], ['**']],
    ['a build limited to a folder', ['src', 'src/**'], ['src', 'src/**']],
    [
      'a build limited to a route',
      ['app/(shop)/[slug]', 'app/(shop)/[slug]/**'],
      ['app/(shop)/\\[slug\\]', 'app/(shop)/\\[slug\\]/**'],
    ],
    ['a build limited to an odd name', ['a*b?/**'], ['a\\*b\\?/**']],
  ]
  it.each(
    PLACES.flatMap(([place, folder, linked]) =>
      WRITES.map(([step, writes, rules]) => ({ place, folder, linked, step, writes, rules })),
    ),
  )('allows $step in $place, and nothing else', ({ folder, linked, writes, rules }) => {
    const base = tempDir()
    const real = join(base, folder)
    mkdirSync(real)
    const cwd = linked ? join(base, 'link') : real
    if (linked) symlinkSync(real, cwd, 'dir')
    const args =
      ADAPTERS.claude?.headless.start({
        prompt: 'Go.',
        cwd,
        writes: writes.map((path) => join(cwd, path)),
      }).args ?? []
    const allowed = args[args.indexOf('--allowedTools') + 1]?.split(',') ?? []
    const places = linked ? [cwd, real] : [real]
    expect(allowed.slice(1).sort()).toEqual(
      rules.flatMap((rule) => places.map((at) => `Edit(/${at}/${rule})`)).sort(),
    )
  })

  it('empties the person’s writable roots in Codex', () => {
    const args = start('codex')?.args ?? []
    const at = args.indexOf('sandbox_workspace_write.writable_roots=[]')
    expect(args[at - 1]).toBe('-c')
    expect(at).toBeLessThan(args.indexOf('exec'))
  })

  it('denies everything first in OpenCode, so an earlier rule of the person no longer counts', () => {
    const { permissions } = JSON.parse(start('opencode')?.env?.OPENCODE_CONFIG_CONTENT ?? '{}')
    expect(permissions[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
    const outside = permissions.filter(
      ({ action }: { action: string }) => action === 'external_directory',
    )
    expect(outside).toEqual([])
  })
})
