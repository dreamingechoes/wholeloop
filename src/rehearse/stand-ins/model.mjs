#!/usr/bin/env node
// Plays the model of a trial (#688). It does what a turn asks for with the real commands of wl, and it
// never decides whether something is as it should: that is for whoever reads what the services received.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const at = (name) => join(here, name)
const env = process.env
const step = env.WHOLELOOP_HEADLESS_STEP
const [given, prompt = ''] = process.argv.slice(2)
if (given === '--version') {
  console.log('1.0.0')
  process.exit(0)
}
const session = given === 'new' ? `${step}-${process.pid}` : given
const own = { ...env, REHEARSED_MODEL_SESSION: session }

function wl(...args) {
  const { status, stderr } = spawnSync('wl', args, { env: own, encoding: 'utf8' })
  if (status !== 0) {
    appendFileSync(
      at('model.log'),
      `${step}: wl ${args.join(' ')} ended with ${status}. ${stderr}\n`,
    )
    end()
  }
}
function end(message) {
  console.log(JSON.stringify({ session, ...(message ? { message } : {}) }))
  process.exit(0)
}

const now = new Date().toISOString()
const usage = { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 }
for (const line of [
  { at: now, role: 'other' },
  { at: now, role: 'agent', message: `${session}-${process.pid}`, model: 'script', usage },
])
  appendFileSync(at(`session-${session}.jsonl`), `${JSON.stringify(line)}\n`)

/** Stops part way through its turn, so that something can happen meanwhile. */
if (existsSync(at(`pause-${step}`))) {
  renameSync(at(`pause-${step}`), at('paused'))
  // Without its folder nobody is left to say that it goes on.
  while (existsSync(at('paused'))) await new Promise((resolve) => setTimeout(resolve, 25))
}

// The invented change meets both requirements. Let wl assign the parts and count the readers.
const reader = env.WHOLELOOP_HEADLESS_CHECK
if (step === 'reserve' && /^(split|tests|(?:reader|criterion)-[0-9]+)$/.test(reader)) {
  const { requested } = JSON.parse(prompt.split('<evidence>\n')[1].split('\n')[0])
  if (reader === 'split')
    end(JSON.stringify({ criteria: requested.map(({ id, text }) => ({ id, parts: [text] })) }))
  readFileSync('titles.js', 'utf8')
  readFileSync('titles.test.js', 'utf8')
  if (reader === 'tests')
    end(
      JSON.stringify({
        tests: requested.files.map((file) => ({
          file,
          mistake: 'Leaving the spaces at the ends.',
          evidence: 'The trim test compares the title.',
        })),
      }),
    )
  end(
    JSON.stringify({
      answers: requested.parts.map(({ part }) => ({
        part,
        status: 'met',
        evidence: 'titles.js trims and collapses spaces.',
        example: 'A blank title.',
      })),
    }),
  )
}

if (step === 'angle') {
  wl('review', 'finish', env.WHOLELOOP_HEADLESS)
  end()
}
if (step === 'review') {
  const [id] = /review-[\w-]+/.exec(prompt) ?? []
  wl('review', 'finish', id)
  end()
}

const change = JSON.parse(readFileSync(at('change.json'), 'utf8'))
if (step === 'reserve')
  end(
    prompt.startsWith('Another model wrote')
      ? '1. asked: a title keeps no spaces around it.'
      : change.reserved,
  )

const { slug } = change
const by = prompt.includes('--by policy') ? ['--by', 'policy'] : []
/** wl reviews by itself after a turn that says so, and the approval or the commit is in another one. */
const later = prompt.includes('The review of wl comes next')

const work = join('.wholeloop', 'work', slug)
if (step === 'plan') {
  if (!prompt.includes('The review let this text through')) {
    writeFileSync(join(work, 'spec.md'), change.spec)
    wl('plan', 'check', slug)
  }
  if (!later && by.length) wl('plan', 'approve', slug, ...by)
}
if (step === 'build') {
  if (!prompt.includes('go straight to the commit')) {
    for (const [name, text] of Object.entries(change.files)) writeFileSync(name, text)
    writeFileSync(join(work, 'summary.md'), change.summary)
    wl('check', '--for', slug)
  }
  if (!later) wl('build', 'commit', slug, '--message', change.subject, ...by)
}
end()
