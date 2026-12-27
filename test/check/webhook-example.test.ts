// The guide's webhook script handles text a client wrote, so it is run as documented.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { findOnPath } from '../../src/shared/path-command.js'
import { runCommand } from '../../src/shared/process.js'
import { tempDir } from '../helpers/temp.js'

// The script needs jq, which the gate does not require.
it.skipIf(!findOnPath('jq', process.env))('posts the question as one JSON string', async () => {
  const guide = readFileSync('docs/extending/notifications.md', 'utf8')
  const script = /```sh\n(#!\/bin\/sh\nset -eu\n: "\$\{NOTIFY_WEBHOOK_URL[\s\S]+?)```/.exec(
    guide,
  )?.[1]
  const dir = tempDir()
  writeFileSync(join(dir, 'notify-webhook.sh'), script ?? '')
  writeFileSync(
    join(dir, 'curl'),
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${dir}/arguments'\ncat > '${dir}/body'\n`,
    { mode: 0o755 },
  )
  const text = 'Use "quotes", a \\ or $(touch injected)?'
  const result = await runCommand('sh ./notify-webhook.sh', {
    cwd: dir,
    timeoutMs: 120_000,
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      NOTIFY_WEBHOOK_URL: 'https://hooks.invalid/person',
      WHOLELOOP_NOTIFY_SLUG: 'shorten-titles',
      WHOLELOOP_NOTIFY_KIND: 'question',
      WHOLELOOP_NOTIFY_TEXT: text,
      WHOLELOOP_NOTIFY_NEXT: 'wl answer shorten-titles "<answer>"',
    },
  })
  expect(result.exitCode, result.output).toBe(0)
  expect(JSON.parse(readFileSync(join(dir, 'body'), 'utf8'))).toEqual({
    text: `shorten-titles (question): ${text}\nwl answer shorten-titles "<answer>"`,
  })
  expect(readFileSync(join(dir, 'arguments'), 'utf8')).toContain('https://hooks.invalid/person')
  expect(existsSync(join(dir, 'injected'))).toBe(false)
})
