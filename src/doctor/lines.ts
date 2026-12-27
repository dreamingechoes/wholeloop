// What wl doctor says first (#487): what is in the way, then one line for each area that is ready.
// It reads the same findings as the full list, so that the two can never disagree.

/** One published check. */
export interface Finding {
  name: string
  ok: boolean
  detail: string
}

/** What only the printed text needs. The published findings keep their three fields. */
export interface Checked extends Finding {
  /** What to do, where the detail does not say it. */
  next?: string
  /** Nothing is wrong, and there is nothing here either. */
  absent?: true
  /** It works, and the person may still want to do something about it. */
  offer?: true
}

export interface Ready {
  version: string
  store: string
  /** The clients with skills, and what each one has besides them. */
  clients: { id: string; parts: string[] }[]
  /** Each step that can run without a session, with the client and model it would use. */
  steps: { step: string; choice: string }[]
  /** Only in a repository. */
  repository?: { host: string | null; rules: number }
  recipes: { loaded: number; proposed: number }
  /** Whose a decision made from here is, when it can be the person's (#704). */
  decisions?: string
}

/** The findings with only the fields that the contract has. */
export const published = (findings: readonly Checked[]): Finding[] =>
  findings.map(({ name, ok, detail }) => ({ name, ok, detail }))

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Groups what says the same, so that three steps with one client take one line. */
function together<T>(items: readonly T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return [...groups]
}

const sentence = ({ detail, next }: Checked) =>
  next ? `${detail.replace(/[.;]*$/, '.')} Next: ${next.replace(/\.*$/, '.')}` : detail

function readyRows(findings: readonly Checked[], ready: Ready): [string, string][] {
  const fine = (name: string) => findings.some((finding) => finding.name === name && finding.ok)
  // A client with a problem is told above, and half of it is not ready.
  const clients = ready.clients.filter(
    ({ id }) => !findings.some(({ name, ok }) => !ok && name.startsWith(`${id} `)),
  )
  const { repository, recipes, decisions } = ready
  return [
    ...(fine('wl') ? [['wl', `${ready.version}, on your PATH`] as [string, string]] : []),
    ...(clients.length
      ? [
          [
            'clients',
            together(clients, ({ parts }) => listed(['skills', ...parts]))
              .map(([parts, group]) => `${listed(group.map(({ id }) => id))}: ${parts}`)
              .join('; '),
          ] as [string, string],
        ]
      : []),
    ...(fine('store') ? [['store', ready.store] as [string, string]] : []),
    ...(ready.steps.length
      ? [
          [
            'headless',
            together(ready.steps, ({ choice }) => choice)
              .map(([choice, group]) => `${choice} for ${listed(group.map(({ step }) => step))}`)
              .join('; '),
          ] as [string, string],
        ]
      : []),
    ...(repository
      ? [
          [
            'repository',
            [
              ...(repository.host ? [`${repository.host} signed in`] : []),
              repository.rules === 1 ? '1 source of rules' : `${repository.rules} sources of rules`,
            ].join(', '),
          ] as [string, string],
        ]
      : []),
    [
      'recipes',
      `${recipes.loaded} loaded${recipes.proposed ? `, ${recipes.proposed} fit this repository: wl config detect` : ''}`,
    ],
    ...(decisions ? [['decisions', decisions] as [string, string]] : []),
  ]
}

/** The summary. What is ready is one line, so that a problem is not lost among it. */
export function shortLines(
  findings: readonly Checked[],
  /** What is worth a look without being in the way, each with its area. */
  notes: readonly [string, string][],
  ready: Ready,
): string[] {
  const problems = together(
    findings.filter(({ ok }) => !ok),
    sentence,
  ).map(([detail, group]): [string, string] => [listed(group.map(({ name }) => name)), detail])
  const looks: [string, string][] = [
    ...findings
      .filter(({ ok, offer }) => ok && offer)
      .map((finding): [string, string] => [finding.name, sentence(finding)]),
    ...notes,
  ]
  const rows = readyRows(findings, ready)
  const width = Math.max(...[...problems, ...looks, ...rows].map(([name]) => name.length))
  const part = (title: string, mark: string, lines: readonly [string, string][]) => [
    title,
    ...lines.map(([name, detail]) => `  ${mark} ${name.padEnd(width)}  ${detail}`),
    '',
  ]
  return [
    ...(problems.length ? part('In the way', '✗', problems) : ['In the way', '  Nothing.', '']),
    ...(looks.length ? part('Worth a look', '·', looks) : []),
    ...part('Ready', '✓', rows),
    ...(problems.length ? ['Fix what is in the way, then run wl doctor again.'] : []),
    'wl doctor --all shows every check. wl doctor <client> looks at one client.',
  ]
}
