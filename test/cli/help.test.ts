// The help is what a person and a model read before they call wl, so it has to say what the code does:
// every option that a form accepts, and no other.
import { beforeAll, describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli/commands.js'
import { run } from '../../src/cli/run.js'
import { outputSchemas } from '../../src/contracts/output.js'
import type { Command, Form } from '../../src/shared/command.js'
import { commandHelp, formsHelp } from '../../src/shared/help.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

/**
 * What nobody can use from the help. Only a reader that wl started writes a case, and publishing reads
 * --by to say that no policy can do it.
 */
const NOT_EXPLAINED: Record<string, readonly string[]> = {
  plan: ['by'],
  frame: ['point', 'evidence', 'settles'],
  learn: ['point', 'evidence', 'settles'],
}

/** A trial takes its own option away, and gives the rest to the code that reads a grant. */
const OF_GRANT = '<options of grant>'
const OF_TRIAL = ['read']

let cwd: string
let env: NodeJS.ProcessEnv
beforeAll(() => {
  cwd = tempRepo()
  env = { HOME: tempDir(), WHOLELOOP_HOME: tempDir(), PATH: process.env.PATH }
})

/** The options that a form reads. Nothing runs, because an unknown one is refused before. */
async function acceptedBy(command: Command, words: readonly string[]): Promise<readonly string[]> {
  try {
    await command.run([...words, '--no-such-option'], memoryIo(cwd, env), run)
  } catch (error) {
    return (error as { accepted?: string[] }).accepted ?? []
  }
  return []
}

const wordsOf = (name: string) => name.split(' ').filter((word) => /^[a-z]/.test(word))

/** The differences between what each form accepts and what the help explains. */
async function differences(name: string, command: Command): Promise<string[]> {
  const forms = formsHelp(command)
  const groups = new Map<string, typeof forms>()
  for (const form of forms) {
    const words = wordsOf(form.name).join(' ')
    groups.set(words, [...(groups.get(words) ?? []), form])
  }
  const found: string[] = []
  for (const [words, same] of groups) {
    const call = `wl ${name} ${words}`.trim()
    const own = same.flatMap((form) => form.explained)
    const trial = own.some(({ key }) => key === OF_GRANT)
    const accepted = [
      ...(await acceptedBy(command, words ? words.split(' ') : [])),
      ...(trial ? OF_TRIAL : []),
    ]
    const grant = forms.find((form) => form.name === 'grant')?.explained ?? []
    const explained = trial ? [...own, ...grant] : own
    found.push(
      ...explained
        .filter(({ text }) => !text)
        .map(({ option }) => `${call}: say what ${option} is`),
      ...accepted
        .filter((key) => !explained.some((one) => one.key === key))
        .filter((key) => !NOT_EXPLAINED[name]?.includes(key))
        .map((key) => `${call} takes --${key}, and its help does not say so`),
      ...explained
        .filter(({ key }) => /^[a-z-]+$/.test(key) && !accepted.includes(key))
        .map(({ key }) => `${call} does not take --${key}, and its help says so`),
    )
  }
  const placed = forms.flatMap(({ explained }) => explained.map(({ key }) => key))
  const texts = [command.options, ...command.forms.map(({ options }) => options)]
  for (const key of new Set(texts.flatMap((options) => Object.keys(options ?? {}))))
    if (!placed.includes(key)) found.push(`wl ${name}: no form has ${key}, which is explained`)
  return found
}

describe('the help of every command', () => {
  it.each(Object.entries(COMMANDS))(
    'wl %s explains every option that it takes',
    async (name, one) => {
      expect(await differences(name, one)).toEqual([])
    },
  )

  it('finds an option without an explanation, and an explanation without its option', async () => {
    const check = COMMANDS.check as Command
    const [form] = check.forms as [Form]
    const { bail: _bail, ...rest } = check.options ?? {}
    expect(await differences('check', { ...check, options: rest })).toEqual([
      'wl check: say what --bail is',
    ])
    const less = { ...form, usage: form.usage.replace(' [--bail]', '') }
    expect(await differences('check', { ...check, forms: [less], options: rest })).toEqual([
      'wl check takes --bail, and its help does not say so',
    ])
    const more = { ...form, usage: `${form.usage} [--fast]`, options: { fast: 'Run less.' } }
    expect(await differences('check', { ...check, forms: [more] })).toEqual([
      'wl check does not take --fast, and its help says so',
    ])
  })

  it.each(Object.entries(COMMANDS))(
    'wl %s fits in 80 columns, in each of its forms',
    (name, one) => {
      const texts = formsHelp(one).map((form) => commandHelp(name, one, form.name.split(' ')))
      const long = [commandHelp(name, one), ...texts]
        .flatMap((text) => text.split('\n'))
        // An address that is folded does not open.
        .filter((line) => line.length > 80 && !line.startsWith('More: https://'))
      expect(long).toEqual([])
    },
  )

  it.each(Object.entries(COMMANDS))(
    'wl %s names each form and what it prints as JSON',
    (_, one) => {
      const forms = formsHelp(one)
      expect(new Set(forms.map(({ name }) => name)).size).toBe(forms.length)
      for (const { usage, example = '', schemas = [] } of forms) {
        // It is there to be copied, so it stays in one line.
        expect(`  ${example}`.length, example).toBeLessThanOrEqual(80)
        expect(usage.includes('--json'), usage).toBe(schemas.length > 0)
        for (const schema of schemas)
          expect(Object.keys(outputSchemas)).toContain(`wholeloop/${schema}`)
      }
    },
  )
})

describe('the help of one form', () => {
  const help = async (...args: string[]) => {
    const io = memoryIo(cwd, env)
    expect(await run([...args, '--help'], io)).toBe(0)
    return io.stdout.join('\n')
  }

  it('shows only that form', async () => {
    expect(
      await help('policy', 'extend'),
    ).toBe(`Give the active policy more time. Its limits stay as they are.

  wl policy extend [--expires <days>] [--json]

  --expires <days>  How many days from now, 30 at most. Without it, 7.
  --json            Print one object for a script.

Example:
  wl policy extend --expires 14

More: https://github.com/dreamingechoes/wholeloop/blob/main/docs/reference/commands/policy.md`)
    const grant = await help('policy', 'grant', '--without-walls')
    expect(grant).toContain('--max-diff <n>')
    expect(grant).not.toContain('wl policy override')
  })

  it('lists the forms when none is named, with a line for each', async () => {
    const text = await help('policy')
    for (const name of ['grant', 'rehearse', 'show', 'revoke', 'extend', 'report', 'review'])
      expect(text).toMatch(new RegExp(`^  ${name} +[A-Z]`, 'm'))
    expect(text).not.toContain('--max-diff')
    expect(text).toContain('wl policy grant --help')
  })

  it('shows a form by its option, and the plain one with the others below', async () => {
    expect(await help('learn', 'clear-dates', '--board')).toContain('wl learn <slug> --board')
    const learn = await help('learn')
    expect(learn).toContain('wl learn <slug> [--no-wait]')
    expect(learn).toMatch(/^ {2}--board +Prepare a board/m)
    const service = await help('factory', 'service')
    expect(service).toContain('wl factory service [status]')
    expect(service).toMatch(/^ {2}service install +Keep/m)
  })
})
