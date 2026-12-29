// Exact installation text and ownership cases beyond the common adapter conformance checks.
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { englishList } from '../../src/install/client.js'
import { installFiles, readRecord, uninstallFiles } from '../../src/install/files.js'
import { SKILLS } from '../../src/install/skills.js'
import { VERSION } from '../../src/version.js'
import { memoryIo } from '../helpers/io.js'
import { FILES, readyTools, withOrigin } from '../helpers/own-folder.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const setup = () => {
  const home = tempDir('wl-home-')
  const repo = tempRepo(FILES)
  withOrigin(repo)
  const bin = tempDir('wl-bin-')
  readyTools(bin, ['claude'])
  writeFileSync(join(bin, 'wl'), '#!/bin/sh\n')
  chmodSync(join(bin, 'wl'), 0o755)
  const env = {
    HOME: home,
    WHOLELOOP_HOME: join(home, 'store'),
    PATH: `${bin}${delimiter}/usr/bin:/bin`,
  }
  return { home, repo, io: (extra: NodeJS.ProcessEnv = {}) => memoryIo(repo, { ...env, ...extra }) }
}
const names = Object.keys(SKILLS).sort()

describe.each([
  [
    'user',
    (home: string) => join(home, '.claude', 'skills'),
    (home: string) => join(home, '.claude', 'settings.json'),
  ],
  [
    'project',
    (_: string, repo: string) => join(repo, '.claude', 'skills'),
    (_: string, repo: string) => join(repo, '.claude', 'settings.local.json'),
  ],
] as const)('wl install claude --scope %s', (scope, skillsDir, settings) => {
  it('prints the exact instructions for a settings layer', async () => {
    const { home, repo, io } = setup()
    const out = io()
    expect(await run(['install', 'claude', '--scope', scope], out)).toBe(0)
    expect(out.stdout.join('\n')).toBe(
      [
        `Installed ${englishList(names)} for Claude Code (${scope} scope).`,
        `To let them run wl without asking each time, add this rule to ${settings(home, repo)}:`,
        '  { "permissions": { "allow": ["Bash(wl:*)"] } }',
        'Restart Claude Code, then try: /wl-plan <idea>',
        ...(scope === 'project'
          ? [
              'Commit .claude/skills so your team gets the skills, and keep .claude/settings.local.json out of git.',
            ]
          : []),
      ].join('\n'),
    )
  })

  it('removes exactly what it wrote, keeping an edited file and foreign files', async () => {
    const { home, repo, io } = setup()
    await run(['install', 'claude', '--scope', scope], io())
    const dir = skillsDir(home, repo)
    writeFileSync(join(dir, 'wl-plan', 'SKILL.md'), 'my own changes')
    mkdirSync(join(dir, 'other'))
    writeFileSync(join(dir, 'other', 'SKILL.md'), 'not ours')
    const out = io()
    expect(await run(['uninstall', 'claude', '--scope', scope], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('Kept')
    expect(readFileSync(join(dir, 'wl-plan', 'SKILL.md'), 'utf8')).toBe('my own changes')
    expect(existsSync(join(dir, 'wl-build'))).toBe(false)
    expect(readFileSync(join(dir, 'other', 'SKILL.md'), 'utf8')).toBe('not ours')
    expect(readRecord(dir)).toBeNull()
  })
})

describe('installation ownership', () => {
  it.each(['install', 'uninstall'])(
    'does not remove a retired file through a link on %s',
    (action) => {
      const home = tempDir('wl-home-')
      const dir = join(home, 'skills')
      const outside = join(home, 'outside')
      installFiles(dir, 'claude', '0.1.0', { 'linked/person.md': 'same text' })
      renameSync(join(dir, 'linked'), outside)
      writeFileSync(join(outside, 'other.md'), 'another file')
      symlinkSync(outside, join(dir, 'linked'))

      if (action === 'install') installFiles(dir, 'claude', '0.2.0', {})
      else uninstallFiles(dir)
      expect(existsSync(join(outside, 'person.md'))).toBe(true)
    },
  )

  it.each(['linked/person.md', 'person.md', '.wholeloop-install.json'])(
    'refuses the whole install before writing through a link in %s',
    (path) => {
      const home = tempDir('wl-home-')
      const dir = join(home, 'skills')
      const outside = join(home, 'outside')
      const target = join(outside, 'person.md')
      mkdirSync(outside)
      mkdirSync(dir)
      if (path === 'linked/person.md') symlinkSync(outside, join(dir, 'linked'))
      else symlinkSync(target, join(dir, path))

      const skill = path === '.wholeloop-install.json' ? 'person.md' : path
      const files = { 'safe.md': 'safe', [skill]: 'new' }
      expect(installFiles(dir, 'claude', '0.1.0', files).status).toBe('refused')
      expect(existsSync(target)).toBe(false)
      expect(existsSync(join(dir, 'safe.md'))).toBe(false)
    },
  )

  it('leaves a matching file alone when replaced by a link, even on upgrade', () => {
    const home = tempDir('wl-home-')
    const dir = join(home, 'skills')
    const outside = join(home, 'person.md')
    installFiles(dir, 'claude', '0.1.0', { 'person.md': 'old' })
    writeFileSync(outside, 'old')
    rmSync(join(dir, 'person.md'))
    symlinkSync(outside, join(dir, 'person.md'))
    expect(installFiles(dir, 'claude', '0.2.0', { 'person.md': 'new' }).status).toBe('refused')
    expect(readFileSync(outside, 'utf8')).toBe('old')
    expect(uninstallFiles(dir)?.removed).toEqual([])
    expect(readdirSync(dir)).toEqual(['person.md'])
  })

  it('allows the skills folder itself to point to a personal checkout', () => {
    const home = tempDir('wl-home-')
    const dir = join(home, 'skills')
    const checkout = join(home, 'dotfiles')
    mkdirSync(checkout)
    symlinkSync(checkout, dir)
    const path = 'a/SKILL.md'
    installFiles(dir, 'claude', '0.1.0', { [path]: 'old' })
    expect(installFiles(dir, 'claude', '0.2.0', { [path]: 'new' }).written).toEqual([path])
    expect(readFileSync(join(checkout, path), 'utf8')).toBe('new')
    expect(uninstallFiles(dir)?.removed).toEqual([path])
    expect(readdirSync(dir)).toEqual([])
  })

  it('refuses without writing when a file it did not write is in the way', async () => {
    const { home, io } = setup()
    const dir = join(home, '.claude', 'skills')
    mkdirSync(join(dir, 'wl-plan'), { recursive: true })
    writeFileSync(join(dir, 'wl-plan', 'SKILL.md'), 'someone else')
    const out = io()
    expect(await run(['install', 'claude'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('were not written by wholeloop')
    expect(readdirSync(dir)).toEqual(['wl-plan'])
  })

  it('upgrades unchanged files and keeps an edited one', () => {
    const dir = tempDir()
    installFiles(dir, 'claude', '0.1.0', { 'a/SKILL.md': 'a1', 'b/SKILL.md': 'b1' })
    writeFileSync(join(dir, 'a', 'SKILL.md'), 'edited')
    const result = installFiles(dir, 'claude', '0.2.0', { 'a/SKILL.md': 'a2', 'b/SKILL.md': 'b2' })
    expect(result).toMatchObject({
      status: 'updated',
      written: ['b/SKILL.md'],
      kept: ['a/SKILL.md'],
    })
    expect(readFileSync(join(dir, 'a', 'SKILL.md'), 'utf8')).toBe('edited')
    expect(readFileSync(join(dir, 'b', 'SKILL.md'), 'utf8')).toBe('b2')
    expect(readRecord(dir)?.version).toBe('0.2.0')
  })

  describe('a file that a new version no longer brings', () => {
    const earlier = { 'a/SKILL.md': 'a1', 'a/references/guide.md': 'guide' }
    const later = { 'a/SKILL.md': 'a2' }
    const guide = (dir: string) => join(dir, 'a', 'references', 'guide.md')
    const recorded = (dir: string) => readRecord(dir)?.files.map(({ path }) => path)

    // The same version too, because a linked clone changes its skills without a new one.
    it.each(['0.1.0', '0.2.0'])('is removed with its empty folder by %s', (version) => {
      const dir = tempDir()
      installFiles(dir, 'claude', '0.1.0', earlier)
      const removed = { status: 'updated', removed: ['a/references/guide.md'], kept: [] }
      expect(installFiles(dir, 'claude', version, later)).toMatchObject(removed)
      expect(readdirSync(join(dir, 'a'))).toEqual(['SKILL.md'])
      expect(recorded(dir)).toEqual(['a/SKILL.md'])
      expect(installFiles(dir, 'claude', version, later).status).toBe('already installed')
    })

    it('stays when the person edited it, and a version that brings it again installs', () => {
      const dir = tempDir()
      installFiles(dir, 'claude', '0.1.0', earlier)
      writeFileSync(guide(dir), 'edited')
      const kept = { removed: [], kept: ['a/references/guide.md'] }
      expect(installFiles(dir, 'claude', '0.2.0', later)).toMatchObject(kept)
      expect(installFiles(dir, 'claude', '0.2.0', later).status).toBe('already installed')
      expect(installFiles(dir, 'claude', '0.3.0', earlier)).toMatchObject({
        ...kept,
        status: 'updated',
        foreign: [],
      })
      expect(readFileSync(guide(dir), 'utf8')).toBe('edited')
    })

    it('only leaves the record when the person already removed it', () => {
      const dir = tempDir()
      installFiles(dir, 'claude', '0.1.0', { ...later, 'b/SKILL.md': 'b1' })
      rmSync(join(dir, 'b'), { recursive: true })
      expect(installFiles(dir, 'claude', '0.1.0', later)).toMatchObject({ removed: [], kept: [] })
      expect(recorded(dir)).toEqual(['a/SKILL.md'])
    })

    it('stays when the installation is refused', () => {
      const dir = tempDir()
      installFiles(dir, 'claude', '0.1.0', earlier)
      writeFileSync(join(dir, 'mine.md'), 'not ours')
      const result = installFiles(dir, 'claude', '0.2.0', { ...later, 'mine.md': 'theirs' })
      expect(result).toMatchObject({ status: 'refused', removed: [] })
      expect(readFileSync(guide(dir), 'utf8')).toBe('guide')
    })
  })

  it('never removes a file outside its folder, whatever the record says', () => {
    const root = tempDir()
    const dir = join(root, 'skills')
    const outside = [join(root, 'near.md'), join(root, 'far.md')]
    for (const file of outside) writeFileSync(file, 'text')
    installFiles(dir, 'claude', '0.1.0', { 'a/SKILL.md': 'a1' })
    const add = () => {
      const file = join(dir, '.wholeloop-install.json')
      const record = JSON.parse(readFileSync(file, 'utf8'))
      const hash = createHash('sha256').update('text').digest('hex')
      for (const path of ['a/../../near.md', outside[1]]) record.files.push({ path, sha256: hash })
      writeFileSync(file, JSON.stringify(record))
    }
    add()
    expect(installFiles(dir, 'claude', '0.2.0', { 'a/SKILL.md': 'a2' }).removed).toEqual([])
    add()
    expect(uninstallFiles(dir)).toEqual({ removed: ['a/SKILL.md'], kept: [] })
    expect(outside.map((file) => existsSync(file))).toEqual([true, true])
  })

  it('warns when wl is not on PATH and refuses an unknown client', async () => {
    const { io } = setup()
    const out = io({ PATH: '/nonexistent' })
    await run(['install', 'claude'], out)
    expect(out.stdout.join('')).toContain('wl is not on your PATH')
    expect(await run(['install', 'vim'], io())).toBe(2)
  })
})

describe('wl doctor', () => {
  it('passes when wl, the skills, the rule and the store are in place', async () => {
    const { home, io } = setup()
    await run(['install', 'claude'], io())
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      '{"permissions":{"allow":["Bash(wl:*)"]}}',
    )
    const out = io()
    expect(await run(['doctor', '--all'], out)).toBe(0)
    expect(out.stdout.join('\n')).toMatch(
      /✓ wl .*\n[\s\S]*✓ claude user +skills [\d.]+ in [\s\S]*✓ claude user rule[\s\S]*✓ store[\s\S]*Everything is in place\.(?:\n(?:wl config apply | {2})[^\n]+)*$/,
    )
  })

  it.each([
    ['wl missing from PATH', async () => {}, { PATH: '/nonexistent' }, '✗ wl'],
    ['no skills installed', async () => {}, {}, '✗ skills'],
    [
      'the rule missing',
      async (io: () => ReturnType<typeof memoryIo>) => {
        await run(['install', 'claude'], io())
      },
      {},
      '✗ claude user rule',
    ],
  ])('reports %s', async (_name, prepare, env, mark) => {
    const { io } = setup()
    await prepare(io)
    const out = io(env)
    expect(await run(['doctor'], out)).toBe(1)
    expect(out.stdout.join('\n')).toContain(mark)
  })

  it('reports skills whose content changed without a version change, until reinstalled', async () => {
    const { home, io } = setup()
    await run(['install', 'claude'], io())
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      '{"permissions":{"allow":["Bash(wl:*)"]}}',
    )
    const recordFile = join(home, '.claude', 'skills', '.wholeloop-install.json')
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    const skill = join(home, '.claude', 'skills', 'wl-build', 'SKILL.md')
    // What an earlier build of the same version installed: other content, recorded as wl's own.
    writeFileSync(skill, 'an earlier text\n')
    record.files = record.files.map((file: { path: string; sha256: string }) =>
      file.path === join('wl-build', 'SKILL.md')
        ? { ...file, sha256: createHash('sha256').update('an earlier text\n').digest('hex') }
        : file,
    )
    writeFileSync(recordFile, JSON.stringify(record))
    const out = io()
    expect(await run(['doctor'], out)).toBe(1)
    expect(out.stdout.join('\n')).toContain(
      `different from the skills in wl ${VERSION}; run wl install claude`,
    )
    expect(await run(['install', 'claude'], io())).toBe(0)
    expect(await run(['doctor'], io())).toBe(0)
  })

  it('reports a file that wl no longer brings, until reinstalled', async () => {
    const { home, io } = setup()
    await run(['install', 'claude'], io())
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      '{"permissions":{"allow":["Bash(wl:*)"]}}',
    )
    const dir = join(home, '.claude', 'skills')
    const old = join(dir, 'wl-old', 'guide.md')
    mkdirSync(join(dir, 'wl-old'))
    writeFileSync(old, 'old\n')
    const recordFile = join(dir, '.wholeloop-install.json')
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    const hash = createHash('sha256').update('old\n').digest('hex')
    record.files.push({ path: join('wl-old', 'guide.md'), sha256: hash })
    writeFileSync(recordFile, JSON.stringify(record))
    const before = io()
    expect(await run(['doctor'], before)).toBe(1)
    expect(before.stdout.join('\n')).toContain('run wl install claude')
    const out = io()
    expect(await run(['install', 'claude'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(`Removed ${old}, which this version no longer brings.`)
    expect(existsSync(join(dir, 'wl-old'))).toBe(false)
    expect(await run(['doctor'], io())).toBe(0)
  })

  it('reports an edited skill as edited, not as out of date', async () => {
    const { home, io } = setup()
    await run(['install', 'claude'], io())
    writeFileSync(
      join(home, '.claude', 'settings.json'),
      '{"permissions":{"allow":["Bash(wl:*)"]}}',
    )
    writeFileSync(join(home, '.claude', 'skills', 'wl-plan', 'SKILL.md'), 'my own version\n')
    const out = io()
    expect(await run(['doctor'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain('edited wl-plan/SKILL.md')
    expect(out.stdout.join('\n')).not.toContain('different from the skills')
  })

  it('reports skills older than the binary and an unwritable store', async () => {
    const { home, io } = setup()
    await run(['install', 'claude'], io())
    const recordFile = join(home, '.claude', 'skills', '.wholeloop-install.json')
    writeFileSync(
      recordFile,
      readFileSync(recordFile, 'utf8').replace(`"version": "${VERSION}"`, '"version": "0.0.1"'),
    )
    const blocked = join(tempDir(), 'file')
    writeFileSync(blocked, '')
    const out = io({ WHOLELOOP_HOME: join(blocked, 'store') })
    expect(await run(['doctor', '--json'], out)).toBe(1)
    const findings = JSON.parse(out.stdout.join('')).findings as {
      name: string
      ok: boolean
      detail: string
    }[]
    expect(findings.find((f) => f.name === 'claude user')).toMatchObject({ ok: false })
    expect(findings.find((f) => f.name === 'claude user')?.detail).toContain('older than wl')
    expect(findings.find((f) => f.name === 'store')?.ok).toBe(false)
  })
})

describe('client knowledge stays in adapters', () => {
  it('no core or skill file names a client', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (/claude/i.test(readFileSync(path, 'utf8'))) offenders.push(path)
      }
    }
    walk('src')
    walk('skills')
    expect(offenders).toEqual([])
  })
})
