// Invented work with something in every part of the page. The picture of the README is drawn from it:
// node scripts/example-page.mjs <file>.
import type { ViewReport } from '../../src/view/report.js'

type Work = ViewReport['work'][number]
type Phase = Work['phases'][number]
const NAMES = ['Discover', 'Define', 'Build', 'Release', 'Learn'] as const

const READ = '2027-01-12T09:12:00'
const at = (local: string) => new Date(local).toISOString()
const day = (value: number, time: string, month = '01') =>
  at(`2027-${month}-${`${value}`.padStart(2, '0')}T${time}:00`)

const phases = (...parts: [Phase['state'], string?][]): Phase[] =>
  parts.map(([state, text = ''], index) => ({ name: NAMES[index] ?? 'Learn', state, text }))
const cost = (...steps: [string, number, number][]): Work['cost'] => ({
  state: 'known',
  seconds: steps.reduce((sum, [, , minutes]) => sum + minutes * 60, 0),
  tokens: steps.reduce((sum, [, thousands]) => sum + thousands * 1000, 0),
  steps: steps.map(([step, thousands, minutes]) => ({
    ...{ step, tokens: thousands * 1000, seconds: minutes * 60 },
  })),
})
const met = (text: string, proof: string) => ({ text, state: 'met' as const, proof })
const angles = (...scores: [string, number][]) => ({
  of: 'build' as const,
  passed: true,
  angles: scores.map(([angle, score]) => ({ angle, score, minimum: 8 })),
})
const aimed = (command: string) =>
  command.replace('wl ', 'wl --in ~/work/payments-api --seen split-ledger-4c1d2e:27 ')
const work = (item: Omit<Work, 'run' | 'criteria' | 'story'> & Partial<Work>): Work => ({
  ...{ run: `run-${item.slug}`, criteria: [], story: [] },
  ...item,
})

