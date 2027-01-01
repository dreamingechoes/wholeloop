// A person reads the notes of a version before they update, so they cannot be missing, late or without a way on.
import { expect, it } from 'vitest'
import { changelogProblems, changelogProblemsIn } from '../../scripts/changelog.mjs'

it('has the notes of this version, with the same number in every file', () => {
  expect(changelogProblemsIn(process.cwd())).toEqual([])
})

const NEWEST = '## 0.2.0 (2027-03-01)'
const BROKEN = `${NEWEST}

### What breaks

- **\`wl old\` is now \`wl new\`.** **What to do:** change your scripts.

### New

- **Something.** It is there.`
const FIRST = '## 0.1.0 (2027-02-01)\n\n### New\n\n- **Everything.**'

const problems = (changelog: string, version = '0.2.0', locked = version) =>
  changelogProblems({
    changelog: `# Changelog\n\n${changelog}\n`,
    manifest: { version },
    lock: { version: locked, packages: { '': { version: locked } } },
  })

it('accepts a version that breaks something and says what to do', () => {
  expect(problems(`${BROKEN}\n\n${FIRST}`)).toEqual([])
  expect(problems(BROKEN.replace('2027-03-01', 'not published yet'))).toEqual([])
})

it.each([
  [
    'a version without its part',
    problems(FIRST),
    'package.json is 0.2.0, and the newest part of CHANGELOG.md is 0.1.0.',
  ],
  [
    'another number in the lock',
    problems(BROKEN, '0.2.0', '0.1.0'),
    'package.json is 0.2.0, and package-lock.json is 0.1.0. Run npm install.',
  ],
  [
    'something that breaks without what to do',
    problems(BROKEN.replace('**What to do:** c', 'C')),
    'CHANGELOG.md, 0.2.0: say “**What to do:**” in: **`wl old` is now `wl new`.** Change your scripts.',
  ],
  [
    'parts in another order',
    problems(BROKEN.replace('### What breaks', '### Corrected')),
    'CHANGELOG.md, 0.2.0: its parts are What breaks, New, Corrected, Experimental, in this order.',
  ],
  [
    'a part without a list',
    problems(`${NEWEST}\n\n### New\n\nMany things.`),
    'CHANGELOG.md, 0.2.0: “New” has no list.',
  ],
  [
    'a version that says nothing',
    problems(NEWEST),
    'CHANGELOG.md, 0.2.0: it says nothing. Write what changes for a person.',
  ],
  [
    'an old version that was never dated',
    problems(`${BROKEN}\n\n${FIRST.replace('2027-02-01', 'not published yet')}`),
    'CHANGELOG.md, 0.1.0: “not published yet” is not a date.',
  ],
  [
    'versions in another order',
    problems(`${BROKEN}\n\n${FIRST.replace('0.1.0', '0.10.0')}`),
    'CHANGELOG.md: 0.10.0 is not before the version above it.',
  ],
])('finds %s', (_, found, problem) => {
  expect(found).toEqual([problem])
})
