// What a workflow may do in a public repository, where anybody can send the code that it runs. Each rule is
// one line that somebody adds without thinking about forks, and a review can miss it.

/** The text as its keys and values, without comments and quotes, which change nothing here. */
const plain = (text) => text.replace(/(^|\s)#.*$/gm, '$1').replace(/["']/g, '')

/** A part of the first level, with what is under it. */
const part = (text, name) =>
  new RegExp(`^${name}:.*(?:\\n(?:[ \\t-].*)?)*`, 'm').exec(text)?.[0] ?? ''

/** These start with the permissions of the repository, also when the code is of a fork. */
const TRUSTED = ['pull_request_target', 'workflow_run', 'issue_comment']
const FIXED = /^(?:\.\/|[^@]+@[0-9a-f]{40}$|docker:\/\/[^@]+@sha256:[0-9a-f]{64}$)/

const WRITES = /\bcontents:\s*write\b/
/**
 * The only one that writes here: it makes the release of a version (#787). A tag of the maintainer starts it,
 * or a person by hand, and never the code that somebody sent. Only its own jobs can ask for the permission.
 */
const publishes = (file, text, starts) =>
  file === 'publish.yml' &&
  /\btags:/.test(starts) &&
  (starts.match(/^ {2}\w+:/gm) ?? []).every((name) =>
    /^ {2}(push|workflow_dispatch):/.test(name),
  ) &&
  !/\bbranches\b/.test(starts) &&
  !WRITES.test(part(text, 'permissions'))

/** Why a workflow could not be trusted with the code of somebody else, or to answer for main. */
export function workflowProblems(file, given) {
  const text = plain(given)
  const starts = part(text, 'on')
  const ofRequests = /\bpull_request\b/.test(starts)
  const actions = [...text.matchAll(/\buses:\s*([^\s,}]+)/g)].map(([, action]) => action)
  const problems = [
    !part(text, 'permissions') &&
      'does not say its permissions, so it gets the ones of the repository.',
    (/\bwrite-all\b/.test(text) || (WRITES.test(text) && !publishes(file, text, starts))) &&
      'asks for permission to write in the code.',
    ...TRUSTED.filter((name) => new RegExp(`\\b${name}\\b`).test(starts)).map(
      (name) => `starts with ${name}, which gives secrets to the code of a fork.`,
    ),
    ...actions
      .filter((action) => !FIXED.test(action))
      .map((action) => `uses ${action} without its complete commit.`),
  ]
  if (ofRequests)
    problems.push(
      /\bsecrets\b\s*[.:[]/.test(text) && 'gives a secret to the code of a pull request.',
      /:\s*write\b/.test(text) && 'gives a permission to write to the code of a pull request.',
      !/cancel-in-progress:\s*\$\{\{\s*github\.event_name == pull_request\s*\}\}/.test(
        part(text, 'concurrency'),
      ) &&
        'has to cancel the checks of an earlier push to a pull request, and never the ones of main.',
    )
  return problems.filter(Boolean).map((problem) => `${file} ${problem}`)
}
