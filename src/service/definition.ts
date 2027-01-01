// The file that tells the system to start the factory of one repository (#548). It says which
// repository and which command, and nothing that was read from the environment.
import { createHash } from 'node:crypto'
import { basename, isAbsolute, join } from 'node:path'
import { shellWord } from '../shared/shell.js'

export type System = 'launchd' | 'systemd'

/** The system that starts services for one person here, or null when wl knows none. */
export const systemOf = (platform: NodeJS.Platform): System | null =>
  platform === 'darwin' ? 'launchd' : platform === 'linux' ? 'systemd' : null

interface Definition {
  root: string
  /** The shell of the person, as the system records it. */
  shell: string
  /** The complete path of the wl that it starts. Another one that comes first in the PATH does not count. */
  program: string
  /** Everything after wl. */
  args: readonly string[]
}

/** Shells that take these options and this command. Another one is replaced by sh. */
const KNOWN = ['zsh', 'bash', 'fish', 'ksh', 'dash', 'sh']

/**
 * A system starts its services with a short PATH and without the variables of the person. Their own
 * shell gives both, as in a terminal, so none of them has to be written here. It has to be an
 * interactive login shell, because many people add their clients to the PATH only for those.
 *
 * The shell also enters the repository. The system could not start a service whose folder is not
 * there yet, such as one on another disk, and here that is a failure that is tried again.
 */
export function shellCommand({ root, shell, program, args }: Definition): string[] {
  const own = KNOWN.includes(basename(shell)) ? shell : '/bin/sh'
  return [
    own,
    '-ilc',
    `cd ${shellWord(root)} && exec ${[program, ...args].map(shellWord).join(' ')}`,
  ]
}

const xml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** Seconds that the system waits after a stop, for work that is left as it is and recovered later. */
const LEAVE = 20
/** Seconds between two starts. wl makes the pauses after an error grow by itself. */
const AGAIN = 30

function plist(label: string, command: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${command.map((word) => `    <string>${xml(word)}</string>`).join('\n')}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ThrottleInterval</key>
  <integer>${AGAIN}</integer>
  <key>ExitTimeOut</key>
  <integer>${LEAVE}</integer>
  <key>StandardOutPath</key>
  <string>/dev/null</string>
  <key>StandardErrorPath</key>
  <string>/dev/null</string>
</dict>
</plist>
`
}

/** systemd reads $ and % in a command as its own, and a quoted word like a string of C. */
const unitWord = (word: string) =>
  `"${word.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('$', '$$$$').replaceAll('%', '%%')}"`

function unit(root: string, command: readonly string[]): string {
  return `[Unit]
Description=wl factory in ${root.replaceAll('%', '%%')}
StartLimitIntervalSec=0

[Service]
ExecStart=${command.map(unitWord).join(' ')}
Restart=on-failure
RestartSec=${AGAIN}
KillMode=mixed
TimeoutStopSec=${LEAVE}
StandardOutput=null
StandardError=null

[Install]
WantedBy=default.target
`
}

/**
 * The text of that file. It has no variable of the environment, because a file like this can be
 * read by others.
 */
export function definitionText(system: System, name: string, definition: Definition): string {
  const command = shellCommand(definition)
  return system === 'launchd' ? plist(name, command) : unit(definition.root, command)
}

/** Where the system looks for the definition of the service. */
export function definitionFile(system: System, name: string, home: string): string {
  return system === 'launchd'
    ? join(home, 'Library', 'LaunchAgents', `${name}.plist`)
    : join(home, '.config', 'systemd', 'user', `${name}.service`)
}

const PREFIX: Record<System, string> = {
  launchd: 'dev.wholeloop.factory.',
  systemd: 'wholeloop-factory-',
}

/** The name of the folder, and a longer one for when two repositories have the same. */
export function serviceNames(system: System, root: string): [string, string] {
  const folder =
    basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'repository'
  const own = createHash('sha256').update(root).digest('hex').slice(0, 6)
  return [`${PREFIX[system]}${folder}`, `${PREFIX[system]}${folder}-${own}`]
}

/** How the command of a repository begins, as the file of the system writes it. */
const startIn = (system: System, root: string) => {
  const start = `cd ${shellWord(root)} && exec `
  return system === 'launchd' ? xml(start) : unitWord(start).slice(1, -1)
}

/** Whether a file is the one of this repository, whatever options it was written with. */
export const isFor = (system: System, text: string, root: string): boolean =>
  text.includes(startIn(system, root))

/**
 * The wl that the file of a repository starts, or null when it names none by its path. An earlier
 * version wrote only the name, and then the shell decides which one it is.
 */
export function programIn(system: System, text: string, root: string): string | null {
  const [, rest = ''] = text.split(startIn(system, root))
  const [line = ''] = rest.split('\n')
  const plain =
    system === 'launchd'
      ? line.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
      : line
          .replaceAll('%%', '%')
          .replaceAll('$$', '$')
          .replace(/\\(["\\])/g, '$1')
  // One word as shellWord writes it: plain, or in quotes with each quote of its own outside of them.
  const word = /^(?:'[^']*'|\\'|[^\s'])+/.exec(plain)?.[0] ?? ''
  const program = word.replace(/\\'|'/g, (found) => (found === "'" ? '' : "'"))
  return isAbsolute(program) ? program : null
}
