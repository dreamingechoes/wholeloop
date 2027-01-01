// What `wl <command> --help` prints, and what the reference has about each form. Both read the text
// beside the command, so neither can say something that the other does not.
import { isExperimental } from '../contracts/stability.js'
import type { Command, Explained, Form } from './command.js'
import { WIDTH, wrapForm } from './wrap.js'

/** The options that mean the same in every command. */
const COMMON: Explained = { json: 'Print one object for a script.' }

/** With more forms than these, the help of the command lists them, and each one has its own. */
const WHOLE = 3

interface FormHelp extends Form {
  name: string
  /** Each option as it is typed, such as `--expires <days>`, with its text. */
  explained: { option: string; key: string; text: string }[]
}

/** The first words of a form, which tell it from the others. */
function wordsOf(usage: string): string {
  const [, , ...rest] = usage.split(' ')
  const end = rest.findIndex((word) => !/^[a-z][a-z-]*$/.test(word))
  return (end < 0 ? rest : rest.slice(0, end)).join(' ')
}

/** A part of a form that is not an option, such as `<slug>`, and is explained too. */
const isPart = (key: string) => !/^[a-z][a-z-]*$/.test(key)

/** Every option of a form with what it takes, once each, and the other parts that `known` explains. */
function optionsIn(usage: string, known: Explained): { option: string; key: string }[] {
  const takes = /^ ((?:"[^"]*"|'[^']*'|<[^>]*>|[^\s[\]|"'<-]|\|(?! )|-(?!-))+)/
  const options = [...usage.matchAll(/--([a-z][a-z-]*)/g)].map((match) => {
    const [text, key = ''] = match
    const value = takes.exec(usage.slice(match.index + text.length))?.[1]
    return { at: match.index, option: value ? `${text} ${value}` : text, key }
  })
  const parts = Object.keys(known)
    .filter((key) => isPart(key) && usage.includes(key))
    .map((key) => ({ at: usage.indexOf(key), option: key, key }))
  const found = [...options, ...parts].sort((a, b) => a.at - b.at)
  return found
    .filter(({ key }, index) => found.findIndex((other) => other.key === key) === index)
    .map(({ option, key }) => ({ option, key }))
}

/** The forms of a command with all that is explained about them. */
export function formsHelp({ forms, options }: Pick<Command, 'forms' | 'options'>): FormHelp[] {
  return forms.map((form) => {
    const known = { ...COMMON, ...options, ...form.options }
    return {
      ...form,
      name: form.name ?? wordsOf(form.usage),
      explained: optionsIn(form.usage, known).map((one) => ({
        ...one,
        text: `${known[one.key] ?? ''}${isExperimental(form.usage, one.key) ? ' Experimental.' : ''}`,
      })),
    }
  })
}

function wrapped(text: string, width: number): string[] {
  const lines = ['']
  for (const word of text.split(' ')) {
    const last = lines.at(-1) ?? ''
    if (last && last.length + 1 + word.length > width) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  return lines
}

/** Two columns. A long name takes a line of its own, so that the texts stay beside the short ones. */
function columns(rows: readonly (readonly [string, string])[], most = 24): string[] {
  const width = Math.max(0, ...rows.map(([left]) => left.length).filter((size) => size <= most))
  const indent = ' '.repeat(width + 4)
  return rows.flatMap(([left, right]) => {
    const [first = '', ...more] = wrapped(right, WIDTH - indent.length)
    const rest = more.map((line) => `${indent}${line}`)
    return left.length > width
      ? [`  ${left}`, `${indent}${first}`, ...rest]
      : [`  ${left.padEnd(width)}  ${first}`, ...rest]
  })
}

function whole({ usage, does, explained, example }: FormHelp): string[] {
  return [
    ...wrapped(does, WIDTH),
    '',
    ...wrapForm(usage),
    ...(explained.length
      ? ['', ...columns(explained.map(({ option, text }) => [option, text] as const))]
      : []),
    ...(example ? ['', 'Example:', ...wrapForm(example)] : []),
  ]
}

/** The forms that somebody means with what they typed: the ones that name most of it. */
function meantBy(forms: readonly FormHelp[], typed: readonly string[]): FormHelp[] {
  const given = new Set(typed.map((word) => word.split('=')[0]))
  const words = ({ name }: FormHelp) => name.split(' ').filter((word) => word[0] !== '<')
  const named = forms.filter((form) => form.name && words(form).every((word) => given.has(word)))
  const most = Math.max(0, ...named.map((form) => words(form).length))
  return most ? named.filter((form) => words(form).length === most) : []
}

const separated = (forms: readonly FormHelp[]) =>
  forms.flatMap((form, index) => [...(index ? [''] : []), ...whole(form)])

const listed = (forms: readonly FormHelp[]) =>
  columns(forms.map(({ name, does }) => [name, does] as const))

/** Where the documentation is read. A person who installed wl has no copy of the repository. */
const PAGES = 'https://github.com/dreamingechoes/wholeloop/blob/main/docs/reference/commands'

/** One form in full, all of them when they are few, or a line for each. */
export function commandHelp(name: string, command: Command, typed: readonly string[] = []): string {
  const forms = formsHelp(command)
  const more = `More: ${PAGES}/${name}.md`
  const meant = meantBy(forms, typed)
  if (meant.length) {
    const first = meant[0]?.name.split(' ')[0]
    const near = forms.filter((form) => form.name.startsWith(`${first} `) && !meant.includes(form))
    return [
      ...separated(meant),
      ...(near.length ? ['', 'See also:', ...listed(near)] : []),
      '',
      more,
    ].join('\n')
  }
  const head = [`wl ${name}: ${command.summary}`, '']
  if (forms.length <= WHOLE) return [...head, ...separated(forms), '', more].join('\n')
  const plain = forms.filter((form) => !form.name)
  const others = forms.filter((form) => form.name)
  return [
    ...head,
    ...separated(plain),
    ...(plain.length ? ['', 'Its other forms:'] : ['Its forms:']),
    ...listed(others),
    '',
    `The options of one: wl ${name} ${others[0]?.name} --help`,
    more,
  ].join('\n')
}
