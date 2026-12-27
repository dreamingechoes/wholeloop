import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli/commands.js'
import { commandsIn, look } from '../../src/cli/look.js'
import { helpText } from '../../src/cli/run.js'
import { commandHelp, formsHelp } from '../../src/shared/help.js'
import { type Style, styled } from '../../src/shared/style.js'
import { lookProblems, withoutColour } from '../helpers/terminal.js'

const s = (style: Style, text: string) => styled(style, text)
const lines = (...parts: string[]) => parts.join('\n')

describe('the look of a terminal', () => {
  it.each<[string, string, string]>([
    ['a passed check', '✓ lint  3.1s', `${s('right', '✓')} lint  ${s('secondary', '3.1s')}`],
    ['a failed check', '✗ test  exited 1', `${s('wrong', '✗')} test  exited 1`],
    ['a result', 'FAIL: 1 of 2 checks', `${s('wrong', 'FAIL')}: 1 of 2 checks`],
    [
      'what needs the person',
      lines('Waiting for your answer or decision', '  login  planning  spec (2d ago)'),
      lines(
        s('needs', 'Waiting for your answer or decision'),
        `  ${s('strong', 'login')}  planning  spec ${s('secondary', '(2d ago)')}`,
      ),
    ],
    [
      'a heading with nothing under it',
      lines('In the way', '  Nothing.'),
      lines(s('strong', 'In the way'), '  Nothing.'),
    ],
    [
      'the next step',
      'Next: wl setup --try',
      `${s('needs', 'Next:')} ${s('strong', 'wl setup --try')}`,
    ],
    ['a sentence', 'Nothing is in progress here.', 'Nothing is in progress here.'],
  ])('marks %s', (_name, text, shown) => {
    expect(look(text, 80)).toBe(shown)
  })

  it.each(readdirSync('skills'))('marks the name of the skill %s', (name) =>
    expect(look(`Installed ${name}.`, 80)).toBe(`Installed ${s('strong', name)}.`),
  )

  it('keeps the columns of a line that does not fit', () => {
    expect(
      withoutColour(look('  login   building  attempt 1 of 3, checks passing in the worktree', 40)),
    ).toBe(
      lines(
        '  login   building  attempt 1 of 3,',
        '                    checks passing in',
        '                    the worktree',
      ),
    )
  })

  it('keeps a long path in the row of its name', () => {
    const line = '  ✓ store  /home/person/.local/share/wholeloop/projects'
    expect(withoutColour(look(line, 40))).toBe(line)
  })

  it('leaves a path and a command whole, however long they are', () => {
    const path = '~/Library/Application Support/wholeloop/runs/one'
    const command = 'wl config set build-model "a model with a long name"'
    expect(withoutColour(look(`It is in ${path} now, so run ${command}.`, 40))).toBe(
      lines('It is in', path, 'now, so run', `${command}.`),
    )
  })
})

describe('the commands of a line', () => {
  it.each<[string, string[]]>([
    ['Remove the skills that wl install wrote', ['wl install']],
    ['Next: wl build start login', ['wl build start login']],
    [
      'run wl check --for login-page, then wl pr login-page.',
      ['wl check --for login-page', 'wl pr login-page'],
    ],
    ['ready to build: /wl-build login-page (2d ago)', ['/wl-build login-page']],
    ['Setup: npm ci, detected from package-lock.json.', ['npm ci']],
    ['  tasks.queue: command · gh issue list --json id,title', ['gh issue list --json id,title']],
    ['wl cost: Report what each step cost', []],
    ['the wl skills and git itself', []],
  ])('finds what to copy in %s', (line, found) => {
    expect(commandsIn(line).map(([start, end]) => line.slice(start, end))).toEqual(found)
  })
})

// test/helpers/file-state.ts asks the same of every text that any other test prints.
it.each([60, 80, 120])('keeps the words of all the help in %i columns', (columns) => {
  const texts = [
    helpText(),
    ...Object.entries(COMMANDS).flatMap(([name, command]) => [
      commandHelp(name, command),
      ...formsHelp(command).map((form) => commandHelp(name, command, form.name.split(' '))),
    ]),
  ]
  expect(texts.flatMap((text) => lookProblems(text, columns))).toEqual([])
})
