// Keeps the test run inside the one-minute gate: plain Node environment, no watch.
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { readRecipes } from './scripts/recipes.mjs'
import { readSkills } from './scripts/skills.mjs'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: {
    __WL_VERSION__: JSON.stringify(version),
    __WL_RECIPES__: JSON.stringify(readRecipes('.')),
    __WL_SKILLS__: JSON.stringify(readSkills('.')),
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/helpers/setup-build.ts'],
    env: {
      // Temporary repositories must not depend on the developer's commit signing setup.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'commit.gpgsign',
      GIT_CONFIG_VALUE_0: 'false',
      // Run from inside a client, the tests would otherwise read that client's live session, and a
      // person's decision would be checked against it (#275). Tests that need a session set one.
      CLAUDE_CODE_SESSION_ID: '',
      CODEX_THREAD_ID: '',
      OPENCODE_SESSION_ID: '',
      // The last read for a deployment waits up to 20 seconds in real use (#285); tests that
      // exercise it set their own.
      WHOLELOOP_LAST_READ_MS: '0',
    },
    testTimeout: 15000,
  },
})
