// wl view <slug> --to: the proof of one change in a file that can be sent (#685).
import { resolve } from 'node:path'
import { CliError, EXIT } from '../../cli/errors.js'
import type { Io } from '../../cli/io.js'
import { printJson } from '../../cli/output.js'
import { during } from '../../cli/progress.js'
import { didYouMean } from '../../cli/suggest.js'
import { HEADLESS } from '../../policy/policy.js'
import { isOwnTerminal } from '../../run/guard.js'
import { mainRoot } from '../../shared/git.js'
import { storeRoot } from '../../state/location.js'
import type { RunState } from '../../state/project.js'
import { listRuns } from '../../state/runs.js'
import { leftLine } from './clean.js'
import { PROOF, requireFree, writeProof } from './file.js'
import { summaryOf } from './page.js'
import { readProof } from './read.js'
import type { Proof } from './report.js'

export const PROOF_USAGE = 'wl view <slug> --to <file> [--with output [--yes]] [--json]'
export const PROOF_JSON = 'wl view <slug> --json [--with output]'

/** The latest change with that name. Two projects can use the same one, and the one of here wins. */
function changeNamed(store: string, slug: string, cwd: string): RunState {
  const runs = listRuns(store, { unreadable: [] })
  const named = runs.filter((run) => run.slug === slug)
  const here = named.length ? mainRoot(cwd) : null
  const found = named.find(({ repo }) => repo === here) ?? named[0]
  if (found) return found
  const meant = didYouMean(
    slug,
    runs.map((run) => run.slug),
  )
  throw new CliError(
    [`No work is named ${slug}.`, meant].filter(Boolean).join(' '),
    EXIT.refused,
    'check the name with wl status --all.',
  )
}

const printed = ({ checks }: Proof) =>
  checks.flatMap(({ name, output }) => (output ? [`--- ${name}`, output] : []))

/** What a check printed can say anything, so the person sees it before it is in a file for others. */
async function agree(proof: Proof, io: Io, given: { yes: boolean; json: boolean }) {
  const shown = printed(proof)
  if (!shown.length || given.yes) return
  ;(given.json ? io.err : io.out)(['The file would also have this:', ...shown].join('\n'))
  if (io.line && isOwnTerminal(io.env)) {
    const answer = await io.line('Write it? [y/N] ')
    if (/^y(?:es)?$/i.test(answer?.trim() ?? '')) return
    throw new CliError(
      'Nothing was written.',
      EXIT.refused,
      'leave out --with output, or run it again.',
    )
  }
  throw new CliError(
    'Nothing was written, because somebody has to read that first.',
    EXIT.refused,
    'show it to the person, and run it again with --yes when they agree.',
  )
}

export async function proofCommand(
  io: Io,
  slug: string,
  given: { to?: string | undefined; output: boolean; yes: boolean; json: boolean },
): Promise<number> {
  const { to, output, yes, json } = given
  // It has the checks that whoever builds must not know.
  if (io.env[HEADLESS])
    throw new CliError(
      'A turn that wl started cannot write or read a proof.',
      EXIT.refused,
      'leave it to the person, or set proof-folder to have one of each change.',
    )
  const store = storeRoot(io.env)
  const run = changeNamed(store, slug, io.cwd)
  const file = to === undefined ? null : resolve(io.cwd, to)
  // Before the record is read, which takes longer.
  if (file) requireFree(file, run.id)
  const now = io.clock?.now() ?? Date.now()
  const proof = await during(io.live, `reading the record of ${slug}`, () =>
    readProof(run.id, { store, env: io.env, now, output }),
  )
  if (file) {
    await agree(proof, io, { yes, json })
    writeProof(file, proof)
  }
  if (json) {
    printJson(io, PROOF, proof)
    return EXIT.ok
  }
  const left = leftLine(proof.left)
  io.out(
    [
      summaryOf(proof),
      ...(left ? [`  ${left}`] : []),
      ...proof.unknown.map((line) => `  ${line}`),
      `Written: ${to}`,
    ].join('\n'),
  )
  return EXIT.ok
}
