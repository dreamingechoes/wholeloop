// The questions of wl setup in a terminal (#627). It only collects answers: what they mean, and what
// they write, is the same as when a client gives them to wl setup --apply.
import type { SetupQuestion } from '../contracts/setup.js'

type Say = (text: string) => void
/** Null is the end of the input, and then nothing is written. */
export type Read = (question: string) => Promise<string | null>
/** Each answer as wl setup --apply takes it. */
type Answers = string[]

type Option = SetupQuestion['options'][number]
/** Both kinds of question are asked in the same way, and the ones about the project take any text. */
type Question = Omit<SetupQuestion, 'name' | 'options'> & {
  name: string
  options: (Option & { from?: string })[]
}
const recommended = ({ options }: Question) => options.filter((option) => option.recommended)

function optionLines(options: readonly { label: string; from?: string; recommended?: boolean }[]) {
  const width = Math.max(0, ...options.map(({ label, from }) => (from ? label.length : 0)))
  return options.map(
    ({ label, from, recommended }, index) =>
      `  ${index + 1}  ${from ? `${label.padEnd(width)}  from ${from}` : label}${recommended ? ' (recommended)' : ''}`,
  )
}

/** The options with these numbers or names, or null when one of them is neither. */
function chosenFrom(options: readonly Option[], typed: string): Option[] | null {
  const words = typed.split(/[\s,]+/).filter(Boolean)
  const found = words.map((word) =>
    /^\d+$/.test(word) ? options[Number(word) - 1] : options.find(({ value }) => value === word),
  )
  return found.length && found.every((option) => option !== undefined) ? found : null
}

const PROJECT = ['check', 'prepare', 'tests', 'decides']

async function ask(question: Question, title: string, say: Say, read: Read) {
  const { options, several, also } = question
  const kind =
    question.name === 'tests' || question.name === 'decides'
      ? 'patterns of files, separated by commas'
      : 'a command, as you run it yourself'
  const free = PROJECT.includes(question.name)
  const usual = recommended(question)
  say(
    [
      `\n${title}  ${question.ask}`,
      ...optionLines(options),
      ...(also ? [`  Or: ${also}`] : []),
      ...(free ? [`  ${options.length ? 'Or write' : 'Write'} ${kind}.`] : []),
      ...(several ? ['  Several are possible, as in 1,2.'] : []),
    ].join('\n'),
  )
  for (;;) {
    const typed = await read('> ')
    if (typed === null) return null
    if (!typed && usual.length) return usual
    if (several && typed === 'none') return []
    if (free && typed && !/^[\d\s,]+$/.test(typed)) return [{ value: typed, label: typed }]
    const found = chosenFrom(options, typed)
    if (found && (several || found.length === 1)) return found
    // A recipe without a sign here is not an option, and it can still be named.
    if (question.name === 'tasks' && also?.split(/,? (?:and |or )?/).includes(typed))
      return [{ value: typed, label: typed }]
    if (free) {
      say(
        `Write ${options.length ? 'a number or ' : ''}${kind.split(',')[0]}${several ? ', or none to go on without it' : ''}.`,
      )
      continue
    }
    say(`Write ${several ? 'one or more numbers' : 'a number'} from 1 to ${options.length}.`)
  }
}

async function partsOf(question: Question, clients: string[], say: Say, read: Read) {
  const { parts = [] } = question
  const [main = ''] = clients
  const before = parts.filter(({ value }) => value && clients.includes(value.split(':')[0] ?? ''))
  const same = before.map(({ name, value }) => `${name}=${value}`)
  const options = [
    ...(before.length
      ? [
          {
            label: `As in your last repository: ${before.map(({ label, value }) => `${label.toLowerCase()} with ${value}`).join(', ')}`,
            answer: same,
          },
        ]
      : []),
    { label: 'Use the default model of the first client for everything', answer: [] },
    { label: 'Use a model I choose for everything', answer: 'model' as const },
    { label: 'I choose for each kind of work', answer: 'parts' as const },
    ...(clients.length > 1
      ? [{ label: 'Who builds and who reads the change', answer: 'pair' as const }]
      : []),
  ].map((option, index) => ({ ...option, ...(index ? {} : { recommended: true }) }))
  say(['\nWho does what?', ...optionLines(options)].join('\n'))
  for (;;) {
    const typed = await read('> ')
    if (typed === null) return null
    const option = options[typed ? Number(typed) - 1 : 0]
    if (!option) {
      say(`Write a number from 1 to ${options.length}.`)
      continue
    }
    if (Array.isArray(option.answer)) return option.answer
    if (option.answer === 'model') {
      const model = await read(`  Model of ${main}: `)
      return model === null ? null : model ? [`models=${model}`] : []
    }
    say(
      `Write a client, as in ${main}, or with a model, as in ${main}:<model>. Enter keeps ${main}.`,
    )
    const answers: string[] = []
    // These are already published parts. A short answer must apply exactly as
    // choosing just those two in the longer list does.
    const pair = option.answer === 'pair'
    const selected = pair
      ? parts.filter(({ name }) => name === 'build' || name === 'review')
      : parts
    const width = Math.max(...selected.map(({ label }) => label.length))
    for (const { name, label } of selected) {
      for (;;) {
        const prompt = name === 'build' ? 'Who builds?' : 'Who reads the change?'
        const who = await read(pair ? `${prompt} ` : `  ${label.padEnd(width)}  [${main}] > `)
        if (who === null) return null
        if (!who) break
        if (clients.includes(who.split(':')[0]?.trim() ?? '')) {
          answers.push(`${name}=${who}`)
          break
        }
        say(`  Choose one of ${clients.join(', ')}, or go back to the question of the clients.`)
      }
    }
    return answers
  }
}

/** Null when the person leaves. Nothing has been written until then. */
export async function askAll(
  questions: readonly Question[],
  say: Say,
  read: Read,
): Promise<Answers | null> {
  const answers: Answers = []
  let left = [...questions]
  let asked = 0
  for (let question = left.shift(); question; question = left.shift()) {
    asked++
    const chosen = await ask(question, `${asked} of ${asked + left.length}`, say, read)
    if (!chosen) return null
    if (question.name === 'check') {
      // A command can have a comma, so each one is an answer.
      answers.push(...chosen.map(({ value }) => `check=${value}`))
      if (!chosen.length) {
        say('Nothing can be built here until a command proves a change.')
        // What runs before a check means nothing without one.
        left = left.filter(({ name }) => name !== 'prepare' && name !== 'tests')
      }
      continue
    }
    answers.push(`${question.name}=${chosen.map(({ value }) => value).join(',') || 'none'}`)
    if (question.parts) {
      const parts = await partsOf(
        question,
        chosen.map(({ value }) => value),
        say,
        read,
      )
      if (!parts) return null
      answers.push(...parts)
    }
    for (const { value, needs = [] } of chosen)
      for (const { name, help } of needs) {
        const text = await read(`  ${name}, ${help}: `)
        if (text === null) return null
        answers.push(`${value}.${name}=${text}`)
      }
  }
  return answers
}
