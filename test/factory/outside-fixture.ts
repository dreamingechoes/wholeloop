// The code host of a factory, with something that happens right before or after one of its answers (#705).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { repositoryStatePath } from '../../src/state/store.js'
import { tempDir } from '../helpers/temp.js'

interface Of {
  store: string
  project: string
  env: NodeJS.ProcessEnv
}

/** Shell words that take the grant away as wl policy revoke does, whoever runs them. */
export function revoking({ store, project }: Pick<Of, 'store' | 'project'>): string {
  const policy = repositoryStatePath(store, 'policy', project)
  return `sed 's/"revoked": false/"revoked": true/' '${policy}' > '${policy}.next' && mv '${policy}.next' '${policy}'`
}

export function hooked(f: Of) {
  const folder = tempDir()
  const file = (name: string) => join(folder, name)
  const real = (f.env.PATH ?? '')
    .split(delimiter)
    .map((path) => join(path, 'gh'))
    .find((path) => existsSync(path))
  if (!real) throw new Error('There is no gh to stand before.')
  // Every word of a call in one line, because a query of the host has several.
  writeExecutable(
    file('gh'),
    `#!/bin/sh
folder=$(dirname "$0")
call=$(printf '%s ' "$@" | tr '\\n' ' ')
printf '%s\\n' "$call" >> "$folder/calls"
here() { [ -e "$folder/$1" ] && printf '%s' "$call" | grep -qE -- "$(cat "$folder/$1")"; }
if here before; then rm "$folder/before"; . "$folder/act"; fi
if here after; then
  rm "$folder/after"
  "${real}" "$@"
  code=$?
  . "$folder/act"
  exit $code
fi
exec "${real}" "$@"
`,
  )
  f.env.PATH = [folder, f.env.PATH].join(delimiter)
  return {
    /** Does this once, when the host is asked for something like that. */
    when(moment: 'before' | 'after', call: string, act: string) {
      writeFileSync(file('act'), `${act}\n`)
      writeFileSync(file(moment), call)
    },
    happened: () => !existsSync(file('before')) && !existsSync(file('after')),
    calls: () => (existsSync(file('calls')) ? readFileSync(file('calls'), 'utf8').split('\n') : []),
    pid: file('pid'),
  }
}
