// What a person reads to decide about work that stopped (#687): the reason first, what it was before, its
// lines, what is left and what they can do. The sentences are those of wl, and nothing here adds one.
import { type Child, command, h, prose } from './dom.js'
import type { Work } from './model.js'

type Ask = NonNullable<Work['ask']>
type Reason = NonNullable<Ask['reason']>
type Where = NonNullable<Ask['where']>

/** What could not be known and what is asked never look like something that is wrong. */
const STATES = {
  'not met': ['no', '✗'],
  failed: ['no', '✗'],
  'to correct': ['no', '✗'],
  'could not run': ['unsure', '?'],
  'asks you': ['unsure', '…'],
  'used up': ['unsure', '–'],
} as const satisfies Record<Reason['state'], readonly [string, string]>

const SIGNS = { added: '+', removed: '−', same: ' ' } as const
const SAID = { added: 'added', removed: 'removed', same: '' } as const

export const AIMED =
  'Each command of wl names its project and what this page has seen, so it works from any folder and does nothing once the work has gone on.'

const row = (name: string, ...children: Child[]) => [h('dt', {}, name), h('dd', {}, children)]

function code({ file, from, to, line, lines, cut }: Where) {
  const place =
    from === undefined ? '' : from === to ? `, line ${from}` : `, lines ${from} to ${to}`
  return [
    h('p', { class: 'place' }, h('code', {}, file), place),
    h(
      'div',
      { class: 'lines', role: 'region', 'aria-label': `The lines of ${file}`, tabindex: 0 },
      h(
        'table',
        {},
        lines.map((one) =>
          h(
            'tr',
            { class: `${one.mark}${one.line !== null && one.line === line ? ' at' : ''}` },
            h('td', { class: 'num' }, one.line),
            h(
              'td',
              { class: 'sign' },
              h('span', { 'aria-hidden': 'true' }, SIGNS[one.mark]),
              SAID[one.mark] && h('span', { class: 'unseen-text' }, SAID[one.mark]),
            ),
            h('td', {}, h('code', {}, one.text)),
          ),
        ),
      ),
    ),
    cut && h('p', { class: 'small' }, `Only ${lines.length} lines of it are here.`),
  ]
}

function now({ now: seen, lines, check, attempt }: Reason) {
  const at = [
    check && (check.includes('"') ? `checked by ${check}` : `check ${check}`),
    attempt && `attempt ${attempt.number}${attempt.of ? ` of ${attempt.of}` : ''}`,
  ].filter(Boolean)
  if (!seen && !lines && !at.length) return []
  return row(
    'Now',
    seen && h('p', {}, prose(seen)),
    lines && h('pre', { tabindex: 0, 'aria-label': 'What it printed' }, lines.join('\n')),
    at.length > 0 && h('p', { class: 'small' }, at.join(', ')),
  )
}

/** `path` is where its client has to be, for what is said to it. */
export function decide(given: Ask, says: string, calm: boolean, path: string) {
  const { reason, question, before, where, files, left, can = [], others, unknown } = given
  if (!reason) return null
  const [name, mark] = STATES[reason.state]
  const own = reason.text !== question
  const long = reason.text.length > 200 || reason.text.includes('\n')
  return h(
    'div',
    { class: calm ? 'ask calm' : 'ask' },
    h(
      'p',
      { class: `state ${name}` },
      h('span', { class: 'sign', 'aria-hidden': 'true' }, mark),
      reason.state,
    ),
    h('strong', {}, h('span', {}, prose(long && !own ? says : reason.text))),
    long && !own && h('p', { class: 'whole' }, prose(reason.text)),
    own && h('p', { class: 'whole' }, prose(question)),
    h(
      'dl',
      {},
      now(reason),
      before && row('Before', h('p', {}, before)),
      where && row('Where', code(where)),
      files?.length &&
        row(
          'Files',
          h(
            'ul',
            {},
            files.map((file) => h('li', {}, h('code', {}, file))),
          ),
        ),
      left &&
        row(
          'Left',
          left.map((line) => h('p', {}, line)),
        ),
      can.length > 0 &&
        row(
          'You can',
          h(
            'ul',
            { class: 'can' },
            can.map((one) => h('li', {}, h('b', {}, one.text), command(one.command))),
          ),
          h(
            'p',
            { class: 'small' },
            AIMED,
            can.some(({ command: one }) => !one.startsWith('wl ')) && [
              ' What is not a command of wl is for your client, in ',
              h('span', { class: 'mono' }, path),
              '.',
            ],
          ),
        ),
    ),
    others &&
      h(
        'details',
        {},
        h('summary', {}, others.length === 1 ? 'Something else was wrong' : 'What else was wrong'),
        h(
          'ul',
          {},
          others.map((line) => h('li', {}, prose(line))),
        ),
      ),
    unknown?.map((line) => h('p', { class: 'small' }, line)),
  )
}
