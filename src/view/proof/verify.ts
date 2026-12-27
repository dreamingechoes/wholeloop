// wl view --verify <file>: whether the page of a change speaks of the files of this repository (#686).
// It needs no record, because whoever got the page did not make the change.
import { lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { HEADLESS } from '../../policy/policy.js'
import { CliError, EXIT } from '../../shared/errors.js'
import { git, hasOrigin } from '../../shared/git.js'
import type { Io } from '../../shared/io.js'
import { printJson } from '../../shared/output.js'
import { requireRoot } from '../../shared/root.js'
import { shellWord } from '../../shared/shell.js'
import { andList } from '../../shared/text.js'
import { checkAgain } from './again.js'
import { readFirst } from './ask.js'
import { parseProof, type ReadProof } from './file.js'
import { type Located, locate } from './located.js'
import type { ProofCheck } from './report.js'

export const VERIFY_USAGE = 'wl view --verify <file> [--again [--yes]] [--json]'
const VERIFIED = 'wholeloop/proof-check@1'
type Line = ProofCheck['lines'][number]
type Again = NonNullable<ProofCheck['again']>

const MARKS: Record<Line['mark'], string> = { yes: '✓', no: '✗', unknown: '?', note: '·' }
const NAMED = 5
const short = (commit: string) => commit.slice(0, 7)
/** A page comes from somebody else, and a terminal obeys some characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters to take out.
const plain = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')

function readPage(file: string, name: string): ReadProof {
  const found = lstatSync(file, { throwIfNoEntry: false })
  if (!found) throw new CliError(`There is no file ${name}.`, EXIT.refused, 'check its path.')
  const page = found.isDirectory() ? null : parseProof(readFileSync(file, 'utf8'))
  if (!page)
    throw new CliError(
      `${name} is not the proof of a change.`,
      EXIT.refused,
      `write one with wl view <slug> --to <file>.`,
    )
  if (!page.whole || page.same === false)
    throw new CliError(
      `${name} was changed after wl wrote it, so its text and its data do not say the same.`,
      EXIT.refused,
      'ask whoever sent it for the page as wl wrote it.',
    )
  return page
}

/** How to have the commit here, in the terms of Git, which every host answers. */
function bring(root: string, { proof }: ReadProof): string {
  const { commit, request } = proof
  if (!hasOrigin(root)) return 'Ask whoever made the change for its branch.'
  const shallow = git(root, ['rev-parse', '--is-shallow-repository']) === 'true'
  return [
    `Bring it with git fetch origin ${shellWord(commit)}`,
    request ? `, or with the branch of ${plain(request.name)} ${request.number}` : '',
    '.',
    shallow
      ? ' This clone has only a part of the history: git fetch --unshallow brings the rest.'
      : '',
  ].join('')
}

function linesOf(root: string, page: ReadProof, { files, merged }: Located): Line[] {
  const { proof, same } = page
  const at = short(plain(proof.commit))
  const { branch } = merged
  const where = merged.commit ? short(merged.commit) : ''
  const listed = (merged.paths ?? []).slice(0, NAMED).map(plain)
  const more = (merged.paths?.length ?? 0) - listed.length
  const { count = 0, commits = [] } = merged.between ?? {}
  const moved = count
    ? `${count === 1 ? 'Another commit' : `${count} other commits`} came before it:`
    : 'The rest of the repository is not the one that was checked.'
  const stated: Record<Located['files'], Line> = {
    same: { mark: 'yes', text: `Commit ${at} has exactly the files that were checked.` },
    different: { mark: 'no', text: `Commit ${at} does not have the files that the page says.` },
    'not checked': {
      mark: 'unknown',
      text: `Commit ${at} is here, and the page itself says that no check ran on exactly its files.`,
    },
    'not here': {
      mark: 'unknown',
      text: `Commit ${at} is not in this clone. ${bring(root, page)}`,
    },
  }
  const found: Record<Located['merged']['state'], Line[]> = {
    'same files': [{ mark: 'yes', text: `Those files are in ${branch}, in ${where}.` }],
    'same change': [
      {
        mark: 'yes',
        text: `Its change is in ${branch} as it was, in ${where}, with other files around it. ${moved}`,
      },
      ...commits.map((text): Line => ({ mark: 'note', text: `  ${plain(text)}` })),
      ...(count > commits.length
        ? [{ mark: 'note' as const, text: `  and ${count - commits.length} more` }]
        : []),
    ],
    different: [
      {
        mark: 'no',
        text: `${branch} has something else in ${where}: ${andList([...listed, ...(more > 0 ? [`${more} more`] : [])])} ${merged.paths?.length === 1 ? 'is not as it was' : 'are not as they were'} in the change.`,
      },
    ],
    'not there': [{ mark: 'note', text: `Its change is not in ${branch} of this clone.` }],
  }
  return [
    stated[files],
    ...found[merged.state],
    ...(same === null
      ? [
          {
            mark: 'unknown' as const,
            text: 'Another version of wl wrote this page, so its text could not be compared with its data.',
          },
        ]
      : []),
  ]
}

function speaksOf(page: ReadProof, { files, merged }: Located): boolean | null {
  if (files === 'different' || merged.state === 'different') return false
  if (files === 'same') return true
  // A squash of nothing else has the same files under another commit.
  return files === 'not here' && merged.state === 'same files' && page.proof.checked ? true : null
}

function againLines({ checks, criteria }: Again): Line[] {
  return [
    ...checks.map(({ name, said, now }): Line => {
      const first = said === 'nothing' ? ', and the page does not have it' : ''
      if (now === 'could not run')
        return { mark: 'unknown', text: `Check ${plain(name)} could not run here.` }
      const same = said === now || (said === 'nothing' && now === 'passed')
      return { mark: same ? 'yes' : 'no', text: `Check ${plain(name)} ${now} here${first}.` }
    }),
    ...criteria.map(({ text, said, now, same, why }): Line => {
      const reason = plain(why)
      if (now === 'cannot be repeated here')
        return { mark: 'unknown', text: `${plain(text)}: it ${now}, because ${reason}.` }
      if (same === false)
        return {
          mark: 'no',
          text: `${plain(text)}: the page says "${said}", and here it ${now}, because ${reason}.`,
        }
      return { mark: same ? 'yes' : 'note', text: `${plain(text)}: it ${now} here, ${reason}.` }
    }),
  ]
}

/** What was tried again can only take trust away. */
function afterAgain(speaks: boolean | null, { checks, criteria }: Again): boolean | null {
  if (
    criteria.some(({ same }) => same === false) ||
    checks.some(({ said, now }) => now === 'failed' && said !== 'failed')
  )
    return false
  return checks.some(({ now }) => now === 'could not run') ? null : speaks
}

/** `wl view --verify`. With `--again` it also runs the checks, after showing them. */
export async function verifyCommand(
  io: Io,
  name: string,
  given: { again: boolean; yes: boolean; json: boolean },
): Promise<number> {
  if (io.env[HEADLESS])
    throw new CliError(
      'A turn that wl started cannot verify a proof.',
      EXIT.refused,
      'leave it to the person.',
    )
  const page = readPage(resolve(io.cwd, name), name)
  const { proof } = page
  const root = requireRoot(io.cwd)
  const located = locate(root, proof)
  if (given.again && located.files === 'not here')
    throw new CliError(
      `Commit ${short(plain(proof.commit))} is not in this clone, so its checks cannot run again.`,
      EXIT.refused,
      bring(root, page),
    )
  // The checks of other files would say nothing about these.
  const again =
    given.again && located.files !== 'different'
      ? await checkAgain(root, proof, io, (commands) =>
          readFirst(io, given, {
            shown: [
              `In a copy of commit ${short(proof.commit)}, this runs what the repository says there:`,
              ...commands.map((command) => `  ${plain(command)}`),
            ].join('\n'),
            question: 'Run it?',
            not: 'Nothing was run',
          }),
        )
      : undefined
  const stated = speaksOf(page, located)
  const speaks = again ? afterAgain(stated, again) : stated
  const lines = [...linesOf(root, page, located), ...(again ? againLines(again) : [])]
  const { slug, commit } = proof
  if (given.json)
    printJson(io, VERIFIED, {
      ...{ slug, commit, speaks, text: page.same === null ? 'not compared' : 'same' },
      ...{ files: located.files, merged: located.merged, ...(again ? { again } : {}), lines },
    })
  else
    io.out(
      [
        proof.checkedAt
          ? `${plain(slug)}, checked on ${plain(proof.checkedAt.slice(0, 10))}.`
          : `${plain(slug)}, written on ${plain(proof.written.slice(0, 10))}.`,
        ...lines.map(({ mark, text }) => `  ${MARKS[mark]} ${text}`),
        '  This says which files were checked. It does not say who wrote the page.',
        ...(given.again || located.files === 'not here' || located.files === 'different'
          ? []
          : [
              `To run its checks again on that commit: wl view --verify ${shellWord(name)} --again`,
            ]),
      ].join('\n'),
    )
  return speaks ? EXIT.ok : speaks === false ? EXIT.negative : EXIT.refused
}
