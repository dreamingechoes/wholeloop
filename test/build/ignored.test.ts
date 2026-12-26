// A change that needs a file that Git ignores works here and nowhere else (#703).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SLUG } from '../helpers/flow.js'
import { building, counted, type Project } from './exact-fixture.js'

/** A project of shell scripts, and another one with modules. Each needs its new file in its own way. */
const shell: Project = {
  checks: [{ name: 'say', command: counted('sh say.sh > /dev/null') }],
  files: { 'say.sh': 'echo one\n', '.gitignore': 'lib/\nout/\ndeps/\n' },
}
const modules: Project = {
  checks: [{ name: 'load', command: counted('node index.js') }],
  files: { 'index.js': 'module.exports = 1\n', '.gitignore': 'lib/\n' },
}
const changed = async (project: Project, more: Partial<Project> = {}) => {
  const f = await building({
    ...project,
    ...more,
    files: { ...project.files, ...more.files },
  })
  f.ran()
  f.write('words.txt', 'one two\n')
  return f
}

describe.concurrent('a new ignored file that the change needs', () => {
  it.each([
    ['a script', shell, 'say.sh', '. ./lib/more.sh\n', 'lib/more.sh', 'echo two\n', 'off'],
    ['a script', shell, 'say.sh', '. ./lib/more.sh\n', 'lib/more.sh', 'echo two\n', 'on'],
    ['a module', modules, 'index.js', "require('./lib/c')\n", 'lib/c.js', '\n', 'on'],
  ])(
    'fails the attempt and is named: %s',
    async (_, project, file, uses, path, text, worktrees) => {
      const f = await changed(project, { config: { worktrees } })
      f.write(file, uses)
      f.write(path, text)
      const { code, out } = await f.check()
      expect(code, out).toBe(1)
      expect(out).toContain(`Git ignores ${path}, so the commit would not have it`)
      expect(out).toContain('it needs a file that Git ignores.')
      expect(f.state()).toMatchObject({
        ...{ attempts: 1, history: [{ failing: ['files that Git ignores'] }] },
        lastCheck: { passed: false, ignored: { files: [path], count: 1, needed: true } },
      })
      const refused = await f.commit()
      expect(refused.code).toBe(3)
      expect(refused.out).toContain(path)
      expect(await f.ready('status')).toContain('a file that Git ignores failing')
      // Once Git sees it, it is one more file of the change, and nothing runs twice.
      f.ran()
      f.write('.gitignore', 'out/\n')
      expect((await f.check()).code).toBe(0)
      expect(f.ran()).toBe(1)
      expect((await f.commit()).code).toBe(0)
      expect(f.committed(path)).toBe(text.trim())
    },
  )
})

describe.concurrent('an ignored file that the change does not need', () => {
  it('costs one clean copy, and nothing in the attempts where the checks wrote it themselves', async () => {
    const f = await changed(shell, {
      // It writes only what is missing, as a tool that keeps what it compiled does.
      checks: [
        { name: 'say', command: counted('mkdir -p out; test -e out/kept || echo > out/kept') },
      ],
    })
    f.write('out/kept', '\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    expect(out).not.toContain('Git ignores')
    expect(f.ran()).toBe(2)
    f.write('words.txt', 'one two three\n')
    expect((await f.check()).code).toBe(0)
    expect(f.ran()).toBe(1)
  })

  it('runs nothing twice for what the setup and the checks write', async () => {
    const f = await changed(shell, {
      config: { worktrees: 'on', setup: 'mkdir -p deps && echo tool > deps/tool' },
      checks: [
        { name: 'say', command: counted('test -e deps/tool && mkdir -p out && date > out/report') },
      ],
    })
    expect((await f.check()).code).toBe(0)
    f.write('words.txt', 'one two three\n')
    expect((await f.check()).code).toBe(0)
    expect(f.ran()).toBe(2)
  })

  it('is not blamed for a tool that the project cannot install from its commit', async () => {
    // It was there before the build, as what a person installs by hand.
    const f = await changed(shell, {
      checks: [{ name: 'say', command: counted('test -e deps/tool') }],
      files: { 'deps/tool': 'tool\n' },
    })
    expect(f.committed('.gitignore')).toContain('deps/')
    f.write('out/note', 'x\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    expect(out).not.toContain('Git ignores')
    // The build, the clean copy, and the copy with what the machine already had.
    expect(f.ran()).toBe(3)
  })

  it('is told, and does not stop the change, when a clean copy cannot say', async () => {
    const f = await changed(shell, {
      config: { worktrees: 'on', setup: 'test ! -e "$CASE/broken"' },
    })
    writeFileSync(join(f.folder, 'broken'), '')
    f.write('out/note', 'x\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    expect(out).toContain('Git ignores out/note, new since the build started.')
    expect(out).toContain('setup did not pass')
    expect(f.recorded()).toMatchObject([
      { passed: true, ignored: { files: ['out/note'], needed: false } },
    ])
    expect(await f.ready('build', 'finish', SLUG)).toContain('Git ignores out/note')
  })
})
