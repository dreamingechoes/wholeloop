// A turn reads the Git configuration of its checkout, so a credential that somebody keeps there would
// go into the environment with it.
import { git } from '../shared/git.js'

const ADDRESS = /\bhttps?:\/\/([^/@\s:]*)(?::([^/@\s]*))?@/i
/** Longer than the name of an account, so it is a token without a password beside it. */
const TOKEN = 20

const held = (key: string, value: string) => {
  const [, account = '', password] = ADDRESS.exec(`${key} ${value}`) ?? []
  return (
    Boolean(password) ||
    account.length >= TOKEN ||
    (/^http\.(.*\.)?extraheader$/.test(key) && value !== '') ||
    (/^credential\.(.*\.)?helper$/.test(key) && /password=/i.test(value))
  )
}

/** The setting that holds one, never its value. A key can contain the address with the credential. */
export function gitSecret(work: string): string | undefined {
  const fields = git(work, ['config', '--null', '--show-scope', '--list']).split('\0')
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [key = '', ...value] = (fields[at + 1] ?? '').split('\n')
    // The files of the person and of the system are not there.
    if (!['local', 'worktree'].includes(fields[at] ?? '')) continue
    if (held(key, value.join('\n')))
      return key.includes('@') ? key.replace(/^([^.]*)\..*\.([^.]*)$/, '$1.<address>.$2') : key
  }
  return undefined
}
