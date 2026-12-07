import { describe, expect, it } from 'vitest'
import { commitMessage } from '../../src/build/message.js'
import { unwrap, wrap } from '../../src/shared/text.js'

describe('wrap', () => {
  it.each([
    ['an empty input', '', ''],
    ['a short line', 'Titles never repeat spaces.', 'Titles never repeat spaces.'],
    [
      'a long paragraph, at word boundaries',
      'Add a dependency-free Node command-line tool that records income and expenses in a local JSON file.',
      'Add a dependency-free Node command-line tool that records income and\nexpenses in a local JSON file.',
    ],
    [
      'several paragraphs, joining their lines first',
      'First paragraph\nstill the first.\n\nSecond paragraph.',
      'First paragraph still the first.\n\nSecond paragraph.',
    ],
    [
      'a word longer than the line, kept whole',
      `See https://example.com/${'x'.repeat(80)} for details.`,
      `See\nhttps://example.com/${'x'.repeat(80)}\nfor details.`,
    ],
    [
      'a list, with a hanging indent',
      '- one short item\n- a much longer item that has to wrap because it does not fit in seventy-two columns',
      '- one short item\n- a much longer item that has to wrap because it does not fit in\n  seventy-two columns',
    ],
  ])('%s', (_name, input, output) => {
    expect(wrap(input)).toBe(output)
    for (const line of wrap(input).split('\n'))
      if (!line.includes('https://')) expect(line.length).toBeLessThanOrEqual(72)
  })
})

describe('commitMessage', () => {
  const base = {
    subject: 'feat(finance): add a minimal income and expense tracker cli',
    why: 'Add a dependency-free Node command-line tool that records income and expenses in a local JSON file, lists them, and prints the running balance.',
    checks: ['check'],
    attempt: 2,
    limit: 3,
    basePassed: true,
    issue: null,
  }

  it('wraps the why and the checks at 72 columns', () => {
    expect(commitMessage(base)).toBe(
      [
        'feat(finance): add a minimal income and expense tracker cli',
        '',
        'Add a dependency-free Node command-line tool that records income and',
        'expenses in a local JSON file, lists them, and prints the running',
        'balance.',
        '',
        'Checks: check passed on attempt 2 of 3. The base passed the same checks',
        'before the change.',
        '',
      ].join('\n'),
    )
  })

  it('ends with the issue, says nothing about an unchecked base, and drops backticks', () => {
    expect(
      commitMessage({
        ...base,
        why: 'Store amounts as integer `cents`.',
        checks: ['typecheck', 'test'],
        attempt: 1,
        basePassed: null,
        issue: 42,
      }),
    ).toBe(
      [
        'feat(finance): add a minimal income and expense tracker cli',
        '',
        "Store amounts as integer 'cents'.",
        '',
        'Checks: typecheck, test passed on attempt 1 of 3.',
        '',
        'Refs #42',
        '',
      ].join('\n'),
    )
  })
})

describe('unwrap (#127)', () => {
  it.each([
    [
      'a paragraph wrapped at 72 columns',
      'Prices were compared as decimals,\nso two builds failed.\n\nVerified with npm test.',
      'Prices were compared as decimals, so two builds failed.\n\nVerified with npm test.',
    ],
    [
      'a list, kept',
      'Rejected:\n- a new setting\n- a flag',
      'Rejected:\n- a new setting\n- a flag',
    ],
    ['one line, unchanged', 'Totals are in cents.', 'Totals are in cents.'],
  ])('%s', (_name, text, prose) => {
    expect(unwrap(text)).toBe(prose)
  })
})
