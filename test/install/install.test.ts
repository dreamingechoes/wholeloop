import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { englishList } from '../../src/install/command.js'
import { installFiles, readRecord } from '../../src/install/files.js'
import { SKILLS } from '../../src/install/skills.js'
import { VERSION } from '../../src/version.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const setup = () => {
  const home = tempDir('wl-home-')
  const repo = tempRepo()
  const bin = tempDir('wl-bin-')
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
  it('installs every skill, prints the rule for that scope, and is idempotent', async () => {
    const { home, repo, io } = setup()
    const out = io()
    expect(await run(['install', 'claude', '--scope', scope], out)).toBe(0)
    const dir = skillsDir(home, repo)
    for (const name of names)
      expect(readFileSync(join(dir, name, 'SKILL.md'), 'utf8')).toBe(SKILLS[name]?.['SKILL.md'])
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
    expect(existsSync(settings(home, repo))).toBe(false)
    const again = io()
    expect(await run(['install', 'claude', '--scope', scope], again)).toBe(0)
    expect(again.stdout[0]).toContain('Already installed')
  })

  it('installs every file of each skill, its references included, and records them', async () => {
    const { home, repo, io } = setup()
    expect(await run(['install', 'claude', '--scope', scope], io())).toBe(0)
    const dir = skillsDir(home, repo)
    const record = JSON.parse(readFileSync(join(dir, '.wholeloop-install.json'), 'utf8')) as {
      files: { path: string }[]
    }
    const paths = record.files.map((file) => file.path)
    for (const name of names)
      for (const [path, text] of Object.entries(SKILLS[name] ?? {})) {
        expect(readFileSync(join(dir, name, path), 'utf8')).toBe(text)
        expect(paths).toContain(join(name, path))
      }
    expect(paths).toContain(join('wl-plan', 'references', 'spec-guide.md'))
  })

  it('does not ask for the permission rule when the settings already have it', async () => {
    const { home, repo, io } = setup()
    mkdirSync(dirname(settings(home, repo)), { recursive: true })
    writeFileSync(settings(home, repo), JSON.stringify({ permissions: { allow: ['Bash(wl:*)'] } }))
    const out = io()
    expect(await run(['install', 'claude', '--scope', scope], out)).toBe(0)
    const text = out.stdout.join('\n')
    expect(text).toContain(`The rule that lets them run wl is already in ${settings(home, repo)}.`)
    expect(text).not.toContain('add this rule')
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
    expect(await run(['doctor'], out)).toBe(0)
    expect(out.stdout.join('\n')).toMatch(
      /✓ wl .*\n[\s\S]*✓ claude user +skills [\d.]+ in [\s\S]*✓ claude user rule[\s\S]*✓ store[\s\S]*Everything is in place\.$/,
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
