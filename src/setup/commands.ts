// The commands that a project already names, to propose them when nothing says which one proves a change
// (#639). They are found by what they say and never by the tool, because no list has every tool.
import { accessSync, constants, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pipelineCommands } from './pipeline.js'

export interface Found {
  command: string
  file: string
}
export interface Commands {
  /** What can prove a change, the most likely first. */
  proof: Found[]
  /** What a new copy of the project can need before that. */
  prepare: Found[]
}

const SHOWN = 5
const LARGEST = 200_000

const PROOF = /test|spec|check|verif|valid|lint|quality|typecheck|\bci\b/i
const PREPARE =
  /install|\bdeps\b|dependenc|bootstrap|setup|restore|\bsync\b|fetch|vendor|\bget\b|\bnpm ci\b/i
/** What acts on something else than this copy of the project. */
const OUTSIDE =
  /(?<!-)\b(?:deploy|publish|release|upload|push|login|sudo|curl|wget|ssh|scp|git|brew|apt|apt-get|apk|yum|dnf)\b/i
/** A line of a script that does nothing alone. */
const PART =
  /^(?:if|then|else|elif|fi|for|while|do|done|case|esac|function|echo|printf|export|set|source|exit|cat|mkdir|rm|cp|mv|ls|touch|sleep|return|\[|\{|\}|\.\s)/

/** Whether a person could run this line as it is, in a copy of the project and nowhere else. */
function runnable(command: string): boolean {
  return (
    command.length <= 160 &&
    /^[\w./@]/.test(command) &&
    !/\p{Cc}/u.test(command) &&
    // A variable belongs to the host, and a pipe or a file is only for its log.
    !/\$[\w{(]|%\w+%|<|>|(?<!\|)\|(?!\|)|`/.test(command) &&
    !PART.test(command) &&
    // What wl does is not a check of the project.
    !/^wl\b/.test(command) &&
    !OUTSIDE.test(command)
  )
}

type Kind = 'proof' | 'prepare' | 'other'
function kindOf(command: string): Kind {
  const last = command.split('&&').at(-1) ?? ''
  if (PREPARE.test(last)) return 'prepare'
  return PROOF.test(last) ? 'proof' : 'other'
}

function read(path: string): string {
  try {
    return statSync(path).size <= LARGEST ? readFileSync(path, 'utf8') : ''
  } catch {
    return ''
  }
}
function filesIn(folder: string): string[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(({ name }) => name)
      .sort()
  } catch {
    return []
  }
}

const PIPELINES = [
  { folder: '.github/workflows', name: /\.ya?ml$/ },
  { folder: '.circleci', name: /^config\.ya?ml$/ },
  { folder: '.buildkite', name: /\.ya?ml$/ },
  { folder: '.woodpecker', name: /\.ya?ml$/ },
  {
    folder: '',
    name: /^(?:\.gitlab-ci|\.travis|\.woodpecker|\.drone|azure-pipelines|bitbucket-pipelines)\.ya?ml$|^Jenkinsfile$/,
  },
]
/** A task runner names what can be done with the project, and each one writes it in its own way. */
const RUNNERS = [
  { name: /^(?:GNU)?[Mm]akefile$/, run: 'make', target: /^([A-Za-z\d][\w.-]*)\s*:(?!=)/gm },
  { name: /^\.?[Jj]ustfile$/, run: 'just', target: /^@?([A-Za-z][\w-]*)(?: [^:=\n]*)?:(?!=)/gm },
  { name: /^[Tt]askfile\.ya?ml$/, run: 'task', target: /^ {2}([A-Za-z][\w-]*):/gm },
]
const DOCUMENTS = {
  folders: ['', 'docs', '.github'],
  name: /^(?:readme|contributing|development|developing|hacking|testing|building|agents)(?:\.(?:md|rst|adoc|txt))?$/i,
}
const SCRIPTS = ['', 'bin', 'script', 'scripts', 'tools']

const at = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

/** The commands of a document: the blocks of a shell, and the ones in the middle of a sentence. */
export function documentCommands(text: string): string[] {
  const found: string[] = []
  const prose = text.replace(
    /^ {0,3}```+ *([\w-]*)[^\n]*\n([\s\S]*?)^ {0,3}```+ *$/gm,
    (_, language: string, block: string) => {
      if (!/^(?:|sh|bash|shell|zsh|console|shell-session)$/.test(language)) return ''
      const lines = block.replace(/\s*\\\n\s*/g, ' ').split('\n')
      // With a prompt, the lines without it are what the command answered.
      const typed = lines.filter((line) => /^\s*\$ /.test(line))
      found.push(...(typed.length ? typed : lines))
      return ''
    },
  )
  for (const [, command = ''] of prose.matchAll(/^\s*\$ (.+)$/gm)) found.push(command)
  // A program has lowercase letters, and what it says can be in capitals.
  for (const [, command = ''] of prose.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g))
    if (/^\.\/\S|^[\w./-]*[a-z][\w./-]* \S/.test(command)) found.push(command)
  return found.map((line) =>
    line
      .replace(/^\s*\$ /, '')
      .replace(/\s+#.*$/, '')
      .trim(),
  )
}

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Reads the files that say how a project is worked on. Nothing of the project runs. */
export function commandsIn(root: string): Commands {
  const all: (Found & { kind: Kind })[] = []
  const add = (file: string, commands: readonly string[], others = false) => {
    for (const command of commands) {
      const kind = kindOf(command)
      if (runnable(command) && (others || kind !== 'other')) all.push({ command, file, kind })
    }
  }
  const inside = (folder: string) => filesIn(join(root, folder))
  // What a pipeline runs is there to prove something, also with a name that does not say it.
  for (const { folder, name } of PIPELINES)
    for (const file of inside(folder).filter((one) => name.test(one)))
      add(at(folder, file), pipelineCommands(read(join(root, folder, file))), true)
  for (const { name, run, target } of RUNNERS)
    for (const file of inside('').filter((one) => name.test(one)))
      add(
        file,
        [...read(join(root, file)).matchAll(target)].map(([, one]) => `${run} ${one}`),
      )
  for (const folder of DOCUMENTS.folders)
    for (const file of inside(folder).filter((one) => DOCUMENTS.name.test(one)))
      add(at(folder, file), documentCommands(read(join(root, folder, file))))
  for (const folder of SCRIPTS)
    for (const file of inside(folder))
      if (/^[\w.-]+$/.test(file) && !file.startsWith('.') && executable(join(root, folder, file)))
        add(at(folder, file), [`./${at(folder, file)}`])

  const once = all.filter(
    ({ command }, index) => all.findIndex((other) => other.command === command) === index,
  )
  const of = (...kinds: Kind[]) =>
    kinds
      .flatMap((kind) => once.filter((one) => one.kind === kind))
      .slice(0, SHOWN)
      .map(({ command, file }) => ({ command, file }))
  return { proof: of('proof', 'other'), prepare: of('prepare') }
}

/** The name of a check that a person gave only as a command. */
export function checkName(command: string, taken: readonly string[]): string {
  const base = /lint/i.test(command)
    ? 'lint'
    : /types?\b|typecheck/i.test(command)
      ? 'types'
      : /test|spec/i.test(command)
        ? 'test'
        : 'check'
  if (!taken.includes(base)) return base
  let number = 2
  while (taken.includes(`${base}-${number}`)) number++
  return `${base}-${number}`
}