export const example: ViewReport = {
  readAt: at(READ),
  needs: 4,
  projects: [
    { name: 'docs-site', path: '/work/docs-site', needs: 0 },
    { name: 'orders-web', path: '/work/orders-web', needs: 2 },
    { name: 'payments-api', path: '/work/payments-api', needs: 2 },
  ],
  work: [
    work({
      ...{ slug: 'faster-search', project: 'orders-web', kind: 'initiative', group: 'waiting' },
      title: 'Find an order at the first attempt',
      since: day(12, '07:12'),
      says: 'Its first seven days are over: decide what to do with it',
      state: 'Released to everybody. The numbers of day 7 are in.',
      ask: {
        question: 'Keep it, change it or take it out?',
        why: 'More people find their order at the first attempt, and the errors did not grow.',
        next: 'Decide with one of these.',
        commands: [
          'wl learn faster-search --decision keep --note "<why>"',
          'wl learn faster-search --decision iterate --note "<what is missing>"',
        ],
      },
      phases: phases(
        ['done', '4 findings from the code and support'],
        ['done', 'Approved by you'],
        ['done', '2 attempts, 6 criteria met'],
        ['done', '100% of people'],
        ['current', 'Day 7 waits for you'],
      ),
      criteria: [
        met('Typing part of a name finds the customer', 'test "finds by part of the name"'),
        met('Accents make no difference', 'test "jose finds José"'),
        met('The first result is the most recent', 'test "newest first"'),
        met('Results arrive in under 200 ms', 'command, 88 ms'),
        met('The empty state reads well', 'checked by you'),
      ],
      altered: ['Makefile: test runs something else (test)'],
      review: angles(['correctness', 10], ['tests', 9], ['security', 10], ['guidelines', 9]),
      story: [
        { at: day(27, '18:30', '12').replace('2027', '2026'), text: 'You approved the spec' },
        { at: day(4, '10:20'), text: 'You opened it to 100% of people' },
        { at: day(11, '07:00'), text: 'Read the numbers of the first seven days' },
      ],
      cost: cost(['discover', 4.5, 3], ['plan', 9.8, 6], ['build', 41, 19], ['review', 17, 8]),
      pullRequest: 'https://github.com/example/orders-web/pull/128',
    }),
    work({
      ...{ slug: 'checkout-retry', project: 'orders-web', kind: 'change', group: 'waiting' },
      title: 'Retry a payment without losing the cart',
      since: day(12, '04:07'),
      says: 'A discount can expire before the retry. Which price applies?',
      ask: {
        question:
          'A discount can expire between the first payment and the retry. Which price applies?',
        why: 'The code has no rule for it, and the spec does not mention it.',
        next: 'wl answer checkout-retry "<answer>"',
        commands: ['wl answer checkout-retry "<answer>"'],
      },
      phases: phases(
        ['not needed', 'Not needed'],
        ['done', 'Approved by the policy'],
        ['current', 'Waits for your answer'],
        ['not yet'],
        ['not yet'],
      ),
      criteria: [
        met('A failed payment keeps the cart', 'test "keeps the cart"'),
        { text: 'A retry never charges twice', state: 'not proven', proof: '' },
      ],
      story: [
        { at: day(12, '03:31'), text: 'The build started' },
        { at: day(12, '04:07'), text: 'Asked the person which price applies' },
      ],
      cost: cost(['plan', 8.1, 5], ['build', 33, 16]),
    }),
    work({
      ...{ slug: 'refund-limits', project: 'payments-api', kind: 'change', group: 'waiting' },
      title: 'Limit refunds by role',
      since: day(11, '15:10'),
      says: 'Its spec waits for your approval',
      ask: {
        question: 'Is this what you want to build?',
        next: 'Read it with wl open refund-limits, then wl plan approve refund-limits',
        commands: ['wl open refund-limits', 'wl plan approve refund-limits'],
      },
      phases: phases(
        ['done', 'The problem was framed'],
        ['current', 'The spec waits for you'],
        ['not yet'],
        ['not yet'],
        ['not yet'],
      ),
      criteria: [
        { text: 'An agent refunds up to 100 € alone', state: 'not proven', proof: 'by test' },
        { text: 'The messages are clear', state: 'for the person', proof: '' },
      ],
      story: [{ at: day(11, '15:10'), text: 'The spec was written' }],
      cost: {
        state: 'not ready',
        steps: [],
        reason: 'nobody read it yet. The next wl view goes on.',
      },
      follows: 'webhook-signature',
    }),
    work({
      ...{ slug: 'split-ledger', project: 'payments-api', kind: 'change', group: 'stopped' },
      title: 'Split the ledger by currency',
      since: day(12, '00:22'),
      says: 'Three attempts, and one test still fails',
      ask: {
        question: 'One test fails the same way in the three attempts.',
        why: '"rounds half a cent" expects 10.01 and gets 10.00.',
        next: 'wl build start split-ledger --limit 5',
        commands: ['wl build start split-ledger --limit 5'],
        reason: {
          ...{ kind: 'criterion', state: 'not met', text: 'Totals round once, at the end' },
          now: 'test "rounds half a cent" failed in test',
          lines: ['✖ rounds half a cent', 'expected 10.01, got 10.00', 'at src/ledger/total.js:21'],
          check: 'test "rounds half a cent"',
          attempt: { number: 3, of: 3 },
        },
        before: 'The attempt before failed too, for the same reason.',
        where: {
          ...{ file: 'src/ledger/total.js', from: 18, to: 24, line: 21 },
          lines: [
            { line: 18, mark: 'same', text: 'export function total(entries, currency) {' },
            { line: null, mark: 'removed', text: '  let sum = 0' },
            {
              ...{ line: 19, mark: 'added' },
              text: '  const own = entries.filter((entry) => entry.currency === currency)',
            },
            { line: 20, mark: 'added', text: '  return own.reduce(' },
            {
              ...{ line: 21, mark: 'added' },
              text: '    (sum, { amount }) => Math.round((sum + amount) * 100) / 100,',
            },
            { line: 22, mark: 'added', text: '    0,' },
            { line: 23, mark: 'added', text: '  )' },
            { line: 24, mark: 'same', text: '}' },
          ],
        },
        left: [
          'No attempts of 3',
          'This change: 41.0k of 120.0k output tokens, and 1h 10m of 3h 0m',
          'Today: 180.0k of 400.0k output tokens, and 5h 0m of 8h 0m. It is counted again at 00:00 UTC',
        ],
        can: [
          { text: 'Let it try again', command: aimed('wl build start split-ledger --limit 5') },
          { text: 'Read the plan', command: aimed('wl open split-ledger') },
          { text: 'Leave it', command: aimed('wl drop split-ledger "<why>"') },
        ],
        others: ['The check lint failed.'],
      },
      phases: phases(
        ['done', '2 findings'],
        ['done', 'Approved by you'],
        ['stopped', 'Stopped after 3 attempts'],
        ['not yet'],
        ['not yet'],
      ),
      criteria: [
        met('Each currency has its own balance', 'test "keeps balances apart"'),
        {
          text: 'Totals round once, at the end',
          state: 'not met',
          proof: 'test "rounds half a cent" failed',
        },
      ],
      story: [{ at: day(12, '00:22'), text: 'Stopped at the limit of attempts' }],
      cost: cost(['plan', 10.2, 6], ['build', 88, 41]),
    }),
    work({
      ...{
        slug: 'smaller-fonts',
        goal: 'run-lighter-home',
        project: 'orders-web',
        kind: 'change',
        group: 'working',
      },
      title: 'Load only the letters that the page uses',
      since: day(12, '09:00'),
      says: 'build turn in progress',
      phases: phases(
        ['not needed', 'Not needed'],
        ['done', 'Approved by the policy'],
        ['current', 'First attempt'],
        ['not yet'],
        ['not yet'],
      ),
      criteria: [
        { text: 'The home page loses at least 60 KB', state: 'not proven', proof: 'by command' },
      ],
      story: [{ at: day(12, '09:00'), text: 'The build started' }],
      cost: cost(['plan', 6.4, 4], ['build', 12, 12]),
    }),
    work({
      ...{ slug: 'names-with-commas', project: 'payments-api', kind: 'change', group: 'review' },
      title: 'Keep a name with a comma in one column',
      since: day(12, '08:10'),
      outside: true,
      says: 'Draft pull request, 2 checks passed',
      ask: {
        question: 'Read it, and mark it ready when it is.',
        next: 'wl review run names-with-commas, then wl pr names-with-commas --ready',
        commands: ['wl review run names-with-commas', 'wl pr names-with-commas --ready'],
      },
      phases: phases(
        ['not seen', 'Not seen by wl'],
        ['not seen', 'No criteria recorded'],
        ['current', 'Draft open, 1 commit'],
        ['not yet'],
        ['not yet'],
      ),
      story: [{ at: day(12, '08:10'), text: 'Opened the draft pull request' }],
      cost: { state: 'unknown', steps: [], reason: 'wl did not build it.' },
      pullRequest: 'https://github.com/example/payments-api/pull/131',
    }),
    work({
      ...{ slug: 'webhook-signature', project: 'payments-api', kind: 'change', group: 'other' },
      title: 'Verify who sends each notification',
      since: day(5, '09:00'),
      says: 'learned: keep',
      phases: phases(
        ['done', '3 findings'],
        ['done', 'Approved by you'],
        ['done', '1 attempt, 5 criteria met'],
        ['done', 'Merged on 5 December'],
        ['done', 'You kept it'],
      ),
      story: [{ at: day(5, '09:00'), text: 'You decided to keep it' }],
      cost: cost(['plan', 9, 5], ['build', 27, 13], ['review', 11, 6]),
    }),
    work({
      ...{ slug: 'dark-invoices', project: 'orders-web', kind: 'change', group: 'other' },
      title: 'Invoices in dark mode',
      since: day(2, '10:05'),
      says: 'learned: remove',
      phases: phases(
        ['not needed', 'Not needed'],
        ['done', 'Approved by you'],
        ['done', '1 attempt, 3 criteria met'],
        ['done', '100% of people'],
        ['done', 'You took it out'],
      ),
      story: [{ at: day(2, '10:05'), text: 'You decided to take it out: nobody used it' }],
      cost: cost(['plan', 6, 4], ['build', 19, 10]),
    }),
    work({
      ...{ slug: 'offline-guide', project: 'docs-site', kind: 'question', group: 'other' },
      title: 'Do people read the guide without a connection?',
      since: day(8, '12:20'),
      says: 'Answered: few do, 3% of visits',
      phases: phases(
        ['done', '5 findings, 1 unknown'],
        ['not needed', 'It ended with its answer'],
        ['not needed'],
        ['not needed'],
        ['not needed'],
      ),
      story: [{ at: day(8, '12:20'), text: 'The brief was finished' }],
      cost: cost(['discover', 12.6, 9]),
    }),
    work({
      ...{ slug: 'faster-refund-page', project: 'payments-api', kind: 'change', group: 'other' },
      title: 'Open the refund page faster',
      since: day(8, '17:30'),
      outside: true,
      says: 'Day 7 is on 15 January',
      phases: phases(
        ['not seen', 'Not seen by wl'],
        ['not seen', 'No criteria recorded'],
        ['not seen', 'Not built with wl'],
        ['done', 'Merged on 8 January'],
        ['current', 'First reading on 15 January'],
      ),
      story: [{ at: day(8, '17:30'), text: 'You asked wl to follow it' }],
      cost: { state: 'unknown', steps: [], reason: 'wl did not build it.' },
    }),
  ],
  results: [
    {
      ...{ run: 'run-faster-search', project: 'orders-web', slug: 'faster-search', day: 7 },
      title: 'Find an order at the first attempt',
      helped: 'yes',
      next: 'Waits for your decision',
      metrics: [
        {
          ...{ metric: 'Orders found at the first attempt', kind: 'adoption', unit: '%' },
          ...{ before: 61, after: 78, target: 'at least 75%', met: true, evidence: 'command' },
          line: { limit: 'at least', value: 75 },
        },
        {
          ...{ metric: 'Search errors', kind: 'guardrail', unit: 'for each 1,000 searches' },
          ...{ before: 2.1, after: 2, target: 'at most 3', met: true, evidence: 'command' },
          line: { limit: 'at most', value: 3 },
        },
      ],
    },
    {
      ...{ run: 'run-webhook-signature', project: 'payments-api', slug: 'webhook-signature' },
      ...{ title: 'Verify who sends each notification', helped: 'yes', day: 30, decision: 'keep' },
      metrics: [
        {
          ...{ metric: 'False notifications accepted each week', kind: 'adoption' },
          ...{ before: 7, after: 0, target: 'at most 0', met: true, evidence: 'command' },
          line: { limit: 'at most', value: 0 },
        },
      ],
    },
    {
      ...{ run: 'run-dark-invoices', project: 'orders-web', slug: 'dark-invoices', day: 30 },
      ...{ title: 'Invoices in dark mode', helped: 'no', decision: 'remove' },
      metrics: [
        {
          ...{ metric: 'Invoices opened in dark mode', kind: 'adoption', unit: '%' },
          ...{ before: 0, after: 2, target: 'at least 15%', met: false, evidence: 'client tool' },
          line: { limit: 'at least', value: 15 },
        },
      ],
    },
    {
      ...{ run: 'run-faster-refund-page', project: 'payments-api', slug: 'faster-refund-page' },
      ...{ title: 'Open the refund page faster', helped: 'not known yet' },
      next: 'Day 7 is on 15 January',
      metrics: [
        {
          ...{ metric: 'Seconds until the page can be used', kind: 'adoption', unit: 's' },
          ...{ before: null, after: null, target: 'at most 1.5 s', met: null },
          line: { limit: 'at most', value: 1.5 },
          note: 'nothing was read before the release',
        },
      ],
    },
  ],
  goals: [
    {
      ...{ run: 'run-lighter-home', project: 'orders-web', slug: 'lighter-home', state: 'open' },
      goal: 'The home page weighs less than 200 KB, because half of the visits come from a phone.',
      says: 'page-weight: 318 KB, from 412. The goal is at most 200. 3 of 5 attempts, until 2027-02-01.',
      ...{ metric: 'page-weight', unit: 'KB', target: 'at most 200', start: 412, now: 318 },
      line: { limit: 'at most', value: 200 },
      attempts: [
        {
          ...{ run: 'run-compress-images', slug: 'compress-images', result: 'gain', value: 318 },
          ...{ title: 'Send each image in the size that it is seen', text: 'merged' },
        },
        {
          ...{ run: 'run-later-comments', slug: 'later-comments', result: 'none', value: 317 },
          title: 'Load the comments after the first scroll',
          text: 'not proposed: less than the smallest gain of 5',
        },
        {
          ...{ run: 'run-smaller-fonts', slug: 'smaller-fonts', result: 'open', value: null },
          ...{ title: 'Load only the letters that the page uses', text: 'building' },
        },
      ],
    },
  ],
  factory: [
    {
      ...{ project: 'orders-web', running: true, since: day(11, '09:12') },
      standing: ['Factory working on smaller-fonts.'],
      did: [
        { at: day(12, '03:31'), slug: 'checkout-retry', text: 'The build started' },
        {
          at: day(12, '04:07'),
          slug: 'checkout-retry',
          text: 'Asked the person which price applies',
        },
        { at: day(12, '09:00'), slug: 'smaller-fonts', text: 'The build started' },
      ],
      turns: [
        { at: day(12, '03:18'), slug: 'checkout-retry', step: 'plan', seconds: 780 },
        { at: day(12, '03:31'), slug: 'checkout-retry', step: 'build', seconds: 2160 },
        { at: day(12, '08:41'), slug: 'smaller-fonts', step: 'plan', seconds: 480 },
        { at: day(12, '09:00'), slug: 'smaller-fonts', step: 'build', seconds: 720 },
      ],
      stopped: [
        {
          slug: 'checkout-retry',
          text: 'Which price applies? (waiting for 5h)',
          next: 'wl answer checkout-retry "<answer>"',
        },
      ],
      limits: [
        { name: 'tasks', used: 4, limit: 8 },
        { name: 'output tokens', used: 212_000, limit: 600_000 },
        { name: 'seconds', used: 7740, limit: 21_600 },
      ],
      policy: {
        active: true,
        expiresAt: day(18, '09:00'),
        until: 'draft',
        points: ['plan', 'commit'],
        kinds: ['fix', 'feature'],
        goals: [
          'Goal lighter-home: 2 of 3 attempts started in seven days. page-weight: 318 KB, from 412. The goal is at most 200. 2 of 5 attempts, until 2027-02-01.',
        ],
      },
    },
  ],
}
