// Which guide a model reads, and what a file has to be, as tables (#583).
import { describe, expect, it } from 'vitest'
import { chooseGuide, type FromRule } from '../../src/guides/choose.js'
import { type Guides, guideFor, parsePage } from '../../src/guides/files.js'
import { parseRules, rulesOf } from '../../src/guides/rules.js'

const CLIENTS = ['claude', 'codex', 'opencode']
const from = (value: string, name: string): FromRule[] =>
  rulesOf(value).map((rule) => ({ ...rule, from: name }))

describe('the guide of a model', () => {
  const small = { client: 'opencode', model: 'local/small' }
  it.each<[string, string, string, { client?: string; model?: string | null }, object]>([
    ['nothing is set', '', '', small, { name: 'standard', from: null }],
    ['the text before a star', '', 'local/*=short', small, { name: 'short', from: 'you' }],
    ['a star on both sides', '*small*=short', '', small, { name: 'short', from: 'repo' }],
    ['the whole name', 'local/small=short', '', small, { name: 'short', from: 'repo' }],
    [
      'only a part of the name',
      'local=short,small=short',
      '',
      small,
      { name: 'standard', from: null },
    ],
    [
      'a dot that stands for itself',
      'local.small=short',
      '',
      small,
      { name: 'standard', from: null },
    ],
    ['the first that matches', '*=team,local/*=short', '', small, { name: 'team', from: 'repo' }],
    [
      'the repository before the person',
      '*=team',
      '*=short',
      small,
      { name: 'team', from: 'repo' },
    ],
    ['what the repository leaves', 'big/*=team', '*=short', small, { name: 'short', from: 'you' }],
    ['its client', 'opencode:local/*=short', '', small, { name: 'short', from: 'repo' }],
    ['another client', 'codex:local/*=short', '', small, { name: 'standard', from: null }],
    ['every model of a client', 'opencode:*=short', '', small, { name: 'short', from: 'repo' }],
    [
      'a model with a colon',
      'local/tiny:7b=short',
      '',
      { client: 'opencode', model: 'local/tiny:7b' },
      { name: 'short', from: 'repo' },
    ],
    [
      'a model with an equals sign',
      'local/a=b=short',
      '',
      { client: 'opencode', model: 'local/a=b' },
      { name: 'short', from: 'repo' },
    ],
    [
      'an unknown model, and a guide for all of them',
      'local/*=short,*=team',
      '',
      { client: 'opencode' },
      { name: 'team', from: 'repo', unknown: true },
    ],
    [
      'an unknown model, and no guide for all of them',
      'local/*=short',
      '',
      { client: 'opencode', model: null },
      { name: 'standard', from: null, unknown: true },
    ],
    [
      'an unknown model of another client',
      'codex:x=short',
      '',
      { client: 'opencode' },
      { name: 'standard', from: null },
    ],
    ['no client at all', '*=team', '', {}, { name: 'team', from: 'repo' }],
  ])('%s', (_, repository, person, reader, expected) => {
    const rules = [...from(repository, 'repo'), ...from(person, 'you')]
    expect(chooseGuide(rules, reader, undefined, CLIENTS)).toEqual(expected)
    expect(chooseGuide(rules, reader, 'named', CLIENTS)).toEqual({ name: 'named', from: '--guide' })
  })

  it.each([
    ['short', 'guides needs a model and its guide, such as "local/*=short-own".'],
    ['=short', 'guides needs a model and its guide, such as "local/*=short-own".'],
    ['a b=short', 'guides needs a model and its guide, such as "local/*=short-own".'],
    ['*=', 'guides needs the name of a guide after *=.'],
    ['*=../up', 'guides needs the name of a guide after *=.'],
    ['*=one,*=two', 'guides has * twice.'],
  ])('refuses %s as a setting', (value, problem) => {
    expect(parseRules(value)).toEqual({ problem })
  })
})

const page = (fields: string, text = 'Amounts are integers.') => `---\n${fields}\n---\n\n${text}\n`

describe('a file of a guide', () => {
  it.each([
    [null, /cannot be read/],
    ['', /./],
    ['Amounts are integers.\n', /./],
    [page('extends: standard'), /it has no about/],
    [page('about: Payments\nextends:'), /its extends names no guide/],
    [page('about: Payments\nmodel: small'), /model/],
    [page('about: Payments', ''), /it has no text after its fields/],
    [page('about: Payments', 'x'.repeat(20_001)), /longer than 20000 characters/],
  ])('case %#', (text, problem) => {
    expect(parsePage(text)).toEqual({ problem: expect.stringMatching(problem) })
  })

  const guides = (files: Record<string, string>): Guides => ({
    user: new Map(),
    repository: new Map(
      Object.entries(files).map(([name, text]) => {
        const read = parsePage(text)
        const file = `.wholeloop/guides/${name}/build.md`
        return [
          name,
          {
            name,
            source: 'repository' as const,
            folder: `.wholeloop/guides/${name}`,
            pages: 'problem' in read ? {} : { build: { ...read, file } },
            broken: 'problem' in read ? [{ file, step: 'build' as const, ...read }] : [],
          },
        ]
      }),
    ),
  })
  it.each<[string, Record<string, string>, string]>([
    ['no such guide', {}, 'There is no guide named one'],
    ['an unknown name in extends', { one: page('about: A\nextends: two') }, 'two'],
    ['itself', { one: page('about: A\nextends: one') }, 'one'],
    [
      'a circle',
      { one: page('about: A\nextends: two'), two: page('about: B\nextends: one') },
      'two',
    ],
    ['a broken file', { one: page('extends: standard') }, '.wholeloop/guides/one/build.md'],
  ])('refuses %s', (_, files, said) => {
    const found = guideFor(guides(files), 'one', 'build')
    expect(found).toEqual({ problem: expect.stringContaining(said) })
  })

  it('puts a page after the guide that it adds to, through another one too', () => {
    const files = {
      one: page('about: A\nextends: two', 'First.'),
      two: page('about: B\nextends: standard', 'Second.'),
    }
    const standard = guideFor(guides({}), 'standard', 'build')
    const found = guideFor(guides(files), 'one', 'build')
    if ('problem' in found || 'problem' in standard) throw new Error('Both are usable.')
    expect(found.text.startsWith(standard.text)).toBe(true)
    expect(found.text.slice(standard.text.length).trim()).toMatch(/Second\.\s+First\.$/)
    // A step without a file reads the standard one.
    expect(guideFor(guides(files), 'one', 'plan')).toMatchObject({ name: 'standard' })
  })
})
