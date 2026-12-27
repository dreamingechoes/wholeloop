// The page of a proof (#685). It is only a function of the data that goes with it, without a script, so
// that it opens anywhere and whoever doubts can write it again from the data and compare.
import { count } from '../../shared/count.js'
import { andList } from '../../shared/text.js'
import { leftLine } from './clean.js'
import type { Proof, ProofCriterion, ProofDecision, ProofNote } from './report.js'

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Text that a page can hold without reading it as part of itself. */
export const escaped = (text: string) => text.replace(/[&<>"']/g, (one) => ENTITIES[one] ?? one)
/** Words between backticks are code. Nothing else of what somebody wrote becomes HTML. */
const inline = (text: string) => escaped(text).replace(/`([^`\n]+)`/g, '<code>$1</code>')
const amount = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`
const rows = (items: readonly string[]) => `<ul class="rows">${items.join('')}</ul>`
const section = (title: string, inside: string) =>
  `<section><h2>${title}</h2>\n${inside}\n</section>`
const day = (at: string) => at.slice(0, 10)

/** The words of a plan, with its paragraphs and lists. */
function prose(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((part) => {
      const lines = part.split('\n').filter((line) => line.trim())
      const list = lines.length && lines.every((line) => /^\s*[-*] |^\s{2,}\S/.test(line))
      if (!list) return `<p>${inline(lines.join(' ').trim())}</p>`
      const items = lines.reduce<string[]>((all, line) => {
        const own = /^\s*[-*] (.*)$/.exec(line)?.[1]
        if (own !== undefined || !all.length) all.push(own ?? line.trim())
        else all.push(`${all.pop()} ${line.trim()}`)
        return all
      }, [])
      return `<ul>${items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`
    })
    .join('\n')
}

/** Only the first one looks like something that passed. A sign and a word go with every colour. */
export const STATES: Record<ProofCriterion['state'], { sign: string; word: string }> = {
  proven: { sign: '✓', word: 'Proven' },
  'held before': { sign: '=', word: 'Not proven by this change: it held before too' },
  'not compared': { sign: '~', word: 'Holds, and was not tried without the change' },
  'met for a person': { sign: 'P', word: 'Judged by a person, and not by a check' },
  'not met': { sign: '✕', word: 'Not met' },
  'left to a person': { sign: '?', word: 'Left to a person, and nobody said it yet' },
  'not proven': { sign: '?', word: 'Not proven' },
}

const KINDS = {
  test: 'Test',
  command: 'Command',
  app: 'Command against the running app',
  person: 'A person looks at it',
} as const

function criterion({ text, state, checks, result, without }: ProofCriterion): string {
  const { sign, word } = STATES[state]
  const how = checks.map(({ kind, name }) =>
    kind === 'person'
      ? `${KINDS.person}${name ? `: ${escaped(name)}` : ''}`
      : `${KINDS[kind]} <code>${escaped(name)}</code>`,
  )
  return `<li class="criterion ${state.replaceAll(' ', '-')}"><span class="sign" aria-hidden="true">${sign}</span><div>
<p class="what">${inline(text)}</p>
<p class="word">${word}</p>
<div class="how">${how.length ? `<p><b>Check:</b> ${how.join('; ')}</p>` : ''}
<p><b>With the change:</b> ${inline(result)}</p>${without ? `\n<p><b>Without it:</b> ${inline(without)}</p>` : ''}</div></div></li>`
}

function proven(proof: Proof): string {
  const { criteria, checks, reserved, reservedNote, checked, checkedAt } = proof
  const ran = checks.map(
    ({ name, passed, location, output }) =>
      `<li><b>${escaped(name)}</b> ${passed ? 'passed' : 'failed'}${location && location !== 'local' ? ` in ${escaped(location)}` : ''}${output ? `<details><summary>The end of what it printed</summary><pre tabindex="0">${escaped(output)}</pre></details>` : ''}</li>`,
  )
  const unseen = (reserved ?? []).map(
    ({ rule, passed, accepted }) =>
      `<li>${inline(rule)} <b>${passed ? 'It holds.' : 'It does not hold.'}</b>${accepted ? ` A person took the change with it: ${inline(accepted)}` : ''}</li>`,
  )
  return [
    criteria.length ? rows(criteria.map(criterion)) : '<p>It has no recorded criteria.</p>',
    ...(unseen.length
      ? [
          '<h3>Checks that whoever built it did not see</h3>',
          ...(reservedNote ? [`<p class="how">${escaped(reservedNote)}</p>`] : []),
          rows(unseen),
        ]
      : []),
    ...(ran.length
      ? [
          '<h3>Checks of the project</h3>',
          `<p class="how">${checked ? `They ran on exactly the files of this commit${checkedAt ? `, on ${day(checkedAt)}` : ''}.` : 'Nothing says that they ran on the files of this commit.'}</p>`,
          rows(ran),
        ]
      : []),
  ].join('\n')
}

const NOTES: Record<ProofNote['kind'], string> = {
  'altered check': 'It changes how it is checked',
  'accepted finding': 'A person took it with these findings open',
  'accepted check': 'A person took it with these checks failing',
  'finding kept': 'The review said this, and the code stayed as it was',
  'decided alone': 'Decided with no person to ask',
  criteria: 'Whose criteria they are',
  'spec changed': 'Its plan changed while it was built, because of this',
  'task changed': 'Its task changed',
  'beyond the plan': 'Files that go beyond the plan',
  'other commit': 'Commits on its branch that are not of the plan',
  place: 'Where it was made',
}

function know({ notes, different = [], unknown }: Proof): string {
  const kinds = (Object.keys(NOTES) as ProofNote['kind'][]).filter((kind) =>
    notes.some((note) => note.kind === kind),
  )
  const boxes = kinds.map(
    (kind) =>
      `<div class="tell"><h3>${NOTES[kind]}</h3><ul>${notes
        .filter((note) => note.kind === kind)
        .map(
          ({ text, why }) =>
            `<li>${inline(text)}${why ? `<br><span class="how"><b>Why:</b> ${inline(why)}</span>` : ''}</li>`,
        )
        .join('')}</ul></div>`,
  )
  if (different.length)
    boxes.unshift(
      `<div class="tell"><h3>What was seen afterwards is not what was asked</h3><ul>${different.map((line) => `<li>${inline(line)}</li>`).join('')}</ul></div>`,
    )
  return [
    ...(boxes.length ? boxes : ['<p>Nothing of its record stands out.</p>']),
    ...(unknown.length
      ? [
          `<h3>What this page cannot show</h3><ul class="rows">${unknown.map((line) => `<li>${inline(line)}</li>`).join('')}</ul>`,
        ]
      : []),
  ].join('\n')
}

const table = (
  name: string,
  head: readonly string[],
  body: readonly (readonly string[])[],
  numbers: readonly number[],
) => {
  const own = (index: number) => (numbers.includes(index) ? ' class="num"' : '')
  // Somebody with only a keyboard has to reach what a narrow screen hides.
  return `<div class="scroll" role="region" aria-label="${name}" tabindex="0"><table><thead><tr>${head.map((text, index) => `<th${own(index)}>${text}</th>`).join('')}</tr></thead><tbody>${body
    .map(
      (cells) => `<tr>${cells.map((text, index) => `<td${own(index)}>${text}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`
}

function review({ review: read }: Proof): string {
  if (!read) return '<p>No review of it was recorded.</p>'
  const { passed, rounds, angles, reader, builder, person } = read
  const needs = angles.some(({ minimum }) => minimum !== undefined)
  const by = angles.some(({ by }) => by)
  const said = [
    ...(rounds
      ? [
          passed === undefined
            ? `It was read ${rounds === 1 ? 'once' : `${rounds} times`}.`
            : `${passed ? 'It reached what it needed' : 'It did not reach what it needed'} after ${amount(rounds, 'review')}.`,
          reader === 'not known'
            ? 'It is not known whether another model read it.'
            : reader === 'another model'
              ? 'Another model read it.'
              : 'The model that built it was also one of its readers.',
        ]
      : []),
    ...(builder ? [`It was built with ${andList(builder.map(escaped))}.`] : []),
    ...(person ? [`A person read these files and had ${person}.`] : []),
  ]
  return [
    `<p>${said.join(' ')}</p>`,
    ...(angles.length
      ? [
          `<div class="gap">${table(
            'The score of each angle',
            ['Angle', 'Score out of 10', ...(needs ? ['Needed'] : []), ...(by ? ['Read by'] : [])],
            angles.map(({ angle, score, minimum, by: own }) => [
              escaped(angle),
              score === null ? 'nothing to read' : String(score),
              ...(needs ? [minimum === undefined ? '' : String(minimum)] : []),
              ...(by ? [escaped(own ?? '')] : []),
            ]),
            needs ? [1, 2] : [1],
          )}</div>`,
        ]
      : []),
  ].join('\n')
}

const STEPS: Record<ProofDecision['step'], string> = {
  spec: 'The plan',
  result: 'The result',
  ready: 'Ready',
  integrate: 'Integration',
  merge: 'The merge',
  release: 'The release',
  expose: 'Who sees it',
  learn: 'What came of it',
}
const WHO: Record<ProofDecision['by'], string> = {
  person: 'A person',
  policy: 'A policy, and not a person',
  settings: 'Nobody: the settings let it pass',
  'not known': 'Not known',
}

const decisions = ({ decisions: made }: Proof): string =>
  made.length
    ? rows(
        made.map(
          ({ step, by, at, text, allowed, replaced, seen }) =>
            `<li class="who"><b>${STEPS[step]}</b><div><span class="by ${by.replace(' ', '-')}">${WHO[by]}</span>${at ? ` <span class="how">on ${day(at)}</span>` : ''}
<p class="how">${inline(text)}</p>${seen ? `<p class="how"><b>Afterwards:</b> ${inline(seen)}</p>` : ''}${allowed ? `<p class="how"><b>The policy allowed:</b> ${inline(allowed)}</p>` : ''}${replaced ? `<p class="how"><b>A person changed it later:</b> ${inline(replaced)}</p>` : ''}</div></li>`,
        ),
      )
    : '<p>Its record has no decision.</p>'

const HELPED = {
  yes: 'It did what it was for.',
  no: 'It did not do what it was for.',
  'not known yet': 'It is not known yet whether it did what it was for.',
} as const

function after({ after: known }: Proof): string {
  if (!known) return '<p>Nothing is known after its commit yet.</p>'
  const { said, result, decision } = known
  const value = (number: number | null, unit?: string) =>
    number === null ? 'not known' : escaped(`${number}${unit ? ` ${unit}` : ''}`)
  return [
    ...(said.length ? [rows(said.map((line) => `<li>${inline(line)}</li>`))] : []),
    ...(result
      ? [
          `<p class="gap"><b>${HELPED[result.helped]}</b>${result.day === undefined ? '' : ` These numbers are from ${amount(result.day, 'day')} after its release.`}</p>`,
          ...(result.metrics.length
            ? [
                table(
                  'The numbers before and after',
                  ['What was measured', 'Before', 'After', 'Wanted', 'Reached'],
                  result.metrics.map(({ metric, before, after, unit, target, met }) => [
                    escaped(metric),
                    value(before, unit),
                    value(after, unit),
                    escaped(target),
                    met === null ? 'not known' : met ? 'yes' : 'no',
                  ]),
                  [1, 2],
                ),
              ]
            : []),
        ]
      : []),
    ...(decision ? [`<p class="gap">What was decided then: <b>${escaped(decision)}</b>.</p>`] : []),
  ].join('\n')
}

const time = (seconds: number) =>
  seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`

function commit(proof: Proof): string {
  const { files, cost, tree, wl, request } = proof
  const sum = (name: 'added' | 'removed') => files.reduce((all, file) => all + (file[name] ?? 0), 0)
  const listed = table(
    'The files of the change',
    ['File', 'What happened', 'Lines'],
    files.map(({ path, status, added, removed }) => [
      `<code>${escaped(path)}</code>`,
      status,
      added === null || removed === null ? 'binary' : `+${added} −${removed}`,
    ]),
    [2],
  )
  return [
    '<dl>',
    `<dt>Commit</dt><dd><code>${escaped(proof.commit)}</code></dd>`,
    ...(tree ? [`<dt>Its files</dt><dd><code>${escaped(tree)}</code></dd>`] : []),
    ...(request ? [`<dt>Proposed in</dt><dd>${escaped(request.name)} ${request.number}</dd>`] : []),
    `<dt>Written by</dt><dd>wholeloop ${escaped(wl)}</dd>`,
    '</dl>',
    ...(files.length
      ? [
          `<details${files.length <= 12 ? ' open' : ''}><summary>${amount(files.length, 'file')}, +${sum('added')} −${sum('removed')} lines</summary>${listed}</details>`,
        ]
      : []),
    '<h3>What each step cost</h3>',
    cost.steps.length
      ? table(
          'What each step cost',
          ['Step', 'Time', 'Output tokens'],
          cost.steps.map(({ step, seconds, tokens }) => [
            escaped(step),
            time(seconds),
            tokens === null ? 'not known' : count(tokens),
          ]),
          [1, 2],
        )
      : '<p>Nothing of it was measured.</p>',
  ].join('\n')
}

/** What the page of a proof says first. A terminal says it with the same words. */
export function summaryOf({ slug, commit, criteria, review, decisions }: Proof): string {
  const proven = criteria.filter(({ state }) => state === 'proven').length
  const decided = (['result', 'spec'] as const)
    .flatMap((step) => decisions.find((made) => made.step === step) ?? [])
    .at(0)?.by
  const rounds = (review?.rounds ?? 0) + (review?.person ? 1 : 0)
  const parts = [
    criteria.length
      ? `${amount(criteria.length, 'criterion', 'criteria')}${proven === criteria.length ? '' : `, ${proven || 'none'} of them proven`}`
      : 'no recorded criteria',
    amount(rounds, 'review'),
    decided === 'person'
      ? 'approved by a person'
      : decided === 'policy'
        ? 'approved by a policy and not by a person'
        : decided === 'settings'
          ? 'approved by nobody'
          : 'with no record of who approved it',
  ]
  return `Proof of ${slug}, commit ${commit.slice(0, 7)}: ${parts.join(', ')}.`
}

const MARK =
  '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 17C6 39 11 50.5 20 50.5C33 50.5 42 13.5 32 13.5C22 13.5 31 50.5 44 50.5C53 50.5 58 39 58 17" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg>'

/**
 * The body of the page. The same proof always gives the same text, which is what lets others
 * compare it.
 */
export function bodyOf(proof: Proof): string {
  const { title, asked, criteria, written, left } = proof
  const wanted = criteria.map(({ text }) => `<li><span>${inline(text)}</span></li>`).join('')
  return [
    `<header><div class="brand">${MARK}The proof of a change</div>
<h1>${inline(title)}</h1>
<p class="lead">${escaped(summaryOf(proof))}</p></header>`,
    '<main>',
    section(
      'What was asked',
      `<div class="asked">${asked ? prose(asked) : '<p>Its record does not say it.</p>'}${wanted ? `\n<h3>For it to be done, all of this had to be true</h3><ol class="wanted">${wanted}</ol>` : ''}</div>`,
    ),
    section('How each one is proven', proven(proof)),
    section('What you have to know', know(proof)),
    section('The review', review(proof)),
    section('Who decided each step', decisions(proof)),
    section('What happened after', after(proof)),
    section('The commit, its files and its cost', commit(proof)),
    '</main>',
    `<footer><p>Written on ${day(written)} from the records of the machine where the change was made. This page asks no other machine for anything.</p>
<p>${escaped(leftLine(left) ?? 'Nothing was left out.')}</p>
<p>It has its data inside, as <code>wholeloop/proof@1</code>, for a script or another tool.</p></footer>`,
  ].join('\n')
}
