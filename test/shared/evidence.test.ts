// A failed command's evidence names what failed, not whatever line came last (#108).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { checkSuccess } from '../../src/learn/success.js'
import { specPath } from '../../src/plan/workspace.js'
import { evidenceLine } from '../../src/shared/evidence.js'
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

describe('evidenceLine', () => {
  it.each<[string, string, string | null]>([
    [
      'a Node.js error ending with its banner',
      NODE_ERROR,
      "SyntaxError: Named export 'parse' not found.",
    ],
    [
      'a failed expectation before a summary',
      'expected 12 rows, found 0\nChecked 3 files.',
      'expected 12 rows, found 0',
    ],
    ['a plain failing script', 'Checked 3 files.\n2 rows differ.', '2 rows differ.'],
    ['only a banner', 'Node.js v24.22.0\n', null],
    ['empty output', '', null],
  ])('%s', (_name, output, line) => {
    expect(evidenceLine(output)).toBe(line)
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
      `exited 1: SyntaxError: Named export 'parse' not found.`,
    )
  })

  it('show the error line in a success check', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'live.js'), FAILING)
    const [result] = await checkSuccess(
      '# x\n\n## Success\n- [ ] It works live — checked by command "node live.js"\n',
      { cwd: dir, env: process.env, timeoutMs: 10_000 },
    )
    expect(result?.evidence).toBe(
      `command "node live.js" exited 1: SyntaxError: Named export 'parse' not found.`,
    )
  })
})
