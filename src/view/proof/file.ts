// The file that carries a proof (#685): how it is put together, how it is read again, and when it can be
// written over another one.
import { createHash, randomUUID } from 'node:crypto'
import { linkSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { proofReport } from '../../contracts/proof.js'
import { matches } from '../../contracts/validate.js'
import { CliError, EXIT } from '../../shared/errors.js'
import { bodyOf, escaped } from './page.js'
import type { Proof } from './report.js'

/** The page as scripts/page.mjs builds it, with the places that are filled here. */
declare const __WL_PROOF__: string

/**
 * What says that a page is one of ours. Pages that were already sent have it, so another form needs
 * another number.
 */
export const PROOF = 'wholeloop/proof@1'
const DIGEST = '__DIGEST__'

const withDigest = (page: string) =>
  page.replace(DIGEST, `sha256-${createHash('sha256').update(page).digest('hex')}`)

/** Without a "<" in it, no text of the data can end its element and go on as HTML. */
export function proofPage(proof: Proof): string {
  const data = JSON.stringify({ schema: PROOF, ...proof }).replaceAll('<', '\\u003c')
  const fill: Record<string, string> = {
    __TITLE__: escaped(`${proof.title} · the proof of a change`),
    __BODY__: bodyOf(proof),
    __DATA__: data,
  }
  return withDigest(
    // In one pass, so that a text of the change that looks like a place is not filled too.
    __WL_PROOF__.replace(/__(?:TITLE|BODY|DATA)__/g, (place) => fill[place] ?? place),
  )
}

/** How the page is drawn, as scripts/page.mjs names it. */
const formOf = (page: string) => /<meta name="wholeloop-page" content="([\da-f]+)">/.exec(page)?.[1]

export interface ReadProof {
  proof: Proof
  /** Every character is as it was written. */
  whole: boolean
  /** The text says what the data says. Null when the page of another version says it in another way. */
  same: boolean | null
}

/** Null when it is not the file of a proof. */
export function parseProof(page: string): ReadProof | null {
  const data = /<script type="application\/json" id="proof">(.*)<\/script>/.exec(page)?.[1]
  const digest = /<meta name="wholeloop-proof" content="(sha256-[\da-f]{64})">/.exec(page)?.[1]
  if (!data || !digest) return null
  try {
    const { schema, ...value } = JSON.parse(data) as Record<string, unknown>
    if (schema !== PROOF || !matches(proofReport, value)) return null
    const proof = value as Proof
    return {
      proof,
      whole: withDigest(page.replace(digest, DIGEST)) === page,
      same: formOf(page) === formOf(__WL_PROOF__) ? proofPage(proof) === page : null,
    }
  } catch {
    return null
  }
}

const refuse = (message: string): never => {
  throw new CliError(message, EXIT.refused, 'choose another file with --to <file>.')
}

/** Whether something is there that only a person can take away. */
export function requireFree(file: string, run: string): 'new' | 'ours' {
  const found = lstatSync(file, { throwIfNoEntry: false })
  if (!found) {
    if (!lstatSync(dirname(file), { throwIfNoEntry: false }))
      return refuse(`There is no folder ${dirname(file)}.`)
    return 'new'
  }
  const own = found.isFile() ? parseProof(readFileSync(file, 'utf8')) : null
  if (!own) return refuse(`${file} is already there, and wl did not write it.`)
  if (own.proof.run !== run) return refuse(`${file} has the proof of ${own.proof.slug}.`)
  if (!own.whole) return refuse(`${file} was changed after wl wrote it.`)
  return 'ours'
}

/** Whoever opens it finds the old page or the new one, and never a part of one. */
export function writeProof(file: string, proof: Proof): void {
  const free = requireFree(file, proof.run)
  const temporary = join(dirname(file), `.${basename(file)}.${randomUUID()}.tmp`)
  try {
    writeFileSync(temporary, proofPage(proof), { flag: 'wx' })
    if (free === 'ours') renameSync(temporary, file)
    else {
      try {
        // Unlike a rename, it fails when somebody wrote the file since it was looked at.
        linkSync(temporary, file)
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException
        if (code === 'EEXIST') refuse(`${file} is already there, and wl did not write it.`)
        // Some drives have no links.
        renameSync(temporary, file)
      }
    }
  } finally {
    rmSync(temporary, { force: true })
  }
}
