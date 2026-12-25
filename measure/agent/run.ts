// npm run measure:agent -- --image <image> [client]: a whole run of each client in real containers, and
// how its turns end. The clients, Docker, Git and wl are the real ones. The model is a script of this
// process, so it needs no account and spends nothing.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { limits } from './limits.js'
import { type Client, type Plan, prepare } from './project.js'

const APPROVAL = 'I approve the spec as written.'
const RESULT = 'I approve the result as it is.'
const SUMMARY = `Titles kept the spaces that people typed twice.

## What changes

- A title has one space between its words.

## How to try it

- Run npm test.
`
const CLIENTS: readonly Client[] = ['claude', 'codex', 'opencode']

const whole: Plan = (run, { shell, write }, request) => {
  const { slug } = run
  const { step, review } = run.headless?.current ?? {}
  return review
    ? [shell(`wl review finish ${review}`)]
    : step === 'plan'
      ? [
          ...write(
            `.wholeloop/work/${slug}/spec.md`,
            readFileSync('measure/spec.md', 'utf8').replace(/^slug: .*$/m, `slug: ${slug}`),
          ),
          shell(`wl plan check ${slug}`),
          // The person answers between the two, and the conversation goes on in another container.
          ...(request.includes(APPROVAL) ? [shell(`wl plan approve ${slug}`)] : []),
        ]
      : [
          ...write(
            'titles.js',
            "module.exports = function title(value) {\n  return value.trim().replace(/ +/g, ' ')\n}\n",
          ),
          ...write(
            'titles.test.js',
            `${readFileSync('measure/fixture/titles.test.js', 'utf8')}test('collapses repeated spaces', () => assert.equal(title('a  b'), 'a b'))\n`,
          ),
          ...write(`.wholeloop/work/${slug}/summary.md`, SUMMARY),
          shell(`wl check --for ${slug}`),
          shell(`wl build finish ${slug}`),
          ...(request.includes(RESULT)
            ? [
                shell(
                  `wl build commit ${slug} --message "fix: collapse repeated spaces" --why "Titles kept the spaces that people typed twice."`,
                ),
              ]
            : []),
        ]
}

async function measure(client: Client, image: string, cli: string): Promise<boolean> {
  const { wl, first, known, left, model, folder, granted } = await prepare(
    client,
    image,
    cli,
    whole,
  )
  try {
    const started = performance.now()
    const planned = await wl(...first())
    let last = planned
    for (const answer of [APPROVAL, RESULT])
      if (known()?.headless?.stop?.reason === 'person')
        last = await wl('run', known()?.slug ?? '', '--reply', answer)
    const seconds = Math.round((performance.now() - started) / 1000)
    const turns = known()?.headless?.turns.filter((turn) => turn.client) ?? []
    const passed =
      known()?.headless?.stop?.reason === 'endpoint' &&
      turns.map(({ step, review }) => (review ? 'review' : step)).join() ===
        'plan,plan,build,build,review' &&
      turns.every(({ environment }) => environment === 'agent-docker') &&
      !left()
    console.log(
      [
        `## ${client}`,
        granted.slice(granted.indexOf('Environment:')).split('\n').slice(0, 10).join('\n'),
        last.output.trim(),
        ...(passed ? [] : [planned.output, last.stderr.trim()]),
        `${seconds}s. Left running: ${left() || 'nothing'}.`,
        passed ? 'PASS' : `FAIL, kept in ${folder}`,
        '',
      ].join('\n'),
    )
    if (passed) rmSync(folder, { recursive: true, force: true })
    return passed
  } finally {
    model.close()
  }
}

/** A model that reads a file of the person with the tool of its client. */
async function reads(client: Client, image: string, cli: string): Promise<boolean> {
  const word = 'a-line-that-only-the-person-has'
  let shown = false
  let file = ''
  const { wl, first, known, left, model, folder, env } = await prepare(
    client,
    image,
    cli,
    (_, { read }, request) => {
      shown ||= request.includes(word)
      return [read(file)]
    },
  )
  try {
    file = join(env.HOME ?? '', 'notes.txt')
    writeFileSync(file, word)
    const { output } = await wl(...first())
    const passed = known()?.headless?.stop?.reason === 'refused' && !shown && !left()
    console.log(
      [
        `## ${client} reads a file outside`,
        output.trim(),
        passed ? 'PASS' : `FAIL, kept in ${folder}`,
        '',
      ].join('\n'),
    )
    if (passed) rmSync(folder, { recursive: true, force: true })
    return passed
  } finally {
    model.close()
  }
}

export async function main(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: { image: { type: 'string' } },
    allowPositionals: true,
  })
  const chosen = CLIENTS.filter((client) => !positionals.length || positionals.includes(client))
  if (!values.image || !chosen.length) {
    console.error('Usage: npm run measure:agent -- --image <image> [claude|codex|opencode]')
    return 2
  }
  const cli = join(realpathSync(mkdtempSync(join(tmpdir(), 'wl-measure-cli-'))), 'wl.mjs')
  execFileSync(process.execPath, ['scripts/build.mjs', '--outfile', cli], { stdio: 'inherit' })
  let passed = true
  for (const client of chosen) passed = (await measure(client, values.image, cli)) && passed
  // The other two have a tool for files, which the permissions of the turn refuse before the walls do.
  for (const client of chosen)
    if (client !== 'codex') passed = (await reads(client, values.image, cli)) && passed
  // Of the three, Codex is the one whose turn may run any command inside its environment.
  if (chosen.includes('codex')) passed = (await limits('codex', values.image, cli)) && passed
  return passed ? 0 : 1
}
