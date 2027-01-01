// What decides whether a version can be published, and with which file (#787). A number of npm is used for
// ever, so each doubt stops here, before anything is outside. .github/workflows/publish.yml runs it.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { changelogProblemsIn, notesOf } from './changelog.mjs'
import { pack } from './pack.mjs'

/** The checks that main asks for. Each one has to be green on the commit of the version. */
export const CHECKS = [
  'gate (macos-latest, 22.13.0)',
  'gate (macos-latest, lts/*)',
  'gate (ubuntu-latest, 22.13.0)',
  'gate (ubuntu-latest, lts/*)',
  'later',
  'package',
  'subjects',
]
const TAG = /^v(\d+\.\d+\.\d+)(-next\.\d+)?$/

/** `next` for a candidate, so that nobody gets it without asking for it. */
export const channelOf = (version) => (version.includes('-') ? 'next' : 'latest')

/** The last answer of each check. One that ran again counts by its last time. */
function answers(runs) {
  const last = new Map()
  for (const { name, conclusion, started_at: at } of runs)
    if (!last.has(name) || last.get(name).at <= at) last.set(name, { at, conclusion })
  return last
}

/** Everything that stops this tag from being published, in the order that it is corrected. */
export function releaseProblems({ tag, version, inMain, runs, changelog, date }) {
  if (!TAG.test(tag))
    return [`${tag} is not the tag of a version, such as v0.2.0 or v0.2.0-next.1.`]
  const said = answers(runs)
  return [
    ...(tag === `v${version}` ? [] : [`The tag is ${tag}, and package.json is ${version}.`]),
    ...(inMain ? [] : [`The commit of ${tag} is not in main.`]),
    ...CHECKS.filter((name) => said.get(name)?.conclusion !== 'success').map((name) =>
      said.has(name)
        ? `${name} ended with ${said.get(name).conclusion ?? 'nothing yet'} on this commit.`
        : `${name} is missing on this commit.`,
    ),
    ...changelog,
    // A candidate is tried before its day is known.
    ...(date || tag.includes('-')
      ? []
      : [
          `The part of ${version} in CHANGELOG.md has no date. Write the day that it is published.`,
        ]),
  ]
}

const sum = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** The commit of a tag, whether main has it and what its checks said. */
function stateOf(root, tag, env, rehearsal) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  // A rehearsal happens before its tag exists.
  const commit = git('rev-parse', '--verify', rehearsal ? 'HEAD' : `refs/tags/${tag}^{commit}`)
  let inMain = true
  try {
    git('merge-base', '--is-ancestor', commit, 'origin/main')
  } catch {
    inMain = false
  }
  const repository = env.GITHUB_REPOSITORY ?? 'dreamingechoes/wholeloop'
  const pages = JSON.parse(
    execFileSync(
      'gh',
      [
        'api',
        '--paginate',
        '--slurp',
        `repos/${repository}/commits/${commit}/check-runs?per_page=100`,
      ],
      { cwd: root, env, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 },
    ),
  )
  return { commit, inMain, runs: pages.flatMap(({ check_runs: runs }) => runs) }
}

const COMMANDS = {
  /** Says whether a tag can go on, and gives the next jobs its number and its channel. */
  allowed(root, [tag = ''], env) {
    const rehearsal = env.WHOLELOOP_REHEARSAL === 'yes'
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    const name = rehearsal ? `v${version}` : tag
    const state = TAG.test(name) ? stateOf(root, name, env, rehearsal) : { inMain: false, runs: [] }
    const notes = notesOf(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version)
    const problems = releaseProblems({
      ...{ tag: name, version, ...state },
      ...{ changelog: changelogProblemsIn(root), date: notes?.date },
    })
    const channel = channelOf(version)
    if (env.GITHUB_OUTPUT && !problems.length)
      appendFileSync(
        env.GITHUB_OUTPUT,
        `version=${version}\nchannel=${channel}\ncommit=${state.commit}\n`,
      )
    if (problems.length) throw new Error([`Nothing is published.`, ...problems].join('\n- '))
    return rehearsal
      ? `A tag ${name} on ${state.commit} would publish wholeloop ${version} in ${channel}.`
      : `${name} can be published as wholeloop ${version} in ${channel}.`
  },
  /** Makes the file, and refuses when another computer made a different one. */
  pack(root, [folder = '.', expected = ''], env) {
    const { file } = pack(root, resolve(folder), { env })
    const made = sum(file)
    if (expected && expected !== made)
      throw new Error(`Two builds of this commit are different: ${expected} and ${made}.`)
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `file=${file}\nsum=${made}\n`)
    return `${made}  ${file}`
  },
  /** Compares a file that came from npm with the one that was tried. */
  same(_root, [file = '', expected = '']) {
    const made = sum(file)
    if (made !== expected) throw new Error(`${file} is ${made}, and what was tried is ${expected}.`)
    return `${file} is the file that was tried.`
  },
  /** Writes what the release of GitHub says: the part of the changelog and the checksum. */
  notes(root, [file = '', made = '']) {
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    const { text } = notesOf(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version) ?? {}
    writeFileSync(
      file,
      `${text}\n\n### Check what you installed\n\nThe SHA-256 of \`wholeloop-${version}.tgz\` is \`${made}\`. npm shows where it was built and from which commit.\n`,
    )
    return `Wrote ${file}`
  },
}

/** One step of the publication. It returns what it did, and throws with the reason when it stops. */
export const release = (root, [step = '', ...args], env = process.env) => {
  const act = Object.hasOwn(COMMANDS, step) && COMMANDS[step]
  if (!act) throw new Error(`Use one of ${Object.keys(COMMANDS).join(', ')}.`)
  return act(root, args, env)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(release(dirname(dirname(fileURLToPath(import.meta.url))), process.argv.slice(2)))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
