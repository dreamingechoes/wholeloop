// A page has a place, a way to its neighbours and a size that somebody can read. A temporary folder of
// documentation has one of each mistake.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  INDEX,
  LIST,
  missingPages,
  pageDocument,
  pageProblems,
  pagesOf,
} from '../../scripts/pages.mjs'
import { tempDir } from '../helpers/temp.js'

const TITLES = { 'start.md': 'Start', 'steps/plan.md': 'Plan', 'steps/build.md': 'Build' }

/** Documentation with three pages, each one with the text that a case needs. */
function pages(texts: Record<string, string> = {}, generated: string[] = []) {
  const root = tempDir()
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const list = Object.entries(TITLES).map(([path, title]) => `- [${title}](${path}): a line.`)
  const top = (path: string, text: string) => write(path, pageDocument(root, path, text))
  write(LIST, `# Pages\n\n${list.join('\n')}\n`)
  top(LIST, readFileSync(join(root, LIST), 'utf8'))
  top(INDEX, '# Start here\n')
  for (const [path, title] of Object.entries(TITLES))
    write(
      `docs/${path}`,
      pageDocument(root, `docs/${path}`, texts[path] ?? `# ${title}\n\nA line.\n`),
    )
  const text = (path: string) => readFileSync(join(root, 'docs', path), 'utf8')
  return { root, write, text, problems: () => pageProblems(root, generated) }
}
const words = (count: number) => Array.from({ length: count }, () => 'word').join(' ')
const lines = (count: number) => Array.from({ length: count }, (_, at) => (at % 2 ? '' : 'A line.'))

describe('the order of the pages', () => {
  it('is the one of the index, and each page links its neighbours', () => {
    const { root, text, problems } = pages()
    expect(pagesOf(root).map(({ path }) => path)).toEqual([
      'docs/start.md',
      'docs/steps/plan.md',
      'docs/steps/build.md',
    ])
    expect(text('start.md')).toMatch(
      /\n\[All the pages\]\(pages\.md\) · \[Plan →\]\(steps\/plan\.md\)\n$/,
    )
    expect(text('steps/plan.md')).toContain(
      '[← Start](../start.md) · [All the pages](../pages.md) · [Build →](build.md)',
    )
    expect(text('steps/build.md')).toMatch(
      /\[← Plan\]\(plan\.md\) · \[All the pages\]\(\.\.\/pages\.md\)\n$/,
    )
    expect(problems()).toEqual([])
  })

  it('fails for a page that the index does not have', () => {
    const { write, problems } = pages()
    write('docs/guides/lost.md', '# Lost\n')
    expect(problems()).toEqual([
      'docs/guides/lost.md is not in docs/pages.md. Add it to its part, with one line.',
    ])
  })

  it('fails for the links of an earlier order, and writing them again changes nothing else', () => {
    const { root, write, text, problems } = pages()
    const before = text('start.md')
    write(
      LIST,
      readFileSync(join(root, LIST), 'utf8').replace('- [Plan](steps/plan.md): a line.\n', ''),
    )
    expect(problems()).toEqual([
      'The links or the contents of docs/start.md are old; run npm run docs.',
      'The links or the contents of docs/steps/build.md are old; run npm run docs.',
      'docs/steps/plan.md is not in docs/pages.md. Add it to its part, with one line.',
      'The links or the contents of docs/steps/plan.md are old; run npm run docs.',
    ])
    const again = pageDocument(root, 'docs/start.md', before)
    expect(again).toBe(before.replace('[Plan →](steps/plan.md)', '[Build →](steps/build.md)'))
    expect(pageDocument(root, 'docs/start.md', again)).toBe(again)
  })
})

