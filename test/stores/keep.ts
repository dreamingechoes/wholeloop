// What is kept of the computer of the invented person, and how it goes back to one (#785). The names, the
// paths and the dates are always the same, so writing it again with the same version gives the same files.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { filesOf, type Texts } from './kept.js'

/** Where the invented person had everything. Nothing is ever there. */
export const HOME = '/home/ada'
/** What the scripts of the person read. Each one is asked in every project. */
export const ASKED = {
  status: ['status', '--json'],
  // From a day, because without one it starts at the last look.
  log: ['log', '--since', '2026-12-01', '--json'],
  next: ['next', '--json'],
  policy: ['policy', 'show', '--json'],
  config: ['config', '--json'],
} as const

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const KEPT_OF_BIN = ['pull.json', 'task.json', 'board.json', 'host.json', 'received.jsonl']

interface Written {
  name: string
  slug: string
  root: string
  bin: string
  env: NodeJS.ProcessEnv
  ask(args: readonly string[]): Promise<string>
}

/** Every branch and its commits as text, so that a repository can be read in a review. */
const exported = (git: string) =>
  execFileSync('git', ['--git-dir', git, 'fast-export', '--all', '--signed-tags=strip'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

/**
 * The same text on any computer and any day: the folders, the names that are drawn by lot, the moments,
 * the processes and how long each thing took.
 */
function steady(folder: string, written: readonly Written[], texts: ReadonlyMap<string, string>) {
  // The answers and the events are always in the same order, and the names of the files have letters by lot.
  const place = (name: string) =>
    name.startsWith('answers') ? 0 : name.endsWith('events.jsonl') ? 1 : 2
  const all = [...texts]
    .sort(([a], [b]) => place(a) - place(b))
    .map(([name, text]) => `${name}\n${text}`)
    .join('\n')
  const swaps = new Map<string, string>([[folder, HOME]])
  for (const { name, root } of written) {
    const kept = sha(`${HOME}/${name}/titles`)
    swaps.set(sha(root), kept)
    swaps.set(sha(root).slice(0, 10), kept.slice(0, 10))
  }
  // A name drawn by lot always ends with its six letters, and is first seen where its work begins.
  const drawn = new Set(all.match(/\b[a-z][a-z-]*-[0-9a-f]{6}\b(?![-\w])/g) ?? [])
  const order = [...drawn].sort((a, b) => {
    const [one, other] = [a, b].map((id) => all.indexOf(id))
    return (one ?? 0) - (other ?? 0)
  })
  // Each one is counted among the ones of its name, so that a new one leaves the others as they were.
  const counts = new Map<string, number>()
  const next = (name: string) => {
    counts.set(name, (counts.get(name) ?? 0) + 1)
    return counts.get(name)
  }
  for (const id of order) {
    const name = id.slice(0, -7)
    swaps.set(id, `${name}-${sha(`${name} ${next(name)}`).slice(0, 6)}`)
  }
  // The client of the script names a conversation and each of its turns by their processes.
  const talks = new Map<string, number>()
  for (const [text, talk = '', turn] of all.matchAll(
    /\b((?:angle|build|plan|reserve)-\d{2,})(-\d+)?\b/g,
  )) {
    const kind = talk.replace(/\d+$/, '')
    if (!swaps.has(talk)) swaps.set(talk, `${kind}${1000 + (next(kind) ?? 0)}`)
    if (!talks.has(talk)) talks.set(talk, 0)
    if (!turn || swaps.has(text)) continue
    const count = (talks.get(talk) ?? 0) + 1
    talks.set(talk, count)
    swaps.set(text, `${swaps.get(talk)}-${count}`)
  }
  const moments = [...new Set(all.match(/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g) ?? [])]
    .map((text) => ({ text, at: Date.parse(text) }))
    .sort((a, b) => a.at - b.at)
  // What one command did is all of the same moment, because how long it takes depends on the computer. The
  // order is the one of the lines.
  let [last, kept] = [moments[0]?.at ?? 0, Date.parse('2026-12-01T09:00:00Z')]
  for (const { text, at } of moments) {
    kept += Math.round((at - last) / 60_000) * 60_000
    last = at
    swaps.set(text, new Date(kept).toISOString())
  }
  const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const longest = [...swaps.keys()].sort((a, b) => b.length - a.length)
  // All at once, so that what one of them wrote is never taken for another.
  const any = new RegExp(longest.map(escaped).join('|'), 'g')
  return (text: string) => {
    return text
      .replace(any, (from) => swaps.get(from) ?? '')
      .replace(/"(seconds|elapsed|durationMs|duration|ms|took)":\s*[\d.]+/g, '"$1":1')
      .replace(/"(pid|leader)":\s*\d+/g, '"$1":999999')
      .replace(/\(\d[\d.]*ms\)/g, '(1ms)')
      .replace(/duration_ms [\d.]+/g, 'duration_ms 1')
      .replace(/\b17\d{11}\b/g, String(Date.parse('2026-12-01T09:00:00Z')))
      .replace(/"process":\s*"[^"]*"/g, '"process":"Tue Dec  1 09:00:00 2026"')
  }
}

/** What a version left in the folder of its person. */
export async function left(folder: string, written: readonly Written[]): Promise<Texts> {
  const texts = new Map<string, string>()
  const add = (from: string, to: string) => {
    // Git makes its part of a checkout again, and wl the state of a run from its events.
    for (const name of filesOf(from))
      if (
        !/(^|\/)(\.git|locks|view)(\/|$)|^[^/]+\/worktrees\/[^/]+\/\.wholeloop\/work\/|^runs\/[^/]+\/state\.json$/.test(
          name,
        )
      )
        texts.set(join(to, name), readFileSync(join(from, name), 'utf8'))
  }
  add(join(folder, 'records'), 'records')
  add(join(folder, 'work'), 'work')
  for (const name of readdirSync(join(folder, 'bin')).filter((file) => file.startsWith('session-')))
    texts.set(join('sessions', name), readFileSync(join(folder, 'bin', name), 'utf8'))
  for (const { name, root, bin, ask } of written) {
    const to = join('projects', name)
    texts.set(join(to, 'repository.txt'), exported(join(root, '.git')))
    texts.set(join(to, 'origin.txt'), exported(join(folder, name, 'origin.git')))
    texts.set(join(to, 'exclude.txt'), readFileSync(join(root, '.git', 'info', 'exclude'), 'utf8'))
    for (const file of KEPT_OF_BIN.filter((one) => existsSync(join(bin, one))))
      texts.set(join(to, file), readFileSync(join(bin, file), 'utf8'))
    for (const [what, args] of Object.entries(ASKED))
      texts.set(join('answers', name, `${what}.json`), await ask(args))
  }
  const same = steady(folder, written, texts)
  const kept = new Map([...texts].map(([name, text]) => [same(name), same(text)]))
  if (kept.size !== texts.size) throw new Error('Two files of the records would have one name.')
  return kept
}

/**
 * Put the files of the person back in a folder where their projects were just invented. The folders have the
 * names of this computer, because a person who updates wl has everything where it was. It gives back what
 * says the same names in any other kept text.
 */
export function unpack(
  kept: Texts,
  folder: string,
  invented: readonly string[],
): (text: string) => string {
  /** The files below a folder of the kept ones, by what comes after it. */
  const below = (at: string) =>
    new Map(
      [...kept].flatMap(([name, text]) =>
        name.startsWith(`${at}/`) ? [[name.slice(at.length + 1), text] as const] : [],
      ),
    )
  const first = (names: Iterable<string>) => [
    ...new Set([...names].map((name) => name.split('/')[0] ?? '')),
  ]
  const names = first(below('projects').keys())
  const swaps = new Map([[HOME, folder]])
  for (const name of names) {
    const [was, is] = [HOME, folder].map((home) => sha(`${home}/${name}/titles`))
    if (!was || !is) continue
    swaps.set(was, is)
    swaps.set(was.slice(0, 10), is.slice(0, 10))
  }
  const any = new RegExp([...swaps.keys()].sort((a, b) => b.length - a.length).join('|'), 'g')
  const here = (text: string) => text.replace(any, (from) => swaps.get(from) ?? '')
  const copy = (from: Texts, to: string) => {
    for (const [name, text] of from) {
      const file = join(to, here(name))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, here(text))
    }
  }
  copy(below('records'), join(folder, 'records'))
  copy(below('sessions'), join(folder, 'bin'))
  for (const name of invented) {
    const from = below(`projects/${name}`)
    const [root, origin] = [join(folder, name, 'titles'), join(folder, name, 'origin.git')]
    copy(new Map([...from].filter(([file]) => !file.endsWith('.txt'))), join(folder, name, 'bin'))
    const git = (at: string, args: string[], input?: string) =>
      execFileSync('git', ['-C', at, ...args], { input, encoding: 'utf8', stdio: 'pipe' }).trim()
    for (const [at, file] of [
      [root, 'repository.txt'],
      [origin, 'origin.txt'],
    ] as const)
      git(at, ['fast-import', '--quiet', '--force'], from.get(file))
    writeFileSync(join(root, '.git', 'info', 'exclude'), from.get('exclude.txt') ?? '')
    git(root, ['reset', '--quiet', '--hard', 'main'])
    git(root, ['fetch', '--quiet', 'origin'])
    const branches = git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
    const key = `titles-${sha(`${HOME}/${name}/titles`).slice(0, 10)}`
    const work = below(`work/${key}`)
    // Git makes the checkouts, and then they get the files that they had.
    for (const slug of first(below(`work/${key}/worktrees`).keys())) {
      const branch = branches.split('\n').find((one) => one.endsWith(slug))
      if (!branch) throw new Error(`There is no branch for the checkout of ${slug}.`)
      const checkout = join(folder, 'work', here(key), 'worktrees', slug)
      git(root, ['worktree', 'add', '--quiet', checkout, branch])
      // The checkout of a build reads the files of its work through this link.
      symlinkSync(
        join(folder, 'work', here(key), 'work'),
        join(checkout, '.wholeloop', 'work'),
        'dir',
      )
    }
    copy(work, join(folder, 'work', here(key)))
  }
  return here
}
