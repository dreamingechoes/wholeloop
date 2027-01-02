// A container runs as the number of a person, which has no name there (#790).
import { expect, it } from 'vitest'
import { account } from '../../src/shared/account.js'

it('goes on without a name where the system has no entry for the account', () => {
  const ada = { username: 'ada', shell: '/bin/zsh' }
  expect(account(() => ada)).toEqual({ name: 'ada', shell: '/bin/zsh' })
  expect(account(() => ({ ...ada, shell: null }))).toEqual({ name: 'ada', shell: '/bin/sh' })
  const none = () => {
    throw new Error('uv_os_get_passwd returned ENOENT')
  }
  expect(account(none)).toEqual({ name: null, shell: '/bin/sh' })
})
