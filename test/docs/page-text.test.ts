// A page says how wl works today: its parts, its examples, its messages and its diagrams. A temporary folder
// of documentation has one of each mistake.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  codeOf,
  commentProblems,
  diagramProblems,
  exampleProblems,
  messageProblems,
  partProblems,
} from '../../scripts/page-text.mjs'
import { documentPages } from '../../scripts/pages.mjs'
import { COMMANDS } from '../../src/cli/commands.js'
import { tempDir } from '../helpers/temp.js'
import { BY_HAND } from './examples-project.js'
import { EXAMPLES, keptOf, linesOf } from './invented.js'

const GUIDE = 'docs/contributing/documentation.md'
const DIAGRAM = 'flowchart LR\n  a(One) --> b{{Two}}\n'
const step = {
  start: '> **In short.** You bring a thing, and get another.',
  parts: [
    'Why this step exists',
    'Do it',
    'What it leaves',
    'Situations that you will meet',
    'From a terminal',
    'Make it yours',
    'Questions',
  ],
  clients: '| Claude Code | Codex | OpenCode |\n',
  diagram: DIAGRAM,
  example: '$ wl sample\nDone: 3 things\n',
  message: 'It did not work.',
  guideStart: '> **In short.** You will have more.',
  guideParts: ['When you want it', 'Do it', 'Situations that you will meet', 'Questions'],
}

/** One step and one guide, with the mistake of a case. */
function pages(change: Partial<typeof step> = {}) {
  const root = tempDir()
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const { start, parts, clients, diagram, example, message, guideStart, guideParts } = {
    ...step,
    ...change,
  }
  const inside: Record<string, string> = {
    // What a command prints can have a heading, and the part goes on after it.
    'Do it': `\`\`\`text\n## A title\n\`\`\`\n\n${clients}\n\`\`\`mermaid\n${diagram}\`\`\`\n`,
    'From a terminal': `\`\`\`text\n${example}\`\`\`\n`,
    Questions: `| When it says | Do this |\n| --- | --- |\n| \`${message}\` | Try again |\n`,
  }
  const text = parts.map((part) => `## ${part}\n\n${inside[part] ?? 'A line.\n'}`).join('\n')
  write('docs/steps/sample.md', `# Do it\n\n${start}\n\n${text}`)
  const answers = '| When it says | Do this |\n| --- | --- |\n| `It did not work.` | Try again |\n'
  const guide = guideParts.map(
    (part) => `## ${part}\n\n${part === 'Questions' ? answers : 'A line.\n'}`,
  )
  write('docs/guides/sample.md', `# Do more\n\n${guideStart}\n\n${guide.join('\n')}`)
  mkdirSync(join(root, 'docs/extending'))
  write(GUIDE, '```mermaid\nclassDef think fill:#fff\n```\n')
  write(
    'src/sample.ts',
    `const a = 'It did not work.'\nconst b = "The file of " + name + " isn\\'t here."\n`,
  )
  return root
}

describe('the pages of this repository', () => {
  const root = process.cwd()
  it('have the parts of their kind', () => expect(partProblems(root)).toEqual([]))
  const kept = (folder: 'reference' | 'stories') => Object.assign({}, ...keptOf(folder))
  it('show what the commands print', () =>
    expect(exampleProblems(root, kept('reference'), BY_HAND, kept('stories'))).toEqual([]))
  it.each(['reference', 'stories'] as const)('keep each line of the %s, and no other', (folder) => {
    const kept = keptOf(folder).flatMap((lines) => Object.keys(lines))
    expect(kept.sort()).toEqual(linesOf(folder).sort())
  })
  it('have an example for every command', () => {
    expect(new Set(EXAMPLES).size).toBe(EXAMPLES.length)
    const without = Object.entries(COMMANDS).filter(([, { forms }]) =>
      forms.every(({ example }) => !example),
    )
    expect(without.map(([name]) => name)).toEqual([])
  })
  it('name only messages that wl has', () =>
    expect(messageProblems(root, codeOf(root))).toEqual([]))
  it('have no comment after a command that somebody copies', () =>
    expect(commentProblems(root, ['README.md', ...documentPages(root)])).toEqual([]))
  it('have diagrams that can be read', () =>
    expect(diagramProblems(root, documentPages(root))).toEqual([]))
})

