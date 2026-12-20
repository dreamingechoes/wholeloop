// Keeps the test run inside the one-minute gate: plain Node environment, no watch.
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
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
    // Fixture processes spend time waiting on git and native commands. A runner with two
    // available CPUs would otherwise run files serially, losing that overlap entirely.
    maxWorkers: Math.max(6, availableParallelism() - 1),
    globalSetup: ['test/helpers/setup-build.ts'],
    env: {
      // Fixtures copy entire git directories. Background maintenance can change a lock or object
      // directory during a copy, and a runner's config must not choose signing or branch names.
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_COUNT: '3',
      GIT_CONFIG_KEY_0: 'commit.gpgsign',
      GIT_CONFIG_VALUE_0: 'false',
      GIT_CONFIG_KEY_1: 'maintenance.auto',
      GIT_CONFIG_VALUE_1: 'false',
      GIT_CONFIG_KEY_2: 'gc.auto',
      GIT_CONFIG_VALUE_2: '0',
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
