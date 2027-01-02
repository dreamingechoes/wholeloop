// The account that runs this. A container can have a number for it and no entry, and there Node throws instead of
// saying that nobody has a name, which ended a command that could go on without one.
import { userInfo } from 'node:os'

/** The name and the shell of the account. Without an entry in the system the name is null, and the shell is sh. */
export function account(read: () => { username: string; shell: string | null } = userInfo): {
  name: string | null
  shell: string
} {
  try {
    const { username, shell } = read()
    return { name: username, shell: shell || '/bin/sh' }
  } catch {
    return { name: null, shell: '/bin/sh' }
  }
}
