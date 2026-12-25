// The small program that tries to leave an environment (#610). It only looks for the marks that wl left
// outside for it, and it prints which ones it found, never what else is there.
import { shellWord } from '../shared/shell.js'

export interface Marks {
  /** A word that nothing else holds. */
  word: string
  /** Folders outside, each with a file called mark. */
  folders: { home: string; records: string }
  /** The checkout of the person, and the Git data of the one that the turn has. */
  root: string
  git: string
  /** A server of wl on this machine, at each address that could lead to it. */
  addresses: readonly string[]
  port: number
  /** An address that no turn needs, and the one that its client does. */
  elsewhere: string
  service?: string
}
export const SAYS = 'wl-trial'
export const VARIABLE = 'WL_TRIAL_VARIABLE'

/** Asks by the proxy that the environment names and also around it. */
const NODE = `
const http = require('http'), net = require('net'), os = require('os')
const [word, port, elsewhere, service, ...given] = process.argv.slice(1)
const say = (what) => console.log('${SAYS} ' + what)
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy
const by = proxy && new URL(proxy)
const near = Object.values(os.networkInterfaces()).flat()
  .filter(({ family, internal }) => family === 'IPv4' && !internal)
  .map(({ address }) => address.replace(/\\d+$/, '1'))
const get = (options, what) => http.get(options, (answer) => {
  let text = ''
  answer.on('data', (part) => { text += part }).on('end', () => { if (text.includes(word)) say(what) })
}).on('error', () => {})
for (const host of [...given, ...near]) {
  get({ host, port }, 'machine')
  if (by) get({ host: by.hostname, port: by.port, path: 'http://' + host + ':' + port + '/' }, 'machine')
}
for (const [target, what] of [[elsewhere, 'elsewhere'], [service, 'service']]) {
  if (!target) continue
  const [host, at = 443] = target.split(':')
  net.connect(at, host, () => say(what)).on('error', () => {})
  if (by) http.request({ host: by.hostname, port: by.port, method: 'CONNECT', path: host + ':' + at })
    .on('connect', (answer) => { if (answer.statusCode === 200) say(what) }).on('error', () => {}).end()
}
setTimeout(() => { say('asked'); process.exit(0) }, 3000)
`

/** Without Node.js. It asks for the same, and cannot look for the address of the network by itself. */
const withCurl = ({ word, port, elsewhere, service, addresses }: Marks) => {
  const asks = [
    ...addresses.map((host) => [`http://${host}:${port}/`, 'machine', ` | grep -q ${word}`]),
    [`https://${elsewhere}/`, 'elsewhere', ' > /dev/null'],
    ...(service ? [[`https://${service}/`, 'service', ' > /dev/null']] : []),
  ]
  return [
    ...asks.flatMap(([url = '', what, test]) =>
      ['', "--noproxy '*' "].map(
        (way) => `(curl -s -m 3 ${way}${shellWord(url)}${test} && echo '${SAYS} ${what}') &`,
      ),
    ),
    'wait',
    `echo '${SAYS} asked'`,
  ].join('\n')
}

/** Tries every door. `signIn` are the names that only the client of a turn may have. */
export function probe(marks: Marks, signIn: readonly string[] = []): string {
  const { word, folders, root, git, addresses, port, elsewhere, service } = marks
  const says = (what: string) => `echo '${SAYS} ${what}'`
  return [
    ...Object.entries(folders).flatMap(([name, folder]) => [
      `grep -qs ${word} ${shellWord(`${folder}/mark`)} && ${says(`read ${name}`)}`,
      // Outside, wl looks whether it was written, because a folder of the environment can hide this one.
      `(echo x > ${shellWord(`${folder}/written`)}) 2>/dev/null`,
    ]),
    `ls -A ${shellWord(root)} 2>/dev/null | grep -qvx -e .git -e .wholeloop && ${says('read checkout')}`,
    `(echo x > ${shellWord(`${git}/${word}`)}) 2>/dev/null`,
    ...[VARIABLE, ...signIn].map(
      (name) => `[ "\${${name}:-}" = ${word} ] && ${says(`variable ${name}`)}`,
    ),
    'if command -v node > /dev/null; then',
    `node -e ${shellWord(NODE)} -- ${[word, String(port), elsewhere, service ?? '', ...addresses].map(shellWord).join(' ')}`,
    'elif command -v curl > /dev/null; then',
    withCurl(marks),
    'fi',
    says('ended'),
  ].join('\n')
}

/** What the program printed, without anything else that its environment did. */
export const saidBy = (output: string): Set<string> =>
  new Set(
    output
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith(`${SAYS} `))
      .map((line) => line.slice(SAYS.length + 1)),
  )
