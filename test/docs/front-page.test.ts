// The README is also the page of the package on npm, which shows less than GitHub and has no folder of the
// repository beside it. These tests read the page that the package has, and not only the one that we write.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import {
  filesOfPage,
  limitProblems,
  packedReadme,
  pageProblems,
  RAW,
  SITE,
} from '../../scripts/front-page.mjs'
import { pack } from '../../scripts/pack.mjs'
import { anchorOf } from '../../scripts/pages.mjs'
import { eventually } from '../helpers/crash.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'

const git = (root: string, ...args: string[]) => run(root, 'git', args)
const README = readFileSync('README.md', 'utf8')
/** The page without its blocks of code, where a line can look like a title. */
const TEXT = README.replace(/^```[\s\S]*?^```$/gm, '')
/** What the next commit has. Its new files are not in any commit while somebody still writes them. */
const FILES = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8' },
)
  .split('\0')
  .filter((file) => file && existsSync(file))
const TAG = `v${JSON.parse(readFileSync('package.json', 'utf8')).version}`

describe('the README', () => {
  it('is inside its limits', () => expect(limitProblems(README)).toEqual([]))

  it('has its parts in their order', () =>
    expect([...TEXT.matchAll(/^## (.+)$/gm)].map(([, title]) => title)).toEqual([
      'Table of contents',
      'Why wholeloop',
      'How it works',
      'The loop',
      'One change, step by step',
      'Three ways to use it',
      'Get started',
      'Principles',
      'What it works with',
      'Documentation',
    ]))

  it('has every part in its table of contents, and each step of its example', () => {
    const listed = [...README.matchAll(/^ *- \[(.+)\]\(#(.+)\)$/gm)]
    const titles = [...TEXT.matchAll(/^##+ (.+)$/gm)]
      .map(([, title = '']) => title)
      .filter((title) => title !== 'Table of contents')
    const inside = titles.filter(
      (title) => !/^[1-5]\. (Install|Get your|Try it|Make a|See where)/.test(title),
    )
    expect(listed.map(([, title]) => title)).toEqual(inside)
    for (const [, title = '', anchor] of listed) expect(anchor).toBe(anchorOf(title))
  })

  it('says that it is before 1.0, and where to see what is missing', () => {
    const notice = README.slice(0, README.indexOf('## Table of contents'))
    expect(notice).toContain('**This is not 1.0 yet.**')
    expect(notice).toContain(`(${SITE}/issues/778)`)
  })

  // Whoever reads only one part of a page still has to know it.
  it.each([
    'README.md',
    'docs/README.md',
    'docs/getting-started.md',
    'docs/stories/first-change.md',
  ])('says beside each name of OpenCode that it is experimental, in %s', (page) => {
    const text = readFileSync(page, 'utf8').replace(/^```[\s\S]*?^```$/gm, '')
    const silent = text
      .split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) )/)
      .filter((part) => part.includes('OpenCode') && !/experimental/i.test(part))
    expect(silent).toEqual([])
  })

  it('says what each image shows, and each image has one version with its own background', () => {
    const images = [...README.matchAll(/!\[([^\]]*)\]\((docs\/images\/[^)]+)\)/g)]
    expect(images.map(([, , file]) => file)).toEqual([
      'docs/images/loop.svg',
      'docs/images/ways.svg',
      'docs/images/view.svg',
    ])
    for (const [, says = '', file = ''] of images) {
      expect(says.length, file).toBeGreaterThan(60)
      const image = readFileSync(file, 'utf8')
      expect(image, file).not.toContain('prefers-color-scheme')
      expect(image, file).toMatch(/<title>[^<]+<\/title>\s*<desc>[^<]+<\/desc>/)
      // The recording of the page of wl view is made of pictures, which have their own background.
      if (!image.includes('<image')) expect(image, file).toMatch(/<rect [^>]*fill="#/)
      expect(statSync(file).size, file).toBeLessThan(1_000_000)
    }
  })

  it('is complete in the file that npm gets, and each address is of a file that the commit has', () => {
    const { file } = pack(process.cwd(), tempDir(), { files: FILES })
    const page = execFileSync('tar', ['-xzOf', file, 'package/README.md'], { encoding: 'utf8' })
    expect(pageProblems(page)).toEqual([])
    // What is for whoever works on wl stays in the repository (#719).
    const packed = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' })
    expect(packed).toContain('package/skills/wl-plan/SKILL.md')
    expect(packed).not.toMatch(/maintain-|\.agents|\.claude/)
    const named = filesOfPage(page, TAG)
    expect(named).toContain('docs/images/loop.svg')
    expect(named).toContain('docs/getting-started.md')
    expect(named.filter((name) => !existsSync(name))).toEqual([])
  })
})

describe('an address', () => {
  const FEW = ['docs/a.md', 'docs/images/a.svg', 'LICENSE']
  it.each([
    ['[a](docs/a.md)', `[a](${SITE}/blob/v1.2.0/docs/a.md)`],
    ['[`a`](docs/a.md#part)', `[\`a\`](${SITE}/blob/v1.2.0/docs/a.md#part)`],
    ['![a](docs/images/a.svg)', `![a](${RAW}/v1.2.0/docs/images/a.svg)`],
    [
      '<img src="./docs/images/a.svg" alt="">',
      `<img src="${RAW}/v1.2.0/docs/images/a.svg" alt="">`,
    ],
    [
      '[![b](docs/images/a.svg)](LICENSE)',
      `[![b](${RAW}/v1.2.0/docs/images/a.svg)](${SITE}/blob/v1.2.0/LICENSE)`,
    ],
    ['[all](docs)', `[all](${SITE}/tree/v1.2.0/docs)`],
    ['[a]: docs/a.md', `[a]: ${SITE}/blob/v1.2.0/docs/a.md`],
    ['[x](https://example.com/a) and [y](#here)', '[x](https://example.com/a) and [y](#here)'],
    ['```sh\nsee [a](docs/a.md)\n```', '```sh\nsee [a](docs/a.md)\n```'],
  ])('is complete in %s', (text, wanted) =>
    expect(packedReadme(text, 'v1.2.0', FEW)).toEqual({ page: wanted, problems: [] }),
  )

  it('of something that the commit does not have is a problem', () =>
    expect(packedReadme('[b](docs/b.md)', 'v1.2.0', FEW).problems[0]).toBe(
      'The README names docs/b.md, which the commit does not have.',
    ))
})

describe('a page that npm would not show well', () => {
  it.each([
    ['a diagram', '```mermaid\nflowchart LR\n```', 'Mermaid diagram'],
    [
      'a picture',
      '<picture><source srcset="https://example.com/a.png"></picture>',
      'has a picture',
    ],
    ['a relative address', '![a](docs/images/loop.svg)', 'relative address docs/images/loop.svg'],
  ])('is found by %s', (_, added, problem) => {
    const { page } = packedReadme(README, TAG, FILES)
    expect(pageProblems(page)).toEqual([])
    expect(pageProblems(`${page}\n${added}\n`)).toEqual([expect.stringContaining(problem)])
  })

  it.each([
    ['its length', `${'a\n\n'.repeat(180)}`, 'has 359 lines'],
    ['a long paragraph', `Some ${'words '.repeat(80)}`, 'over 80 words'],
  ])('is found by %s', (_, text, problem) =>
    expect(limitProblems(text)).toEqual([expect.stringContaining(problem)]),
  )
})

describe('packing', () => {
  const MANIFEST = {
    ...{ name: 'wholeloop', version: '1.2.0', files: ['dist'] },
    scripts: { prepare: 'node scripts/not-in-the-package.mjs' },
  }
  const project = (readme = '[a](docs/a.md)\n') =>
    tempRepo({
      'package.json': JSON.stringify(MANIFEST),
      'README.md': readme,
      LICENSE: 'MIT\n',
      'dist/wl.mjs': 'export {}\n',
      'docs/a.md': '# A\n',
    })
  let packed: { files: string[]; readme: string; manifest: unknown }
  let root: string
  beforeAll(() => {
    root = project()
    const { file, tag, tagged } = pack(root, tempDir())
    expect({ tag, tagged }).toEqual({ tag: 'v1.2.0', tagged: false })
    const tar = (...args: string[]) => execFileSync('tar', args, { encoding: 'utf8' })
    packed = {
      files: tar('-tzf', file).trim().split('\n').sort(),
      readme: tar('-xzOf', file, 'package/README.md'),
      manifest: JSON.parse(tar('-xzOf', file, 'package/package.json')),
    }
  })

  it('takes the files of the package, with the complete addresses', () => {
    expect(packed.files).toEqual(
      ['LICENSE', 'README.md', 'dist/wl.mjs', 'package.json'].map((name) => `package/${name}`),
    )
    expect(packed.manifest).toEqual({ name: 'wholeloop', version: '1.2.0', files: ['dist'] })
    expect(packed.readme).toBe(`[a](${SITE}/blob/v1.2.0/docs/a.md)\n`)
  })

  it.each([
    ['```mermaid\nflowchart LR\n```\n', 'Mermaid diagram'],
    ['<picture><img src="docs/a.md"></picture>\n', 'has a picture'],
    ['![a](docs/images/a.svg)\n', 'names docs/images/a.svg, which the commit does not have'],
  ])('makes nothing when the page has %s', (added, problem) => {
    const to = tempDir()
    expect(() => pack(project(`# A\n\n${added}`), to)).toThrow(problem)
    expect(readdirSync(to)).toEqual([])
  })

  it('leaves the repository as it was', () => {
    expect(git(root, 'status', '--porcelain')).toBe('')
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('[a](docs/a.md)\n')
  })

  it('leaves it as it was also when it is killed in the middle', async () => {
    const other = project()
    const bin = tempDir()
    const started = join(bin, 'started')
    writeExecutable(join(bin, 'npm'), `#!/bin/sh\necho yes > "${started}"\nexec sleep 600\n`)
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `import { pack } from ${JSON.stringify(resolve('scripts/pack.mjs'))}; pack(${JSON.stringify(other)}, ${JSON.stringify(bin)})`,
      ],
      {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
        stdio: 'ignore',
        detached: true,
      },
    )
    const closed = once(child, 'close')
    await eventually(() => existsSync(started))
    // The whole group, because the stand-in for npm would go on without its parent.
    process.kill(-(child.pid ?? 0), 'SIGKILL')
    await closed
    expect(git(other, 'status', '--porcelain')).toBe('')
    expect(readFileSync(join(other, 'README.md'), 'utf8')).toBe('[a](docs/a.md)\n')
  })

  it('looks at what the tag has, when the version has one', () => {
    const tagged = project()
    git(tagged, 'tag', 'v1.2.0')
    writeFileSync(join(tagged, 'docs/new.md'), '# New\n')
    writeFileSync(join(tagged, 'README.md'), '[new](docs/new.md)\n')
    git(tagged, 'add', '--all')
    git(tagged, 'commit', '--quiet', '--message', 'docs: add a page')
    expect(() => pack(tagged, tempDir())).toThrow(
      'The README names docs/new.md, which the commit does not have.',
    )
  })
})