describe('a page with a mistake', () => {
  it('has none to start with', () => {
    const root = pages()
    expect(partProblems(root)).toEqual([])
    expect(exampleProblems(root, { 'wl sample': 'Done: 3 things' })).toEqual([])
    expect(messageProblems(root, codeOf(root))).toEqual([])
    expect(diagramProblems(root, ['docs/steps/sample.md'])).toEqual([])
  })

  const path = 'docs/steps/sample.md'
  it.each([
    [{ parts: step.parts.slice(1) }, `${path} has no part “Why this step exists”.`],
    [
      { parts: [...step.parts].reverse() },
      `${path} has its parts in another order: ${step.parts.join(', ')}.`,
    ],
    [
      { start: 'This page explains it.' },
      `${path} does not begin with what the reader gets, as in “> **In short.** …”.`,
    ],
    [{ clients: '' }, `${path} does not say how to call it in each client.`],
    [{ guideParts: step.guideParts.slice(0, 3) }, 'docs/guides/sample.md has no part “Questions”.'],
    [
      { guideStart: 'You will have more.' },
      'docs/guides/sample.md does not begin with what the reader gets, as in “> **In short.** …”.',
    ],
  ])('is found by its parts: %j', (change, problem) => {
    expect(partProblems(pages(change))).toEqual([problem])
  })

  it.each([
    ['$ wl sample\nDone: 4 things\n', `${path}: wl sample does not print “Done: 4 things”.`],
    ['$ wl other\nDone\n', `${path}: nobody ran wl other.`],
    // The order of what was printed is part of it.
    ['$ wl sample\n3 things\n…\nDone\n', `${path}: wl sample does not print “Done”.`],
  ])('is found by its example: %j', (example, problem) => {
    expect(exampleProblems(pages({ example }), { 'wl sample': 'Done: 3 things' })).toEqual([
      problem,
    ])
  })

  it('can leave out a part of what was printed, and an example that somebody runs by hand', () => {
    const recorded = { 'wl sample': 'One\nTwo\n  Three' }
    expect(exampleProblems(pages({ example: '$ wl sample\nOne\n…\nThree\n' }), recorded)).toEqual(
      [],
    )
    expect(exampleProblems(pages(), {}, { 'wl sample': 'It needs a network.' })).toEqual([])
  })

  it('is found by a message that nothing prints', () => {
    const problems = (message: string) => {
      const root = pages({ message })
      return messageProblems(root, codeOf(root))
    }
    expect(problems("The file of … isn't here.")).toEqual([])
    expect(problems('It failed.')).toEqual([`${path}: wl has no message “It failed.”.`])
    expect(problems('…')).toEqual([`${path}: wl has no message “…”.`])
  })

  it('is found by a comment after a command', () => {
    const root = tempDir()
    const text = '#!/bin/sh\n# What it does.\nnpm link   # puts it on the PATH\necho "a#b" c#d\n'
    writeFileSync(join(root, 'page.md'), `\`\`\`sh\n${text}\`\`\`\n`)
    expect(commentProblems(root, ['page.md'])).toEqual([
      'page.md has a comment after a command: npm link   # puts it on the PATH',
    ])
  })

  it.each([
    [
      `flowchart LR\n${Array.from({ length: 13 }, (_, at) => `  n${at}[Box]\n`).join('')}`,
      `${path} has a diagram with 13 boxes, and the limit is 12.`,
    ],
    [
      'flowchart LR\n  a{Which one?}\n',
      `${path} has a diagram where a has a shape with no meaning.`,
    ],
    [
      'flowchart LR\n  a(One):::think\n  classDef think fill:#000\n',
      `${path} has a diagram with another colour: classDef think fill:#000`,
    ],
    [
      'flowchart LR\n  a(One):::think\n',
      `${path} has a diagram that does not say the colour of think.`,
    ],
  ])('is found by its diagram: %j', (diagram, problem) => {
    expect(diagramProblems(pages({ diagram }), [path])).toEqual([problem])
  })
})