describe('the place of a page', () => {
  const start = '<!-- trail: npm run docs writes it -->\n'
  const root = '[wholeloop](../../README.md) › [Documentation](../README.md)'
  it('is at its top, from the front page of the repository', () => {
    const { text } = pages()
    expect(text('README.md')).toBe(
      `${start}[wholeloop](../README.md) › **Documentation**\n\n# Start here\n`,
    )
    expect(text('pages.md')).toMatch(/^<!-- .+ -->\n.+ › \*\*All the pages\*\*\n\n# Pages\n/)
    expect(text('start.md')).toContain(' › [Documentation](README.md) › **Start**\n\n# Start\n')
    expect(text('steps/plan.md').startsWith(`${start}${root} › [The steps](`)).toBe(true)
  })

  it.each([
    ['docs/guides/a.md', '[Guides](../pages.md#guides) › **A**'],
    ['docs/reference/a.md', '[Reference](../pages.md#reference) › **A**'],
    ['docs/extending/a.md', '[Extending](../pages.md#extending) › **A**'],
    ['docs/reference/settings/a.md', '› [Settings](../settings.md) › **A**'],
    ['docs/reference/commands/a.md', '› [Commands](../commands.md) › **A**'],
    // The page that a part leads to does not lead to itself.
    ['docs/reference/settings.md', '[Reference](../pages.md#reference) › **A**'],
  ])('has the part of %s', (path, end) => {
    const { root: folder, write } = pages()
    write(LIST, `# Pages\n\n- [A](${path.replace('docs/', '')}): a line.\n`)
    const line = pageDocument(folder, path, '# A\n').split('\n')[1]
    expect(line?.endsWith(end), line).toBe(true)
  })

  it.each([
    ['its place', /^<!-- trail[\s\S]*?\n\n/],
    ['its table of contents', /<!-- contents[\s\S]*?<!-- end of the contents -->\n\n/],
    ['its neighbours', /\n<!-- navigation[\s\S]*$/],
  ])('and a page without %s fails', (_, part) => {
    const { root: folder, text, problems } = pages({ 'steps/plan.md': '# Plan\n\n## A\n\n## B\n' })
    expect(problems()).toEqual([])
    const whole = text('steps/plan.md')
    expect(whole).toMatch(part)
    writeFileSync(join(folder, 'docs/steps/plan.md'), whole.replace(part, ''))
    expect(problems()).toEqual([
      'The links or the contents of docs/steps/plan.md are old; run npm run docs.',
    ])
  })
})

describe('the size of a page', () => {
  const page = (count: number) =>
    ['# Plan', '', ...lines(count - 2)].slice(0, count - 1).concat('End.')
  it.each([
    [300, []],
    [
      301,
      [
        'docs/steps/plan.md has 301 lines, and the limit is 300. Move one of its tasks to a page of its own.',
      ],
    ],
  ])('with %i lines', (count, expected) => {
    const texts = { 'steps/plan.md': `${page(count).join('\n')}\n` }
    expect(pages(texts).problems()).toEqual(expected)
    expect(pages(texts, ['docs/steps/plan.md']).problems()).toEqual([])
  })

  it.each([
    ['a paragraph of 80 words', words(80), null],
    ['a paragraph of 81 words', words(81), 81],
    ['a paragraph in several lines', `${words(50)}\n${words(31)}`, 81],
    ['two paragraphs', `${words(50)}\n\n${words(31)}`, null],
    ['two paragraphs of a quote', `> ${words(50)}\n>\n> ${words(31)}`, null],
    ['two items of a list', `- ${words(60)}\n- ${words(60)}`, null],
    ['an item of a list', `- ${words(80)}\n  more`, 82],
    ['a table', `| A |\n| --- |\n| ${words(90)} |`, null],
    ['a block of code', `\`\`\`text\n${words(90)}\n\`\`\``, null],
    ['a block of code in a list', `1. A line.\n\n   \`\`\`text\n   ${words(90)}\n   \`\`\``, null],
  ])('with %s', (_name, text, count) => {
    const { problems } = pages({ 'steps/plan.md': `# Plan\n\n${text}\n` })
    expect(problems()).toEqual(
      count
        ? [
            `docs/steps/plan.md:6 has a paragraph of ${count} words, and the limit is 80. Split it, or write a list or a table.`,
          ]
        : [],
    )
  })
})

describe('the contents of a page', () => {
  const long = `# Plan\n\nWhat you get.\n\n## First: \`wl plan\`\n\n${lines(120).join('\n')}\n\`\`\`md\n## Not a heading\n\`\`\`\n\n## Second\n\n## Third\n`
  it('come after its first lines', () => {
    const { text, problems } = pages({ 'steps/plan.md': long })
    expect(text('steps/plan.md')).toContain(
      'What you get.\n\n<!-- contents: npm run docs writes them -->\n## Table of contents\n\n- [First: `wl plan`](#first-wl-plan)\n- [Second](#second)\n- [Third](#third)\n<!-- end of the contents -->\n\n## First',
    )
    expect(problems()).toEqual([])
  })

  it('go away when it has one part, and fail while they are old', () => {
    const { root, text, problems } = pages({ 'steps/plan.md': long })
    const short = text('steps/plan.md').replace(/\n## Second\n\n## Third\n/, '')
    expect(pageDocument(root, 'docs/steps/plan.md', short)).not.toContain('contents')
    writeFileSync(
      join(root, 'docs/steps/plan.md'),
      text('steps/plan.md').replace('\n## Second\n', '\n## Other\n'),
    )
    expect(problems()).toEqual([
      'The links or the contents of docs/steps/plan.md are old; run npm run docs.',
    ])
  })
})

it('finds a page that a message or a skill names and that does not exist', () => {
  const { root, write } = pages()
  write('src/a.ts', "'as docs/start.md shows, and docs/old.md'\n")
  write('skills/wl-plan/SKILL.md', 'Read docs/steps/plan.md and ~/docs/mine.md.\n')
  expect(missingPages(root, ['src', 'skills'])).toEqual([
    'src/a.ts names docs/old.md, which does not exist.',
  ])
  appendFileSync(join(root, 'skills/wl-plan/SKILL.md'), 'See docs/steps/gone.md.\n')
  expect(missingPages(root, ['skills'])).toEqual([
    'skills/wl-plan/SKILL.md names docs/steps/gone.md, which does not exist.',
  ])
})
