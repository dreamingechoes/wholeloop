// Failure evidence keeps the end of the command's output within both display limits (#302).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { checkSuccess } from '../../src/learn/success.js'
import { withFailureOutput } from '../../src/shared/evidence.js'
import { specPath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const NODE_ERROR = [
  'file:///work/check.mjs:3',
  "import { parse } from 'csv'",
  '         ^^^^^',
  "SyntaxError: Named export 'parse' not found.",
  '    at ModuleJob._instantiate (node:internal/modules/esm/module_job:180:21)',
  '',
  'Node.js v24.22.0',
].join('\n')

describe('withFailureOutput', () => {
  const lines = Array.from({ length: 12 }, (_, index) => `Line ${index + 1}`)
  it.each([
    ['surrounding error context', NODE_ERROR, NODE_ERROR],
    ['the last ten lines', lines.join('\n'), lines.slice(-10).join('\n')],
    ['the last 1,000 characters', `${'x'.repeat(1_000)}failure`, `${'x'.repeat(993)}failure`],
    ['empty output', '', ''],
  ])('keeps %s', (_name, output, tail) => {
    expect(withFailureOutput('exited 1', `${output}\n`)).toBe(
      tail ? `exited 1:\n${tail}` : 'exited 1',
    )
  })
})

/** A script that fails the way an uncaught Node.js error does. */
const FAILING = `process.stderr.write(${JSON.stringify(`${NODE_ERROR}\n`)}); process.exit(1)\n`

describe('commands that fail', () => {
  it('show the error line in wl check --for', async () => {
    const slug = 'export-rows'
    const repo = tempRepo({
      'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node -e ""' } }),
    })
    const store = tempDir()
    const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
    await run(['plan', 'start', slug, 'Export rows'], io())
    writeFileSync(
      specPath(repo, slug),
      `---\nslug: ${slug}\ntype: feat\nstatus: draft\n---\n# Export rows\n\n## Goal\nRows export.\n\n## Acceptance criteria\n- [ ] Every row is exported — checked by command "node .wholeloop/work/${slug}/check.js"\n\n## Checks\nnpm test\n`,
    )
    writeFileSync(join(repo, `.wholeloop/work/${slug}/check.js`), FAILING)
    expect(await run(['plan', 'approve', slug], io())).toBe(0)
    expect(await run(['build', 'start', slug], io())).toBe(0)
    const out = io()
    expect(await run(['check', '--for', slug], out)).toBe(1)
    expect(out.stdout.join('\n')).toContain(
      `exited 1:\n${NODE_ERROR.replaceAll('\n', '\n    ').replace(/^/, '    ')}`,
    )
  })

  it('show the error line in a success check', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'live.js'), FAILING)
    const [result] = await checkSuccess(
      '# x\n\n## Success\n- [ ] It works live — checked by command "node live.js"\n',
      { cwd: dir, env: process.env, timeoutMs: 120_000 },
    )
    expect(result?.evidence).toBe(`command "node live.js" exited 1:\n${NODE_ERROR}`)
  })
})
